import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  appointments,
  appointmentSlots,
  businessCategories,
  businesses,
  services,
  SLOT_GRANULE_MINUTES,
  user as authUsers,
  type Appointment,
  type BusinessRow,
  type ServiceRow,
} from "../db/schema.js";
import { auth } from "./auth.js";
import { findBusiness, findCategory, findService, listCategories, type Business } from "./catalog.js";
import { error, isEmail, isUniqueViolation, newCode, normalizeEmail } from "./appointments.js";
import { isSlotBookable, isValidDate, nowIn, toHHMM, toMinutes } from "./schedule.js";

const NO_STORE = { "cache-control": "no-store" };
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const plans = new Set(["free", "premium"]);
const statuses = new Set(["active", "inactive"]);
const CUSTOMER_PAGE_SIZE = 25;

function adminAppointmentStatus(status: string, date: string, startMinute: number, durationMinutes: number, timezone: string) {
  if (status !== "confirmed") return status;
  const now = nowIn(timezone || "America/Santiago");
  return date < now.date || (date === now.date && startMinute + durationMinutes <= now.minute) ? "expired" : status;
}

type BusinessFields = Partial<Pick<BusinessRow, "name" | "sector" | "sectorLabel" | "tagline" | "address" | "timezone" | "plan" | "status">>;
type ServiceFields = Partial<Pick<ServiceRow, "name" | "description" | "durationMinutes" | "priceCLP" | "active">>;
type AppointmentFields = {
  serviceId: string;
  date: string;
  time: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  notes: string;
};

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > 16_000) return null;
  try {
    const body: unknown = await request.json();
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function sameOriginMutation(request: Request) {
  if (!["POST", "PATCH", "DELETE"].includes(request.method)) return true;
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    const originUrl = new URL(origin);
    if (originUrl.origin === new URL(request.url).origin) return true;
    const hosts = [request.headers.get("x-forwarded-host"), request.headers.get("host"), new URL(request.url).host]
      .flatMap((value) => (value ? value.split(",") : []))
      .map((value) => value.trim().toLowerCase());
    return hosts.includes(originUrl.host.toLowerCase());
  } catch {
    return false;
  }
}

async function requireAdmin(request: Request) {
  const allowlist = new Set(
    (process.env.CUPOX_ADMIN_EMAILS ?? "")
      .split(",")
      .map(normalizeEmail)
      .filter(Boolean),
  );
  if (!allowlist.size) return { response: error(503, "El acceso de administración no está configurado.") };
  if (!sameOriginMutation(request)) return { response: error(403, "Origen no autorizado.") };
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user) return { response: error(401, "Inicia sesión para continuar.") };
  if (!allowlist.has(normalizeEmail(session.user.email))) return { response: error(403, "Esta cuenta no tiene acceso de administración.") };
  if (!session.user.emailVerified) return { response: error(403, "Confirma tu correo para acceder a la administración.") };
  return { response: null };
}

function decodeId(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return "";
  }
}

async function validateBusiness(body: Record<string, unknown>, partial: boolean, currentSector?: string) {
  const allowed = new Set(["name", "sector", "tagline", "address", "timezone", "plan", "status", "ownerEmail"]);
  const values: BusinessFields = {};
  const errors: Record<string, string> = {};
  if (Object.keys(body).some((key) => !allowed.has(key))) errors.form = "Hay campos no permitidos.";

  if (!partial || Object.hasOwn(body, "name")) {
    const name = text(body.name);
    if (name.length < 2 || name.length > 80) errors.name = "El nombre debe tener entre 2 y 80 caracteres.";
    else values.name = name;
  }
  if (!partial || Object.hasOwn(body, "sector")) {
    const sector = text(body.sector);
    const category = await findCategory(sector, sector !== currentSector);
    if (!category) errors.sector = "Elige un tipo de negocio válido.";
    else {
      values.sector = category.id;
      values.sectorLabel = category.name;
    }
  }
  if (!partial || Object.hasOwn(body, "tagline")) {
    const tagline = text(body.tagline);
    if (tagline.length > 120) errors.tagline = "La descripción debe tener máximo 120 caracteres.";
    else values.tagline = tagline;
  }
  if (!partial || Object.hasOwn(body, "address")) {
    const address = text(body.address);
    if (address.length > 180) errors.address = "La dirección debe tener máximo 180 caracteres.";
    else values.address = address;
  }
  if (!partial || Object.hasOwn(body, "timezone")) {
    const timezone = text(body.timezone) || "America/Santiago";
    try {
      new Intl.DateTimeFormat("en", { timeZone: timezone });
      values.timezone = timezone;
    } catch {
      errors.timezone = "Ingresa una zona horaria válida.";
    }
  }
  if (!partial || Object.hasOwn(body, "plan")) {
    const plan = text(body.plan) || "free";
    if (!plans.has(plan)) errors.plan = "Elige un plan válido.";
    else values.plan = plan;
  }
  if (!partial || Object.hasOwn(body, "status")) {
    const status = text(body.status) || "active";
    if (!statuses.has(status)) errors.status = "Elige un estado válido.";
    else values.status = status;
  }

  let ownerEmail: string | undefined;
  if (Object.hasOwn(body, "ownerEmail")) {
    ownerEmail = normalizeEmail(text(body.ownerEmail));
    if (ownerEmail && (!isEmail(ownerEmail) || ownerEmail.length > 120)) errors.ownerEmail = "Ingresa un correo válido.";
  }
  return { values, ownerEmail, errors };
}

async function resolveOwner(ownerEmail: string | undefined) {
  if (ownerEmail === undefined) return { provided: false as const, userId: null };
  if (!ownerEmail) return { provided: true as const, userId: null };
  const [owner] = await db
    .select({ id: authUsers.id })
    .from(authUsers)
    .where(sql`lower(${authUsers.email}) = ${ownerEmail}`)
    .limit(1);
  if (!owner) return { provided: true as const, error: error(422, "Ese correo aún no tiene una cuenta Cupox; puedes vincularlo después.") };
  return { provided: true as const, userId: owner.id };
}

function businessIdFromName(name: string) {
  const slug = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return `${slug || "negocio"}-${randomUUID().slice(0, 8)}`;
}

async function adminSnapshot() {
  const [businessRows, serviceRows, appointmentRows, businessTotals, premiumTotals, appointmentTotals, categoryRows, categoryUsage] = await Promise.all([
    db
      .select({
        id: businesses.id,
        ownerUserId: businesses.ownerUserId,
        name: businesses.name,
        sector: businesses.sector,
        sectorLabel: businesses.sectorLabel,
        tagline: businesses.tagline,
        address: businesses.address,
        timezone: businesses.timezone,
        plan: businesses.plan,
        status: businesses.status,
        createdAt: businesses.createdAt,
        updatedAt: businesses.updatedAt,
        ownerName: authUsers.name,
        ownerEmail: authUsers.email,
      })
      .from(businesses)
      .leftJoin(authUsers, eq(businesses.ownerUserId, authUsers.id))
      .orderBy(desc(businesses.createdAt))
      .limit(300),
    db.select().from(services).orderBy(asc(services.position), asc(services.name)).limit(1_000),
    db
      .select({
        id: appointments.id,
        code: appointments.code,
        businessId: appointments.businessId,
        serviceId: appointments.serviceId,
        date: appointments.date,
        startMinute: appointments.startMinute,
        durationMinutes: appointments.durationMinutes,
        customerName: appointments.customerName,
        customerEmail: appointments.customerEmail,
        customerPhone: appointments.customerPhone,
        notes: appointments.notes,
        status: appointments.status,
        createdAt: appointments.createdAt,
        businessName: businesses.name,
        businessPlan: businesses.plan,
        businessTimezone: businesses.timezone,
        serviceName: services.name,
      })
      .from(appointments)
      .leftJoin(businesses, eq(appointments.businessId, businesses.id))
      .leftJoin(services, eq(appointments.serviceId, services.id))
      .orderBy(desc(appointments.date), desc(appointments.startMinute), desc(appointments.createdAt))
      .limit(500),
    db.select({ count: sql<number>`count(*)::int` }).from(businesses),
    db.select({ count: sql<number>`count(*)::int` }).from(businesses).where(eq(businesses.plan, "premium")),
    db.select({ count: sql<number>`count(*)::int` }).from(appointments),
    listCategories(true),
    db.select({ sector: businesses.sector, count: sql<number>`count(*)::int` }).from(businesses).groupBy(businesses.sector),
  ]);
  const usage = new Map(categoryUsage.map((row) => [row.sector, Number(row.count)]));

  const servicesByBusiness = new Map<string, ServiceRow[]>();
  for (const service of serviceRows) {
    const list = servicesByBusiness.get(service.businessId) ?? [];
    list.push(service);
    servicesByBusiness.set(service.businessId, list);
  }

  return Response.json(
    {
      categories: categoryRows.map((category) => ({
        id: category.id,
        name: category.name,
        active: category.active,
        businessCount: usage.get(category.id) ?? 0,
      })),
      businesses: businessRows.map((business) => ({
        ...business,
        services: servicesByBusiness.get(business.id) ?? [],
      })),
      appointments: appointmentRows.map((appointment) => ({
        ...appointment,
        date: String(appointment.date),
        time: toHHMM(appointment.startMinute),
        status: adminAppointmentStatus(appointment.status, String(appointment.date), appointment.startMinute, appointment.durationMinutes, appointment.businessTimezone ?? "America/Santiago"),
      })),
      counts: {
        businesses: Number(businessTotals[0]?.count ?? 0),
        premium: Number(premiumTotals[0]?.count ?? 0),
        appointments: Number(appointmentTotals[0]?.count ?? 0),
      },
    },
    { headers: NO_STORE },
  );
}

async function adminUsage(request: Request) {
  if (request.method !== "GET") return error(405, "Método no permitido.");
  const url = new URL(request.url);
  const rawDays = url.searchParams.get("days") ?? "30";
  if (!new Set(["7", "30", "90"]).has(rawDays)) return error(400, "El período solicitado no es válido.");
  const days = Number(rawDays);
  const start = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const repeatCustomerGroups = db.select({
    email: sql<string>`lower(${appointments.customerEmail})`,
  }).from(appointments)
    .where(gte(appointments.createdAt, start))
    .groupBy(sql`lower(${appointments.customerEmail})`)
    .having(sql`count(*) > 1`)
    .as("repeat_customers");

  const [businessTotals, bookingTotals, recurringCustomerTotals, statusRows, dailyRows, topBusinesses] = await Promise.all([
    db.select({
      total: sql<number>`count(*)::int`,
      active: sql<number>`count(*) filter (where ${businesses.status} = 'active')::int`,
      newInPeriod: sql<number>`count(*) filter (where ${businesses.createdAt} >= ${start})::int`,
    }).from(businesses),
    db.select({
      total: sql<number>`count(*)::int`,
      uniqueCustomers: sql<number>`count(distinct lower(${appointments.customerEmail}))::int`,
      activeBusinesses: sql<number>`count(distinct ${businesses.id}) filter (where ${businesses.status} = 'active')::int`,
    }).from(appointments)
      .leftJoin(businesses, eq(appointments.businessId, businesses.id))
      .where(gte(appointments.createdAt, start)),
    db.select({ count: sql<number>`count(*)::int` }).from(repeatCustomerGroups),
    db.select({ status: appointments.status, count: sql<number>`count(*)::int` })
      .from(appointments)
      .where(gte(appointments.createdAt, start))
      .groupBy(appointments.status),
    db.select({
      day: sql<string>`to_char(date_trunc('day', ${appointments.createdAt} at time zone 'America/Santiago'), 'YYYY-MM-DD')`,
      count: sql<number>`count(*)::int`,
    }).from(appointments)
      .where(gte(appointments.createdAt, start))
      .groupBy(sql`date_trunc('day', ${appointments.createdAt} at time zone 'America/Santiago')`)
      .orderBy(sql`date_trunc('day', ${appointments.createdAt} at time zone 'America/Santiago')`),
    db.select({ name: businesses.name, count: sql<number>`count(${appointments.id})::int` })
      .from(appointments)
      .innerJoin(businesses, eq(appointments.businessId, businesses.id))
      .where(gte(appointments.createdAt, start))
      .groupBy(businesses.id, businesses.name)
      .orderBy(desc(sql`count(${appointments.id})`), asc(businesses.name))
      .limit(5),
  ]);

  const countsByStatus = Object.fromEntries(statusRows.map((row) => [row.status, Number(row.count)]));
  const byDay = dailyRows.map((row) => ({ day: row.day, count: Number(row.count) }));
  return Response.json({
    days,
    generatedAt: new Date().toISOString(),
    businesses: {
      total: Number(businessTotals[0]?.total ?? 0),
      active: Number(businessTotals[0]?.active ?? 0),
      newInPeriod: Number(businessTotals[0]?.newInPeriod ?? 0),
    },
    bookings: {
      total: Number(bookingTotals[0]?.total ?? 0),
      uniqueCustomers: Number(bookingTotals[0]?.uniqueCustomers ?? 0),
      recurringCustomers: Number(recurringCustomerTotals[0]?.count ?? 0),
      activeBusinesses: Number(bookingTotals[0]?.activeBusinesses ?? 0),
      confirmed: countsByStatus.confirmed ?? 0,
      cancelled: countsByStatus.cancelled ?? 0,
    },
    byDay,
    topBusinesses: topBusinesses.map((row) => ({ name: row.name, count: Number(row.count) })),
  }, { headers: NO_STORE });
}

async function customersApi(request: Request, path: string) {
  if (request.method !== "GET") return error(405, "Método no permitido.");
  const url = new URL(request.url);

  if (path === "/api/admin/customers") {
    const rawOffset = url.searchParams.get("offset") ?? "0";
    if (!/^\d{1,6}$/.test(rawOffset)) return error(400, "La página solicitada no es válida.");
    const offset = Number(rawOffset);
    if (offset > 100_000) return error(400, "La página solicitada no es válida.");
    const isExport = url.searchParams.get("export") === "1";
    const pageSize = isExport ? 500 : CUSTOMER_PAGE_SIZE;
    const search = text(url.searchParams.get("search")).slice(0, 80);
    const plan = url.searchParams.get("plan") ?? "all";
    const bookings = url.searchParams.get("bookings") ?? "all";
    if (!new Set(["all", "free", "premium"]).has(plan)) return error(400, "El filtro de plan no es válido.");
    if (!new Set(["all", "with", "without"]).has(bookings)) return error(400, "El filtro de reservas no es válido.");
    const pattern = `%${search}%`;
    const searchCondition = search
      ? sql<boolean>`(${businesses.name} ilike ${pattern} or ${businesses.sectorLabel} ilike ${pattern} or ${authUsers.name} ilike ${pattern} or ${authUsers.email} ilike ${pattern})`
      : undefined;
    const planCondition = plan !== "all" ? eq(businesses.plan, plan) : undefined;
    const bookingCondition = bookings === "with"
      ? sql<boolean>`count(${appointments.id}) > 0`
      : bookings === "without"
        ? sql<boolean>`count(${appointments.id}) = 0`
        : undefined;

    const businessGroups = await db
      .select({
        businessId: businesses.id,
        businessName: businesses.name,
        ownerName: authUsers.name,
        ownerEmail: authUsers.email,
        businessPlan: businesses.plan,
        businessStatus: businesses.status,
        businessCreatedAt: businesses.createdAt,
        totalBookings: sql<number>`count(${appointments.id})::int`,
      })
      .from(businesses)
      .leftJoin(authUsers, eq(businesses.ownerUserId, authUsers.id))
      .leftJoin(appointments, eq(appointments.businessId, businesses.id))
      .where(and(searchCondition, planCondition))
      .groupBy(businesses.id, authUsers.id)
      .having(bookingCondition)
      .orderBy(desc(businesses.createdAt), asc(businesses.name))
      .limit(pageSize + 1)
      .offset(offset);

    const hasMore = businessGroups.length > pageSize;
    const page = businessGroups.slice(0, pageSize);
    if (!page.length) {
      return Response.json({ customers: [], hasMore: false, offset }, { headers: NO_STORE });
    }

    const latestAppointments = await db
      .selectDistinctOn([appointments.businessId], {
        businessId: appointments.businessId,
        lastBookingDate: appointments.date,
        startMinute: appointments.startMinute,
        durationMinutes: appointments.durationMinutes,
        lastBookingStatus: appointments.status,
        businessTimezone: businesses.timezone,
        lastBookingNotes: appointments.notes,
        serviceName: services.name,
      })
      .from(appointments)
      .leftJoin(services, eq(appointments.serviceId, services.id))
      .leftJoin(businesses, eq(appointments.businessId, businesses.id))
      .where(inArray(appointments.businessId, page.map((business) => business.businessId)))
      .orderBy(appointments.businessId, desc(appointments.createdAt), desc(appointments.id));

    const latestByBusinessId = new Map(latestAppointments.map((appointment) => [appointment.businessId, appointment]));
    const customers = page.map((business) => {
      const latest = latestByBusinessId.get(business.businessId);
      return {
        ...business,
        totalBookings: Number(business.totalBookings),
        lastBookingDate: latest ? String(latest.lastBookingDate) : null,
        lastBookingTime: latest ? toHHMM(latest.startMinute) : null,
        lastBookingStatus: latest ? adminAppointmentStatus(latest.lastBookingStatus, String(latest.lastBookingDate), latest.startMinute, latest.durationMinutes, latest.businessTimezone ?? "America/Santiago") : null,
        lastBookingNotes: latest?.lastBookingNotes ?? null,
        serviceName: latest?.serviceName ?? null,
      };
    });

    return Response.json({ customers, hasMore, offset }, { headers: NO_STORE });
  }

  if (path === "/api/admin/customers/history") {
    const businessId = text(url.searchParams.get("businessId"));
    if (!businessId || businessId.length > 120) return error(400, "La cuenta de negocio no es válida.");

    const history = await db
      .select({
        id: appointments.id,
        code: appointments.code,
        date: appointments.date,
        startMinute: appointments.startMinute,
        durationMinutes: appointments.durationMinutes,
        notes: appointments.notes,
        status: appointments.status,
        createdAt: appointments.createdAt,
        cancelledAt: appointments.cancelledAt,
        businessName: businesses.name,
        businessTimezone: businesses.timezone,
        serviceName: services.name,
      })
      .from(appointments)
      .leftJoin(businesses, eq(appointments.businessId, businesses.id))
      .leftJoin(services, eq(appointments.serviceId, services.id))
      .where(eq(appointments.businessId, businessId))
      .orderBy(desc(appointments.createdAt), desc(appointments.id));

    return Response.json({
      appointments: history.map((appointment) => ({
        ...appointment,
        date: String(appointment.date),
        time: toHHMM(appointment.startMinute),
        status: adminAppointmentStatus(appointment.status, String(appointment.date), appointment.startMinute, appointment.durationMinutes, appointment.businessTimezone ?? "America/Santiago"),
      })),
    }, { headers: NO_STORE });
  }

  return error(404, "Ruta administrativa no encontrada.");
}

async function businessesApi(request: Request, path: string) {
  if (path === "/api/admin/businesses" && request.method === "POST") {
    const body = await readBody(request);
    if (!body) return error(400, "Solicitud inválida.");
    const parsed = await validateBusiness(body, false);
    if (Object.keys(parsed.errors).length) return Response.json({ error: "Revisa los datos del negocio.", fieldErrors: parsed.errors }, { status: 422 });
    const owner = await resolveOwner(parsed.ownerEmail);
    if ("error" in owner) return owner.error;
    try {
      const [created] = await db
        .insert(businesses)
        .values({
          id: businessIdFromName(parsed.values.name ?? "Negocio"),
          ownerUserId: owner.userId,
          name: parsed.values.name ?? "",
          sector: parsed.values.sector ?? "",
          sectorLabel: parsed.values.sectorLabel ?? "",
          tagline: parsed.values.tagline ?? "",
          address: parsed.values.address ?? "",
          timezone: parsed.values.timezone ?? "America/Santiago",
          plan: parsed.values.plan ?? "free",
          status: parsed.values.status ?? "active",
        })
        .returning();
      if (!created) return error(500, "No pudimos crear el negocio.");
      return Response.json({ business: created }, { status: 201, headers: NO_STORE });
    } catch (cause) {
      if (isUniqueViolation(cause)) return error(409, "Esa cuenta ya está vinculada a otro negocio.");
      throw cause;
    }
  }

  const match = path.match(/^\/api\/admin\/businesses\/([^/]+)$/);
  if (!match) return error(404, "Ruta administrativa no encontrada.");
  const id = decodeId(match[1]);
  if (!id || id.length > 100) return error(400, "Negocio inválido.");

  if (request.method === "PATCH") {
    const body = await readBody(request);
    if (!body) return error(400, "Solicitud inválida.");
    const [current] = await db.select({ sector: businesses.sector }).from(businesses).where(eq(businesses.id, id)).limit(1);
    if (!current) return error(404, "Negocio no encontrado.");
    const parsed = await validateBusiness(body, true, current.sector);
    if (Object.keys(parsed.errors).length) return Response.json({ error: "Revisa los datos del negocio.", fieldErrors: parsed.errors }, { status: 422 });
    if (!Object.keys(parsed.values).length && parsed.ownerEmail === undefined) return error(400, "No hay cambios para guardar.");
    const owner = await resolveOwner(parsed.ownerEmail);
    if ("error" in owner) return owner.error;
    const update: Partial<typeof businesses.$inferInsert> = { ...parsed.values, updatedAt: new Date() };
    if (owner.provided) update.ownerUserId = owner.userId;
    try {
      const [updated] = await db.update(businesses).set(update).where(eq(businesses.id, id)).returning();
      if (!updated) return error(404, "Negocio no encontrado.");
      return Response.json({ business: updated }, { headers: NO_STORE });
    } catch (cause) {
      if (isUniqueViolation(cause)) return error(409, "Esa cuenta ya está vinculada a otro negocio.");
      throw cause;
    }
  }

  if (request.method === "DELETE") {
    const deleted = await db.transaction(async (tx) => {
      const [found] = await tx.select({ id: businesses.id }).from(businesses).where(eq(businesses.id, id)).for("update");
      if (!found) return false;
      await tx.delete(appointmentSlots).where(eq(appointmentSlots.businessId, id));
      await tx.delete(appointments).where(eq(appointments.businessId, id));
      await tx.delete(services).where(eq(services.businessId, id));
      await tx.delete(businesses).where(eq(businesses.id, id));
      return true;
    });
    if (!deleted) return error(404, "Negocio no encontrado.");
    return Response.json({ deleted: true }, { headers: NO_STORE });
  }

  return error(405, "Método no permitido.");
}

function categoryIdFromName(name: string) {
  const slug = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  return `${slug || "tipo"}-${randomUUID().slice(0, 6)}`;
}

function validateCategory(body: Record<string, unknown>, partial: boolean) {
  const allowed = new Set(["name", "active"]);
  const values: { name?: string; active?: boolean } = {};
  const errors: Record<string, string> = {};
  if (Object.keys(body).some((key) => !allowed.has(key))) errors.form = "Hay campos no permitidos.";
  if (!partial || Object.hasOwn(body, "name")) {
    const name = text(body.name).replace(/\s+/g, " ");
    if (name.length < 2 || name.length > 40) errors.name = "El nombre debe tener entre 2 y 40 caracteres.";
    else values.name = name;
  }
  if (Object.hasOwn(body, "active")) {
    if (typeof body.active !== "boolean") errors.active = "Estado inválido.";
    else values.active = body.active;
  }
  return { values, errors };
}

async function categoriesApi(request: Request, path: string) {
  if (path === "/api/admin/categories" && request.method === "POST") {
    const body = await readBody(request);
    if (!body) return error(400, "Solicitud inválida.");
    const parsed = validateCategory(body, false);
    if (Object.keys(parsed.errors).length) return Response.json({ error: "Revisa los datos del tipo de negocio.", fieldErrors: parsed.errors }, { status: 422 });
    try {
      const countRows = await db.select({ count: sql<number>`count(*)::int` }).from(businessCategories);
      const [created] = await db
        .insert(businessCategories)
        .values({ id: categoryIdFromName(parsed.values.name ?? ""), name: parsed.values.name ?? "", position: Number(countRows[0]?.count ?? 0), active: parsed.values.active ?? true })
        .returning();
      return Response.json({ category: created }, { status: 201, headers: NO_STORE });
    } catch (cause) {
      if (isUniqueViolation(cause)) return error(409, "Ya existe un tipo de negocio con ese nombre.");
      throw cause;
    }
  }

  const match = path.match(/^\/api\/admin\/categories\/([^/]+)$/);
  if (!match) return error(404, "Ruta administrativa no encontrada.");
  const id = decodeId(match[1]);
  if (!id || id.length > 60) return error(400, "Tipo de negocio inválido.");

  if (request.method === "PATCH") {
    const body = await readBody(request);
    if (!body) return error(400, "Solicitud inválida.");
    const parsed = validateCategory(body, true);
    if (Object.keys(parsed.errors).length) return Response.json({ error: "Revisa los datos del tipo de negocio.", fieldErrors: parsed.errors }, { status: 422 });
    if (!Object.keys(parsed.values).length) return error(400, "No hay cambios para guardar.");
    try {
      const updated = await db.transaction(async (tx) => {
        const [row] = await tx.update(businessCategories).set({ ...parsed.values, updatedAt: new Date() }).where(eq(businessCategories.id, id)).returning();
        if (row && parsed.values.name) await tx.update(businesses).set({ sectorLabel: row.name }).where(eq(businesses.sector, id));
        return row;
      });
      if (!updated) return error(404, "Tipo de negocio no encontrado.");
      return Response.json({ category: updated }, { headers: NO_STORE });
    } catch (cause) {
      if (isUniqueViolation(cause)) return error(409, "Ya existe un tipo de negocio con ese nombre.");
      throw cause;
    }
  }

  if (request.method === "DELETE") {
    const result = await db.transaction(async (tx) => {
      const [found] = await tx.select({ id: businessCategories.id }).from(businessCategories).where(eq(businessCategories.id, id)).for("update");
      if (!found) return "missing" as const;
      const usedRows = await tx.select({ count: sql<number>`count(*)::int` }).from(businesses).where(eq(businesses.sector, id));
      if (Number(usedRows[0]?.count ?? 0) > 0) return "used" as const;
      await tx.delete(businessCategories).where(eq(businessCategories.id, id));
      return "deleted" as const;
    });
    if (result === "missing") return error(404, "Tipo de negocio no encontrado.");
    if (result === "used") return error(409, "Hay negocios usando este tipo. Desactívalo en lugar de eliminarlo.");
    return Response.json({ deleted: true }, { headers: NO_STORE });
  }

  return error(405, "Método no permitido.");
}

function validateService(body: Record<string, unknown>, partial: boolean) {
  const allowed = new Set(["name", "description", "durationMinutes", "priceCLP", "active"]);
  const values: ServiceFields = {};
  const errors: Record<string, string> = {};
  if (Object.keys(body).some((key) => !allowed.has(key))) errors.form = "Hay campos no permitidos.";
  if (!partial || Object.hasOwn(body, "name")) {
    const name = text(body.name);
    if (name.length < 2 || name.length > 80) errors.name = "El nombre debe tener entre 2 y 80 caracteres.";
    else values.name = name;
  }
  if (!partial || Object.hasOwn(body, "description")) {
    const description = text(body.description);
    if (description.length > 500) errors.description = "La descripción admite hasta 500 caracteres.";
    else values.description = description;
  }
  if (!partial || Object.hasOwn(body, "durationMinutes")) {
    const duration = Number(body.durationMinutes);
    if (!Number.isInteger(duration) || duration < 5 || duration > 480 || duration % 5 !== 0) errors.durationMinutes = "La duración debe ser de 5 a 480 minutos, en incrementos de 5.";
    else values.durationMinutes = duration;
  }
  if (!partial || Object.hasOwn(body, "priceCLP")) {
    const price = Number(body.priceCLP);
    if (!Number.isInteger(price) || price < 0 || price > 100_000_000) errors.priceCLP = "Ingresa un precio válido en CLP.";
    else values.priceCLP = price;
  }
  if (Object.hasOwn(body, "active")) {
    if (typeof body.active !== "boolean") errors.active = "Estado de servicio inválido.";
    else values.active = body.active;
  }
  return { values, errors };
}

async function servicesApi(request: Request, path: string) {
  const createMatch = path.match(/^\/api\/admin\/businesses\/([^/]+)\/services$/);
  if (createMatch && request.method === "PATCH") {
    const businessId = decodeId(createMatch[1]);
    if (!businessId || businessId.length > 100) return error(400, "Negocio inválido.");
    const body = await readBody(request);
    if (!body || Object.keys(body).length !== 1 || !Object.hasOwn(body, "active") || typeof body.active !== "boolean") {
      return error(400, "Indica si los servicios deben quedar activos o pausados.");
    }
    const [business] = await db.select({ id: businesses.id }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
    if (!business) return error(404, "Negocio no encontrado.");
    const updated = await db
      .update(services)
      .set({ active: body.active, updatedAt: new Date() })
      .where(eq(services.businessId, businessId))
      .returning({ id: services.id });
    return Response.json({ active: body.active, updatedCount: updated.length }, { headers: NO_STORE });
  }
  if (createMatch && request.method === "POST") {
    const businessId = decodeId(createMatch[1]);
    if (!businessId) return error(400, "Negocio inválido.");
    const [business] = await db.select().from(businesses).where(eq(businesses.id, businessId)).limit(1);
    if (!business) return error(404, "Negocio no encontrado.");
    if (business.status !== "active") return error(409, "Activa el negocio antes de agregar servicios.");
    const body = await readBody(request);
    if (!body) return error(400, "Solicitud inválida.");
    const parsed = validateService(body, false);
    if (Object.keys(parsed.errors).length) return Response.json({ error: "Revisa los datos del servicio.", fieldErrors: parsed.errors }, { status: 422 });
    const countRows = await db.select({ count: sql<number>`count(*)::int` }).from(services).where(eq(services.businessId, businessId));
    const serviceCount = Number(countRows[0]?.count ?? 0);
    if (business.plan === "free" && serviceCount >= 1) return error(409, "El plan Gratis permite un servicio. Actualiza a Premium para agregar más.");
    if (business.plan === "free" && parsed.values.durationMinutes !== 30) return error(403, "La duración personalizada es exclusiva de Premium.");
    const [created] = await db
      .insert(services)
      .values({
        id: randomUUID(),
        businessId,
        name: parsed.values.name ?? "",
        description: parsed.values.description ?? "",
        durationMinutes: parsed.values.durationMinutes ?? 30,
        priceCLP: parsed.values.priceCLP ?? 0,
        active: true,
        position: serviceCount,
      })
      .returning();
    return Response.json({ service: created }, { status: 201, headers: NO_STORE });
  }

  const match = path.match(/^\/api\/admin\/services\/([^/]+)$/);
  if (!match) return error(404, "Ruta administrativa no encontrada.");
  const serviceId = decodeId(match[1]);
  if (!serviceId || serviceId.length > 100) return error(400, "Servicio inválido.");
  const [service] = await db.select().from(services).where(eq(services.id, serviceId)).limit(1);
  if (!service) return error(404, "Servicio no encontrado.");
  const [business] = await db.select({ plan: businesses.plan }).from(businesses).where(eq(businesses.id, service.businessId)).limit(1);

  if (request.method === "DELETE") {
    const [updated] = await db.update(services).set({ active: false, updatedAt: new Date() }).where(eq(services.id, serviceId)).returning();
    return Response.json({ service: updated }, { headers: NO_STORE });
  }
  if (request.method !== "PATCH") return error(405, "Método no permitido.");
  const body = await readBody(request);
  if (!body) return error(400, "Solicitud inválida.");
  const parsed = validateService(body, true);
  if (Object.keys(parsed.errors).length) return Response.json({ error: "Revisa los datos del servicio.", fieldErrors: parsed.errors }, { status: 422 });
  if (!Object.keys(parsed.values).length) return error(400, "No hay cambios para guardar.");
  if (business?.plan === "free" && parsed.values.durationMinutes !== undefined && parsed.values.durationMinutes !== 30) {
    return error(403, "La duración personalizada es exclusiva de Premium.");
  }
  const [updated] = await db
    .update(services)
    .set({ ...parsed.values, updatedAt: new Date() })
    .where(eq(services.id, serviceId))
    .returning();
  return Response.json({ service: updated }, { headers: NO_STORE });
}

function validateAppointment(body: Record<string, unknown>, allowBusinessId: boolean) {
  const allowed = new Set(["serviceId", "date", "time", "customerName", "customerEmail", "customerPhone", "notes", ...(allowBusinessId ? ["businessId"] : [])]);
  const errors: Record<string, string> = {};
  if (Object.keys(body).some((key) => !allowed.has(key))) errors.form = "Hay campos no permitidos.";
  const serviceId = text(body.serviceId);
  const date = text(body.date);
  const time = text(body.time);
  const customerName = text(body.customerName);
  const customerEmail = normalizeEmail(text(body.customerEmail));
  const customerPhone = text(body.customerPhone);
  const notes = text(body.notes);
  const businessId = allowBusinessId ? text(body.businessId) : undefined;
  if (!serviceId || serviceId.length > 100) errors.serviceId = "Elige un servicio.";
  if (!isValidDate(date)) errors.date = "Ingresa una fecha válida.";
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) errors.time = "Ingresa una hora válida.";
  if (customerName.length < 2 || customerName.length > 80) errors.customerName = "El nombre debe tener entre 2 y 80 caracteres.";
  if (!isEmail(customerEmail) || customerEmail.length > 120) errors.customerEmail = "Ingresa un correo válido.";
  if (customerPhone && !/^[+\d][\d\s-]{6,19}$/.test(customerPhone)) errors.customerPhone = "Ingresa un teléfono válido.";
  if (notes.length > 500) errors.notes = "Las notas admiten hasta 500 caracteres.";
  if (allowBusinessId && (!businessId || businessId.length > 100)) errors.businessId = "Elige un negocio.";
  const fields: AppointmentFields = { serviceId, date, time, customerName, customerEmail, customerPhone, notes };
  return { fields, businessId, errors };
}

async function activeBusiness(id: string) {
  const [row] = await db
    .select()
    .from(businesses)
    .where(and(eq(businesses.id, id), eq(businesses.status, "active")))
    .limit(1);
  if (!row) return null;
  const business = await findBusiness(id);
  return business ? { row, business } : null;
}

function appointmentSlotsFor(businessId: string, date: string, startMinute: number, durationMinutes: number, appointmentId: number) {
  const slots = [];
  for (let minute = startMinute; minute < startMinute + durationMinutes; minute += SLOT_GRANULE_MINUTES) {
    slots.push({ businessId, date, minute, appointmentId });
  }
  return slots;
}

async function appointmentsApi(request: Request, path: string) {
  if (path === "/api/admin/appointments" && request.method === "POST") {
    const body = await readBody(request);
    if (!body) return error(400, "Solicitud inválida.");
    const parsed = validateAppointment(body, true);
    if (Object.keys(parsed.errors).length) return Response.json({ error: "Revisa los datos de la cita.", fieldErrors: parsed.errors }, { status: 422 });
    const loaded = await activeBusiness(parsed.businessId ?? "");
    if (!loaded) return error(404, "Negocio activo no encontrado.");
    if (loaded.row.plan !== "premium") return error(403, "Solo puedes crear citas manuales para negocios Premium.");
    const service = findService(loaded.business, parsed.fields.serviceId);
    if (!service) return error(404, "Servicio activo no encontrado.");
    const startMinute = toMinutes(parsed.fields.time);
    const busy = await db
      .select({ startMinute: appointments.startMinute, durationMinutes: appointments.durationMinutes })
      .from(appointments)
      .where(and(eq(appointments.businessId, loaded.row.id), eq(appointments.date, parsed.fields.date), eq(appointments.status, "confirmed")));
    if (!isSlotBookable(loaded.business, parsed.fields.date, startMinute, service.durationMinutes, busy)) {
      return error(409, "Ese horario no está disponible dentro de la agenda actual.");
    }
    try {
      const created = await db.transaction(async (tx) => {
        const [appointment] = await tx
          .insert(appointments)
          .values({
            code: newCode(),
            businessId: loaded.row.id,
            serviceId: service.id,
            date: parsed.fields.date,
            startMinute,
            durationMinutes: service.durationMinutes,
            customerName: parsed.fields.customerName,
            customerEmail: parsed.fields.customerEmail,
            customerPhone: parsed.fields.customerPhone,
            notes: parsed.fields.notes,
            status: "confirmed",
          })
          .returning();
        if (!appointment) throw new Error("Appointment insert returned no row");
        await tx.insert(appointmentSlots).values(appointmentSlotsFor(loaded.row.id, parsed.fields.date, startMinute, service.durationMinutes, appointment.id));
        return appointment;
      });
      return Response.json({ appointment: { ...created, date: String(created.date), time: toHHMM(created.startMinute) } }, { status: 201, headers: NO_STORE });
    } catch (cause) {
      if (isUniqueViolation(cause)) return error(409, "Ese horario acaba de ser reservado. Elige otro.");
      throw cause;
    }
  }

  const match = path.match(/^\/api\/admin\/appointments\/(\d+)$/);
  if (!match) return error(404, "Ruta administrativa no encontrada.");
  const id = Number(match[1]);
  if (!Number.isSafeInteger(id) || id < 1) return error(400, "Cita inválida.");

  if (request.method === "DELETE") {
    const result = await db.transaction(async (tx) => {
      const [found] = await tx.select().from(appointments).where(eq(appointments.id, id)).for("update");
      if (!found) return { response: error(404, "Cita no encontrada.") };
      if (found.status !== "confirmed") return { response: error(409, "La cita ya no está confirmada.") };
      const [cancelled] = await tx
        .update(appointments)
        .set({ status: "cancelled", cancelledAt: new Date() })
        .where(eq(appointments.id, id))
        .returning();
      await tx.delete(appointmentSlots).where(eq(appointmentSlots.appointmentId, id));
      return { appointment: cancelled };
    });
    if ("response" in result) return result.response;
    return Response.json({ appointment: result.appointment }, { headers: NO_STORE });
  }

  if (request.method !== "PATCH") return error(405, "Método no permitido.");
  const body = await readBody(request);
  if (!body) return error(400, "Solicitud inválida.");
  const parsed = validateAppointment(body, false);
  if (Object.keys(parsed.errors).length) return Response.json({ error: "Revisa los datos de la cita.", fieldErrors: parsed.errors }, { status: 422 });
  const startMinute = toMinutes(parsed.fields.time);

  try {
    const result = await db.transaction(async (tx) => {
      const [found] = await tx.select().from(appointments).where(eq(appointments.id, id)).for("update");
      if (!found) return { response: error(404, "Cita no encontrada.") };
      if (found.status !== "confirmed") return { response: error(409, "Solo se pueden editar citas confirmadas.") };
      const [businessRow] = await tx
        .select()
        .from(businesses)
        .where(and(eq(businesses.id, found.businessId), eq(businesses.status, "active")))
        .for("update");
      if (!businessRow) return { response: error(409, "El negocio debe estar activo para editar la cita.") };
      const [serviceRow] = await tx
        .select()
        .from(services)
        .where(and(eq(services.id, parsed.fields.serviceId), eq(services.businessId, found.businessId)))
        .limit(1);
      if (!serviceRow || (!serviceRow.active && serviceRow.id !== found.serviceId)) return { response: error(404, "Servicio activo no encontrado.") };
      const business = await findBusiness(found.businessId, true);
      const service = business && findService(business, parsed.fields.serviceId);
      if (!business || !service) return { response: error(404, "No se pudo cargar la agenda del negocio.") };
      const busy = await tx
        .select({ startMinute: appointments.startMinute, durationMinutes: appointments.durationMinutes })
        .from(appointments)
        .where(and(
          eq(appointments.businessId, found.businessId),
          eq(appointments.date, parsed.fields.date),
          eq(appointments.status, "confirmed"),
          ne(appointments.id, id),
        ));
      if (!isSlotBookable(business, parsed.fields.date, startMinute, service.durationMinutes, busy)) {
        return { response: error(409, "Ese horario no está disponible dentro de la agenda actual.") };
      }
      const [updated] = await tx
        .update(appointments)
        .set({
          serviceId: service.id,
          date: parsed.fields.date,
          startMinute,
          durationMinutes: service.durationMinutes,
          customerName: parsed.fields.customerName,
          customerEmail: parsed.fields.customerEmail,
          customerPhone: parsed.fields.customerPhone,
          notes: parsed.fields.notes,
        })
        .where(eq(appointments.id, id))
        .returning();
      await tx.delete(appointmentSlots).where(eq(appointmentSlots.appointmentId, id));
      await tx.insert(appointmentSlots).values(appointmentSlotsFor(found.businessId, parsed.fields.date, startMinute, service.durationMinutes, id));
      return { appointment: updated };
    });
    if ("response" in result) return result.response;
    if (!result.appointment) return error(500, "No pudimos actualizar la cita.");
    return Response.json({ appointment: { ...result.appointment, date: String(result.appointment.date), time: toHHMM(result.appointment.startMinute) } }, { headers: NO_STORE });
  } catch (cause) {
    if (isUniqueViolation(cause)) return error(409, "Ese horario acaba de ser reservado. Elige otro.");
    throw cause;
  }
}

export async function adminApi(request: Request, path: string) {
  const authorization = await requireAdmin(request);
  if (authorization.response) return authorization.response;
  if (path === "/api/admin" && request.method === "GET") return adminSnapshot();
  if (path === "/api/admin/usage") return adminUsage(request);
  if (path === "/api/admin/customers" || path === "/api/admin/customers/history") return customersApi(request, path);
  if (path === "/api/admin/categories" || path.startsWith("/api/admin/categories/")) return categoriesApi(request, path);
  if (/^\/api\/admin\/businesses\/[^/]+\/services$/.test(path) || path.startsWith("/api/admin/services/")) return servicesApi(request, path);
  if (path === "/api/admin/businesses" || path.startsWith("/api/admin/businesses/")) return businessesApi(request, path);
  if (path.startsWith("/api/admin/appointments")) return appointmentsApi(request, path);
  return error(404, "Ruta administrativa no encontrada.");
}
