import type { Config } from "@netlify/functions";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { appointments, SLOT_GRANULE_MINUTES, type Appointment } from "../../db/schema.js";
import { findBusiness, findService } from "../../lib/catalog.js";
import { isSlotBookable, isValidDate, toMinutes } from "../../lib/schedule.js";
import { error, isEmail, isUniqueViolation, newCode, normalizeEmail, present, rowsOf, toAppointment } from "../../lib/appointments.js";

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export default async (req: Request) => {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return error(400, "Solicitud inválida.");
  }

  const business = findBusiness(str(body.businessId));
  if (!business) return error(400, "Negocio no encontrado.");
  const service = findService(business, str(body.serviceId));
  if (!service) return error(400, "Servicio no encontrado.");

  const date = str(body.date);
  const time = str(body.time);
  if (!isValidDate(date) || !/^\d{2}:\d{2}$/.test(time)) return error(400, "Fecha u hora inválida.");

  const name = str(body.name);
  const email = normalizeEmail(str(body.email));
  const phone = str(body.phone);
  const notes = str(body.notes);
  const fieldErrors: Record<string, string> = {};
  if (name.length < 2 || name.length > 80) fieldErrors.name = "Ingresa tu nombre (2 a 80 caracteres).";
  if (!isEmail(email) || email.length > 120) fieldErrors.email = "Ingresa un correo válido.";
  if (phone && !/^[+\d][\d\s-]{6,19}$/.test(phone)) fieldErrors.phone = "Teléfono inválido.";
  if (notes.length > 500) fieldErrors.notes = "Máximo 500 caracteres.";
  if (Object.keys(fieldErrors).length) {
    return Response.json({ error: "Revisa los datos ingresados.", fieldErrors }, { status: 422 });
  }

  const start = toMinutes(time);
  const duration = service.durationMinutes;

  const busy = await db
    .select({ startMinute: appointments.startMinute, durationMinutes: appointments.durationMinutes })
    .from(appointments)
    .where(and(eq(appointments.businessId, business.id), eq(appointments.date, date), eq(appointments.status, "confirmed")));
  if (!isSlotBookable(business, date, start, duration, busy)) {
    return error(409, "Ese horario ya no está disponible. Elige otro, por favor.");
  }

  // La cita y su ocupación se insertan en una sola sentencia: si algún tramo ya
  // está tomado (reserva simultánea), la clave primaria la rechaza y no queda nada a medias.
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
        select appt.business_id, appt.date, g, appt.id
        from appt, generate_series(appt.start_minute, appt.start_minute + appt.duration_minutes - 1, ${SLOT_GRANULE_MINUTES}::int) as g
        returning 1
      )
      select appt.*, (select count(*) from occupied) as occupied_count from appt
    `);
    created = toAppointment(rowsOf(result)[0]);
  } catch (e) {
    if (isUniqueViolation(e)) return error(409, "Ese horario ya no está disponible. Elige otro, por favor.");
    throw e;
  }

  if (!created) return error(409, "Ese horario ya no está disponible. Elige otro, por favor.");
  return Response.json(present(created), { status: 201 });
};

export const config: Config = {
  path: "/api/appointments",
  method: "POST",
  rateLimit: {
    windowSize: 900,
    windowLimit: 5,
    aggregateBy: ["ip"],
    action: "rate_limit",
  },
};
