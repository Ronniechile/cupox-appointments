import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { and, asc, eq, gte, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  appointments,
  businesses,
  services,
  SLOT_GRANULE_MINUTES,
  type Appointment,
  type BusinessRow,
  type ServiceRow,
} from "../db/schema.js";
import { auth } from "./auth.js";
import {
  BOOKING_WINDOW_DAYS,
  findBusiness,
  findService,
  findCategory,
  getPublicBusinesses,
  type Business,
} from "./catalog.js";
import {
  error,
  isEmail,
  isUpcoming,
  isUniqueViolation,
  newCode,
  normalizeCode,
  normalizeEmail,
  present,
  rowsOf,
  toAppointment,
} from "./appointments.js";
import { isSlotBookable, isValidDate, nowIn, slotsFor, toHHMM, toMinutes } from "./schedule.js";
import { clientIpFromRequest, enforceRateLimit, verifyTurnstile } from "./security.js";
import { adminApi } from "./admin.js";

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const NO_STORE = { "cache-control": "no-store" };

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > 16_000) return null;
  try {
    const value: unknown = await request.json();
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function hasHoneypot(body: Record<string, unknown>) {
  return text(body.website).length > 0;
}

async function getSession(request: Request) {
  const result = await auth.api.getSession({ headers: request.headers });
  return result?.user ? result : null;
}

function signedInEmailFromResponse(value: unknown): string | null {
  if (!value || typeof value !== "object" || !("user" in value)) return null;
  const user = value.user;
  if (!user || typeof user !== "object" || !("email" in user) || typeof user.email !== "string") return null;
  return normalizeEmail(user.email);
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => {
    const replacements: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return replacements[character] ?? character;
  });
}

function publicLogoUrl() {
  const candidates = [
    process.env.URL,
    process.env.DEPLOY_PRIME_URL,
    process.env.DEPLOY_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.VERCEL_URL,
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const url = new URL(candidate.includes("://") ? candidate : `https://${candidate}`);
      if (url.protocol === "https:") return new URL("/cupox-logo.jpg", url.origin).toString();
    } catch {
      continue;
    }
  }
  return null;
}

async function sendAdminLoginAlert(signedInEmail: string, clientIp: string | undefined, userAgent: string | null) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !from) {
    console.error("Admin login email alert is not configured.");
    return;
  }

  try {
    const ip = clientIp && isIP(clientIp) ? clientIp : "No disponible";
    const browser = (userAgent ?? "No disponible")
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .slice(0, 240)
      .trim() || "No disponible";
    const occurredAt = new Intl.DateTimeFormat("es-CL", {
      dateStyle: "long",
      timeStyle: "short",
      timeZone: "America/Santiago",
    }).format(new Date());
    const safeEmail = escapeHtml(signedInEmail);
    const safeIp = escapeHtml(ip);
    const safeBrowser = escapeHtml(browser);
    const logoUrl = publicLogoUrl();
    const logo = logoUrl
      ? `<a href="${escapeHtml(new URL(logoUrl).origin)}" style="display:inline-block;text-decoration:none"><img src="${escapeHtml(logoUrl)}" alt="Cupox" width="112" style="display:block;width:112px;max-width:100%;height:auto;border:0"></a>`
      : '<span style="font-size:25px;font-weight:700;letter-spacing:-1px;color:#111827">Cupox</span>';
    const html = `<!doctype html>
<html lang="es">
  <body style="margin:0;padding:0;background-color:#f5f7fb;font-family:Arial,Helvetica,sans-serif;color:#111827">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f5f7fb;padding:32px 12px">
      <tr><td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background-color:#ffffff;border-radius:16px;overflow:hidden">
          <tr><td style="padding:24px 32px 16px">${logo}</td></tr>
          <tr><td style="padding:0 32px 32px">
            <div style="display:inline-block;padding:7px 11px;border-radius:20px;background-color:#f5f7fb;color:#244bd2;font-size:12px;font-weight:700;letter-spacing:.7px">AVISO DE SEGURIDAD</div>
            <h1 style="margin:18px 0 8px;font-size:25px;line-height:1.25;color:#111827">Nuevo acceso de administrador</h1>
            <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#111827">Se inició sesión correctamente en la administración de Cupox.</p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f5f7fb;border-radius:12px">
              <tr><td style="padding:16px 18px 12px;font-size:12px;font-weight:700;letter-spacing:.6px;color:#244bd2">CUENTA</td></tr>
              <tr><td style="padding:0 18px 16px;font-size:15px;line-height:1.5;color:#111827;word-break:break-word">${safeEmail}</td></tr>
              <tr><td style="padding:14px 18px 6px;border-top:1px solid #ffffff;font-size:12px;font-weight:700;letter-spacing:.6px;color:#244bd2">DIRECCIÓN IP</td></tr>
              <tr><td style="padding:0 18px 14px;font-size:15px;line-height:1.5;color:#111827;font-family:monospace">${safeIp}</td></tr>
              <tr><td style="padding:14px 18px 6px;border-top:1px solid #ffffff;font-size:12px;font-weight:700;letter-spacing:.6px;color:#244bd2">FECHA Y HORA · SANTIAGO</td></tr>
              <tr><td style="padding:0 18px 14px;font-size:15px;line-height:1.5;color:#111827">${escapeHtml(occurredAt)}</td></tr>
              <tr><td style="padding:14px 18px 6px;border-top:1px solid #ffffff;font-size:12px;font-weight:700;letter-spacing:.6px;color:#244bd2">NAVEGADOR / DISPOSITIVO</td></tr>
              <tr><td style="padding:0 18px 16px;font-size:13px;line-height:1.5;color:#111827;word-break:break-word">${safeBrowser}</td></tr>
            </table>
            <p style="margin:22px 0 0;font-size:14px;line-height:1.6;color:#111827"><strong>¿No reconoces este acceso?</strong> Revisa la seguridad de tu cuenta de administrador.</p>
          </td></tr>
          <tr><td style="padding:16px 32px;background-color:#f5f7fb;font-size:12px;line-height:1.5;color:#111827">Notificación automática de seguridad · Cupox</td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
    const text = [
      "NUEVO ACCESO DE ADMINISTRADOR — CUPOX",
      `Cuenta: ${signedInEmail}`,
      `Dirección IP: ${ip}`,
      `Fecha y hora (Santiago): ${occurredAt}`,
      `Navegador / dispositivo: ${browser}`,
      "Si no reconoces este acceso, revisa la seguridad de tu cuenta de administrador.",
    ].join("\n");
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: ["sasmay@outlook.com"],
        subject: "Nuevo acceso de administrador · Cupox",
        html,
        text,
      }),
      signal: AbortSignal.timeout(5_000),
    });

    if (!response.ok) console.error("Admin login email alert failed with status", response.status);
  } catch {
    console.error("Admin login email alert could not be sent.");
  }
}

async function authenticate(request: Request, path: string, clientIp?: string) {
  if (path === "/api/auth/sign-up/email") {
    const limited = await enforceRateLimit(request, "owner-signup", 5, "15 m");
    if (limited) return limited;

    const body = await readBody(request);
    if (!body || hasHoneypot(body)) return error(400, "Solicitud inválida.");
    const adminEmails = new Set(
      (process.env.CUPOX_ADMIN_EMAILS ?? "")
        .split(",")
        .map(normalizeEmail)
        .filter(Boolean),
    );
    if (typeof body.email === "string" && adminEmails.has(normalizeEmail(body.email))) {
      return error(400, "No se pudo crear la cuenta.");
    }
    const forwardedHeaders = new Headers(request.headers);
    forwardedHeaders.delete("content-length");
    forwardedHeaders.delete("transfer-encoding");
    const authBody: Record<string, unknown> = {
      name: body.name,
      email: body.email,
      password: body.password,
    };
    if (typeof body.callbackURL === "string") authBody.callbackURL = body.callbackURL;
    return auth.handler(
      new Request(request.url, {
        method: "POST",
        headers: forwardedHeaders,
        body: JSON.stringify(authBody),
      }),
    );
  }

  if (path === "/api/auth/sign-in/email") {
    const limited = await enforceRateLimit(request, "owner-signin", 10, "15 m");
    if (limited) return limited;

    const response = await auth.handler(request);
    if (response.ok) {
      const result: unknown = await response.clone().json().catch(() => null);
      const signedInEmail = signedInEmailFromResponse(result);
      const adminEmails = new Set(
        (process.env.CUPOX_ADMIN_EMAILS ?? "")
          .split(",")
          .map(normalizeEmail)
          .filter(Boolean),
      );
      if (signedInEmail && adminEmails.has(signedInEmail)) {
        await sendAdminLoginAlert(signedInEmail, clientIp, request.headers.get("user-agent"));
      }
    }
    return response;
  }

  return auth.handler(request);
}

function ownerBusinessResponse(row: BusinessRow, serviceRows: ServiceRow[]) {
  return {
    id: row.id,
    name: row.name,
    sector: row.sector,
    sectorLabel: row.sectorLabel,
    tagline: row.tagline,
    address: row.address,
    plan: row.plan,
    services: serviceRows.map((service) => ({
      id: service.id,
      name: service.name,
      description: service.description,
      durationMinutes: row.plan === "free" ? 30 : service.durationMinutes,
      priceCLP: service.priceCLP,
      active: service.active,
    })),
  };
}

async function getOwnedBusiness(userId: string) {
  const [row] = await db
    .select()
    .from(businesses)
    .where(eq(businesses.ownerUserId, userId))
    .orderBy(asc(businesses.createdAt))
    .limit(1);
  if (!row) return null;
  const serviceRows = await db
    .select()
    .from(services)
    .where(eq(services.businessId, row.id))
    .orderBy(asc(services.position), asc(services.name));
  return { row, serviceRows, business: ownerBusinessResponse(row, serviceRows) };
}

function makeBusinessId(name: string) {
  const slug = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  return `${slug || "negocio"}-${randomUUID().slice(0, 8)}`;
}

async function validBusinessFields(body: Record<string, unknown>, currentSector?: string) {
  const name = text(body.name);
  const sector = text(body.sector);
  const category = await findCategory(sector, sector !== currentSector);
  const tagline = text(body.tagline);
  const address = text(body.address);
  const errors: Record<string, string> = {};
  if (name.length < 2 || name.length > 80) errors.name = "El nombre debe tener entre 2 y 80 caracteres.";
  if (!category) errors.sector = "Elige un tipo de negocio válido.";
  if (tagline.length > 120) errors.tagline = "La descripción debe tener máximo 120 caracteres.";
  if (address.length > 180) errors.address = "La dirección debe tener máximo 180 caracteres.";
  return { name, sector, sectorLabel: category?.name ?? "", tagline, address, errors };
}

function validServiceFields(body: Record<string, unknown>, partial = false) {
  const values: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  if (!partial || Object.hasOwn(body, "name")) {
    const name = text(body.name);
    if (name.length < 2 || name.length > 80) errors.name = "El nombre debe tener entre 2 y 80 caracteres.";
    else values.name = name;
  }
  if (!partial || Object.hasOwn(body, "description")) {
    const description = text(body.description);
    if (description.length > 500) errors.description = "La descripción debe tener máximo 500 caracteres.";
    else values.description = description;
  }
  if (!partial || Object.hasOwn(body, "durationMinutes")) {
    const duration = Number(body.durationMinutes);
    if (!Number.isInteger(duration) || duration < 5 || duration > 480) errors.durationMinutes = "La duración debe estar entre 5 y 480 minutos.";
    else values.durationMinutes = duration;
  }
  if (!partial || Object.hasOwn(body, "priceCLP")) {
    const price = Number(body.priceCLP);
    if (!Number.isInteger(price) || price < 0 || price > 100_000_000) errors.priceCLP = "Ingresa un precio válido en pesos chilenos.";
    else values.priceCLP = price;
  }
  if (Object.hasOwn(body, "active")) {
    if (typeof body.active !== "boolean") errors.active = "Estado de servicio inválido.";
    else values.active = body.active;
  }
  return { values, errors };
}

async function ownerApi(request: Request, path: string) {
  const session = await getSession(request);
  if (!session) return error(401, "Inicia sesión para administrar tu negocio.");
  const userId = session.user.id;

  if (path === "/api/businesses" && request.method === "POST") {
    const limited = await enforceRateLimit(request, "business-create", 5, "15 m");
    if (limited) return limited;
    const body = await readBody(request);
    if (!body || hasHoneypot(body)) return error(400, "Solicitud inválida.");
    const fields = await validBusinessFields(body);
    if (!fields) return Response.json({ error: "Revisa los datos del negocio." }, { status: 422 });
    if (fields.errors.name || fields.errors.sector || fields.errors.tagline || fields.errors.address) {
      return Response.json({ error: "Revisa los datos del negocio.", fieldErrors: fields.errors }, { status: 422 });
    }

    const existing = await getOwnedBusiness(userId);
    if (existing) return error(409, "Tu cuenta ya tiene un negocio registrado.");
    try {
      const [created] = await db
        .insert(businesses)
        .values({
          id: makeBusinessId(fields.name),
          ownerUserId: userId,
          name: fields.name,
          sector: fields.sector,
          sectorLabel: fields.sectorLabel,
          tagline: fields.tagline,
          address: fields.address,
          timezone: "America/Santiago",
          plan: "free",
          status: "active",
        })
        .returning();
      if (!created) return error(500, "No pudimos registrar el negocio.");
      return Response.json({ business: ownerBusinessResponse(created, []) }, { status: 201, headers: NO_STORE });
    } catch (cause) {
      if (isUniqueViolation(cause)) return error(409, "Tu cuenta ya tiene un negocio registrado.");
      throw cause;
    }
  }

  if (path === "/api/businesses/me" && request.method === "GET") {
    const result = await getOwnedBusiness(userId);
    return Response.json({ business: result?.business ?? null }, { headers: NO_STORE });
  }

  if (path === "/api/businesses/me/appointments" && request.method === "GET") {
    const result = await getOwnedBusiness(userId);
    if (!result) return error(404, "Primero registra tu negocio.");
    const today = nowIn(result.row.timezone);
    const bookingRows = await db
      .select()
      .from(appointments)
      .where(and(eq(appointments.businessId, result.row.id), eq(appointments.status, "confirmed"), gte(appointments.date, today.date)))
      .orderBy(asc(appointments.date), asc(appointments.startMinute))
      .limit(100);
    const serviceNames = new Map(result.serviceRows.map((service) => [service.id, service.name]));
    const upcomingBookings = bookingRows.filter((booking) => isUpcoming(booking, result.row.timezone));
    return Response.json({
      appointments: upcomingBookings.map((booking) => ({
        date: booking.date,
        time: toHHMM(booking.startMinute),
        customerName: booking.customerName,
        serviceName: serviceNames.get(booking.serviceId) ?? "Servicio",
      })),
    }, { headers: NO_STORE });
  }

  if (path === "/api/businesses/me" && request.method === "PUT") {
    const body = await readBody(request);
    if (!body) return error(400, "Solicitud inválida.");
    const owned = await getOwnedBusiness(userId);
    if (!owned) return error(404, "Primero registra tu negocio.");
    const fields = await validBusinessFields(body, owned.row.sector);
    if (!fields) return error(422, "Revisa los datos del negocio.");
    if (Object.keys(fields.errors).length) {
      return Response.json({ error: "Revisa los datos del negocio.", fieldErrors: fields.errors }, { status: 422 });
    }
    const [updated] = await db
      .update(businesses)
      .set({
        name: fields.name,
        sector: fields.sector,
        sectorLabel: fields.sectorLabel,
        tagline: fields.tagline,
        address: fields.address,
        updatedAt: new Date(),
      })
      .where(eq(businesses.ownerUserId, userId))
      .returning();
    if (!updated) return error(404, "Primero registra tu negocio.");
    const result = await getOwnedBusiness(userId);
    return Response.json({ business: result?.business ?? null }, { headers: NO_STORE });
  }

  const serviceCollectionPath = "/api/businesses/me/services";
  if (path === serviceCollectionPath && request.method === "POST") {
    const result = await getOwnedBusiness(userId);
    if (!result) return error(404, "Primero registra tu negocio.");
    const body = await readBody(request);
    if (!body) return error(400, "Solicitud inválida.");
    const parsed = validServiceFields(body);
    if (Object.keys(parsed.errors).length) {
      return Response.json({ error: "Revisa los datos del servicio.", fieldErrors: parsed.errors }, { status: 422 });
    }
    const creation = await db.transaction(async (tx) => {
      const [lockedBusiness] = await tx
        .select({ id: businesses.id, plan: businesses.plan })
        .from(businesses)
        .where(and(eq(businesses.id, result.row.id), eq(businesses.ownerUserId, userId)))
        .for("update");
      if (!lockedBusiness) return { missingBusiness: true as const };
      if (lockedBusiness.plan === "free" && Number(parsed.values.durationMinutes) !== 30) {
        return { premiumDuration: true as const };
      }

      const [serviceCountRow] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(services)
        .where(eq(services.businessId, lockedBusiness.id));
      const serviceCount = Number(serviceCountRow?.count ?? 0);
      if (lockedBusiness.plan === "free" && serviceCount >= 1) return { limitReached: true as const };

      const [created] = await tx
        .insert(services)
        .values({
          id: randomUUID(),
          businessId: lockedBusiness.id,
          name: String(parsed.values.name),
          description: String(parsed.values.description),
          durationMinutes: Number(parsed.values.durationMinutes),
          priceCLP: Number(parsed.values.priceCLP),
          position: serviceCount,
        })
        .returning();
      return { created };
    });
    if ("missingBusiness" in creation) return error(404, "Primero registra tu negocio.");
    if ("premiumDuration" in creation) return error(403, "Personalizar la duración es exclusivo del plan Premium.");
    if ("limitReached" in creation) return error(409, "El plan gratis permite un solo servicio. Edita el que ya tienes.");
    if (!creation.created) return error(500, "No pudimos agregar el servicio.");
    return Response.json({ service: creation.created }, { status: 201, headers: NO_STORE });
  }

  const serviceMatch = path.match(/^\/api\/businesses\/me\/services\/([^/]+)$/);
  if (serviceMatch && (request.method === "PATCH" || request.method === "DELETE")) {
    const result = await getOwnedBusiness(userId);
    if (!result) return error(404, "Primero registra tu negocio.");
    let serviceId: string;
    try {
      serviceId = decodeURIComponent(serviceMatch[1]);
    } catch {
      return error(400, "Servicio inválido.");
    }
    const [ownedService] = await db
      .select()
      .from(services)
      .where(and(eq(services.id, serviceId), eq(services.businessId, result.row.id)))
      .limit(1);
    if (!ownedService) return error(404, "Servicio no encontrado.");

    if (request.method === "DELETE") {
      const [archived] = await db
        .update(services)
        .set({ active: false, updatedAt: new Date() })
        .where(and(eq(services.id, serviceId), eq(services.businessId, result.row.id)))
        .returning();
      return Response.json({ service: archived }, { headers: NO_STORE });
    }

    const body = await readBody(request);
    if (!body) return error(400, "Solicitud inválida.");
    const parsed = validServiceFields(body, true);
    if (Object.keys(parsed.errors).length) {
      return Response.json({ error: "Revisa los datos del servicio.", fieldErrors: parsed.errors }, { status: 422 });
    }
    if (result.row.plan === "free" && Object.hasOwn(body, "durationMinutes") && Number(body.durationMinutes) !== 30) {
      return error(403, "Personalizar la duración es exclusivo del plan Premium.");
    }
    const values = { ...parsed.values, updatedAt: new Date() } as Partial<ServiceRow>;
    if (result.row.plan === "free") values.durationMinutes = 30;
    const [updated] = await db
      .update(services)
      .set(values)
      .where(and(eq(services.id, serviceId), eq(services.businessId, result.row.id)))
      .returning();
    return Response.json({ service: updated }, { headers: NO_STORE });
  }

  if (path.startsWith("/api/businesses")) return error(405, "Método no permitido.");
  return error(404, "Ruta no encontrada.");
}

async function catalogApi(request: Request) {
  if (request.method !== "GET") return error(405, "Método no permitido.");
  const limited = await enforceRateLimit(request, "catalog", 90, "1 m");
  if (limited) return limited;
  const businessesList = await getPublicBusinesses();
  return Response.json(
    {
      businesses: businessesList.businesses,
      categories: businessesList.categories,
      bookingWindowDays: BOOKING_WINDOW_DAYS,
      today: nowIn("America/Santiago").date,
    },
    { headers: NO_STORE },
  );
}

async function availabilityApi(request: Request, url: URL) {
  if (request.method !== "GET") return error(405, "Método no permitido.");
  const limited = await enforceRateLimit(request, "availability", 30, "1 m");
  if (limited) return limited;
  const business = await findBusiness(url.searchParams.get("business"));
  if (!business) return error(404, "Negocio no encontrado.");
  const service = findService(business, url.searchParams.get("service"));
  if (!service) return error(404, "Servicio no encontrado.");
  const date = url.searchParams.get("date") ?? "";
  if (!isValidDate(date)) return error(400, "Fecha inválida.");

  const busy = await db
    .select({ startMinute: appointments.startMinute, durationMinutes: appointments.durationMinutes })
    .from(appointments)
    .where(and(eq(appointments.businessId, business.id), eq(appointments.date, date), eq(appointments.status, "confirmed")));
  return Response.json({ date, ...slotsFor(business, date, service.durationMinutes, busy) }, { headers: NO_STORE });
}

async function bookingApi(request: Request) {
  if (request.method !== "POST") return error(405, "Método no permitido.");
  const limited = await enforceRateLimit(request, "booking", 5, "3 m");
  if (limited) return limited;
  const body = await readBody(request);
  if (!body || hasHoneypot(body)) return error(400, "Solicitud inválida.");
  if (!(await verifyTurnstile(text(body.turnstileToken), "booking"))) {
    return error(422, "No pudimos verificar el formulario. Completa la comprobación e inténtalo otra vez.");
  }

  const business = await findBusiness(text(body.businessId));
  if (!business) return error(400, "Negocio no encontrado.");
  const service = findService(business, text(body.serviceId));
  if (!service) return error(400, "Servicio no encontrado.");

  const date = text(body.date);
  const time = text(body.time);
  if (!isValidDate(date) || !/^\d{2}:\d{2}$/.test(time)) return error(400, "Fecha u hora inválida.");

  const name = text(body.name);
  const email = normalizeEmail(text(body.email));
  const phone = text(body.phone);
  const notes = text(body.notes);
  const fieldErrors: Record<string, string> = {};
  if (name.length < 2 || name.length > 80) fieldErrors.name = "Ingresa tu nombre (2 a 80 caracteres).";
  if (!isEmail(email) || email.length > 120) fieldErrors.email = "Ingresa un correo válido.";
  if (phone && !/^[+\d][\d\s-]{6,19}$/.test(phone)) fieldErrors.phone = "Teléfono inválido.";
  if (notes.length > 500) fieldErrors.notes = "Máximo 500 caracteres.";
  if (Object.keys(fieldErrors).length) return Response.json({ error: "Revisa los datos ingresados.", fieldErrors }, { status: 422 });

  const start = toMinutes(time);
  const duration = service.durationMinutes;
  const busy = await db
    .select({ startMinute: appointments.startMinute, durationMinutes: appointments.durationMinutes })
    .from(appointments)
    .where(and(eq(appointments.businessId, business.id), eq(appointments.date, date), eq(appointments.status, "confirmed")));
  if (!isSlotBookable(business, date, start, duration, busy)) {
    return error(409, "Ese horario ya no está disponible. Elige otro, por favor.");
  }

  let created: Appointment | null = null;
  try {
    const result = await db.execute(sql`
      with appt as (
        insert into appointments
          (code, business_id, service_id, date, start_minute, duration_minutes, customer_name, customer_email, customer_phone, notes)
        values
          (${newCode()}, ${business.id}, ${service.id}, ${date}, ${start}, ${duration}, ${name}, ${email}, ${phone}, ${notes})
        returning *
      ), occupied as (
        insert into appointment_slots (business_id, date, minute, appointment_id)
        select appt.business_id, appt.date, minute, appt.id
        from appt, generate_series(appt.start_minute, appt.start_minute + appt.duration_minutes - 1, ${SLOT_GRANULE_MINUTES}::int) as minute
        returning 1
      )
      select appt.*, (select count(*) from occupied) as occupied_count from appt
    `);
    const row = rowsOf(result)[0];
    if (row) created = toAppointment(row);
  } catch (cause) {
    if (isUniqueViolation(cause)) return error(409, "Ese horario ya no está disponible. Elige otro, por favor.");
    throw cause;
  }

  if (!created) return error(409, "Ese horario ya no está disponible. Elige otro, por favor.");
  return Response.json(present(created, business, service), { status: 201, headers: NO_STORE });
}

async function appointmentApi(request: Request, codeInput: string, cancel: boolean) {
  const expectedMethod = cancel ? "POST" : "GET";
  if (request.method !== expectedMethod) return error(405, "Método no permitido.");
  const limited = await enforceRateLimit(request, cancel ? "reservation-cancel" : "reservation-lookup", 10, "1 m");
  if (limited) return limited;
  let code: string;
  try {
    code = normalizeCode(decodeURIComponent(codeInput));
  } catch {
    return error(400, "Código de reserva inválido.");
  }
  const url = new URL(request.url);
  let email = "";
  if (cancel) {
    const body = await readBody(request);
    if (!body) return error(400, "Solicitud inválida.");
    email = text(body.email);
  } else {
    email = url.searchParams.get("email") ?? "";
  }
  email = normalizeEmail(email);
  if (!code || !email || !isEmail(email)) return error(400, "Ingresa el código y el correo de la reserva.");

  const [found] = await db
    .select()
    .from(appointments)
    .where(and(eq(appointments.code, code), eq(appointments.customerEmail, email)))
    .limit(1);
  if (!found) return error(422, "No encontramos una reserva con ese código y correo.");

  const business = await findBusiness(found.businessId, true);
  const service = business?.services.find((candidate) => candidate.id === found.serviceId);
  if (!cancel) return Response.json(present(found, business, service), { headers: NO_STORE });
  if (found.status !== "confirmed") return error(409, "Esta reserva ya estaba cancelada.");
  if (!business || !isUpcoming(found, business.timezone)) return error(409, "Solo puedes cancelar reservas futuras.");

  const result = await db.execute(sql`
    with cancelled as (
      update appointments set status = 'cancelled', cancelled_at = now()
      where id = ${found.id} and status = 'confirmed'
      returning *
    ), freed as (
      delete from appointment_slots where appointment_id in (select id from cancelled) returning 1
    )
    select cancelled.*, (select count(*) from freed) as freed_count from cancelled
  `);
  const row = rowsOf(result)[0];
  return Response.json(present(row ? toAppointment(row) : { ...found, status: "cancelled" }, business, service), { headers: NO_STORE });
}

async function dispatch(request: Request, clientIp?: string) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  if (path === "/api/admin" || path.startsWith("/api/admin/")) return adminApi(request, path);
  if (path === "/api/config" && request.method === "GET") {
    return Response.json({ turnstileSiteKey: process.env.TURNSTILE_SITE_KEY ?? "" }, { headers: NO_STORE });
  }
  if (path === "/api/catalog") return catalogApi(request);
  if (path === "/api/availability") return availabilityApi(request, url);
  if (path === "/api/appointments" && request.method === "POST") return bookingApi(request);
  const appointmentMatch = path.match(/^\/api\/appointments\/([^/]+)(\/cancel)?$/);
  if (appointmentMatch) return appointmentApi(request, appointmentMatch[1], Boolean(appointmentMatch[2]));
  if (path === "/api/businesses" || path.startsWith("/api/businesses/")) return ownerApi(request, path);
  if (path === "/api/auth" || path.startsWith("/api/auth/")) return authenticate(request, path, clientIp ?? clientIpFromRequest(request));
  return error(404, "Ruta no encontrada.");
}

export async function handleApi(request: Request, clientIp?: string) {
  try {
    return await dispatch(request, clientIp);
  } catch {
    return error(500, "No pudimos completar la solicitud. Intenta nuevamente.");
  }
}
