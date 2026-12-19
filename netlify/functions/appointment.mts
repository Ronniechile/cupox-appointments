import type { Config, Context } from "@netlify/functions";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db/index.js";
import { appointments } from "../../db/schema.js";
import { error, isUpcoming, normalizeCode, normalizeEmail, present, rowsOf, toAppointment } from "../../lib/appointments.js";

// Consulta (GET) y cancelación (POST …/cancel) de una cita. Se exige código + correo.
export default async (req: Request, context: Context) => {
  const code = normalizeCode(context.params.code ?? "");
  const isCancel = new URL(req.url).pathname.endsWith("/cancel");
  if ((req.method === "POST") !== isCancel) return error(405, "Método no permitido.");
  let email = "";
  if (req.method === "GET") {
    email = new URL(req.url).searchParams.get("email") ?? "";
  } else {
    try {
      email = String((await req.json()).email ?? "");
    } catch {
      return error(400, "Solicitud inválida.");
    }
  }
  email = normalizeEmail(email);
  if (!code || !email) return error(400, "Ingresa el código y el correo de la reserva.");

  const [found] = await db
    .select()
    .from(appointments)
    .where(and(eq(appointments.code, code), eq(appointments.customerEmail, email)))
    .limit(1);
  if (!found) return error(422, "No encontramos una reserva con ese código y correo.");

  if (req.method === "GET") return Response.json(present(found), { headers: { "cache-control": "no-store" } });

  if (found.status !== "confirmed") return error(409, "Esta reserva ya estaba cancelada.");
  if (!isUpcoming(found)) return error(409, "Solo puedes cancelar reservas futuras.");

  // Cancela y libera los tramos ocupados en una sola sentencia.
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
  return Response.json(present(row ? toAppointment(row) : { ...found, status: "cancelled" }));
};

export const config: Config = {
  path: ["/api/appointments/:code", "/api/appointments/:code/cancel"],
  method: ["GET", "POST"],
  rateLimit: {
    windowSize: 60,
    windowLimit: 10,
    aggregateBy: ["ip"],
    action: "rate_limit",
  },
};
