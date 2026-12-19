import type { Config } from "@netlify/functions";
import { and, eq } from "drizzle-orm";
import { db } from "../../db/index.js";
import { appointments } from "../../db/schema.js";
import { findBusiness, findService } from "../../lib/catalog.js";
import { isValidDate, slotsFor } from "../../lib/schedule.js";
import { error } from "../../lib/appointments.js";

export default async (req: Request) => {
  const url = new URL(req.url);
  const business = findBusiness(url.searchParams.get("business"));
  if (!business) return error(400, "Negocio no encontrado.");
  const service = findService(business, url.searchParams.get("service"));
  if (!service) return error(400, "Servicio no encontrado.");
  const date = url.searchParams.get("date") ?? "";
  if (!isValidDate(date)) return error(400, "Fecha inválida.");

  const busy = await db
    .select({ startMinute: appointments.startMinute, durationMinutes: appointments.durationMinutes })
    .from(appointments)
    .where(and(eq(appointments.businessId, business.id), eq(appointments.date, date), eq(appointments.status, "confirmed")));

  const result = slotsFor(business, date, service.durationMinutes, busy);
  return Response.json({ date, ...result }, { headers: { "cache-control": "no-store" } });
};

export const config: Config = {
  path: "/api/availability",
  method: "GET",
  rateLimit: {
    windowSize: 60,
    windowLimit: 30,
    aggregateBy: ["ip"],
    action: "rate_limit",
  },
};
