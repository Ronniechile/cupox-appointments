import { randomInt } from "node:crypto";
import { findBusiness, findService } from "./catalog.js";
import { nowIn, toHHMM } from "./schedule.js";
import type { Appointment } from "../db/schema.js";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const newCode = () =>
  "CPX-" + Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");

export const normalizeCode = (code: string) => code.trim().toUpperCase();
export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);

export function isUpcoming(a: Appointment) {
  const business = findBusiness(a.businessId);
  if (!business) return false;
  const now = nowIn(business.timezone);
  return a.date > now.date || (a.date === now.date && a.startMinute > now.minute);
}

// Forma pública de una cita (sin id interno).
export function present(a: Appointment) {
  const business = findBusiness(a.businessId);
  const service = business ? findService(business, a.serviceId) : undefined;
  return {
    code: a.code,
    status: a.status,
    date: a.date,
    time: toHHMM(a.startMinute),
    endTime: toHHMM(a.startMinute + a.durationMinutes),
    durationMinutes: a.durationMinutes,
    customerName: a.customerName,
    customerEmail: a.customerEmail,
    customerPhone: a.customerPhone,
    notes: a.notes,
    business: business
      ? { id: business.id, name: business.name, sector: business.sector, sectorLabel: business.sectorLabel, address: business.address }
      : { id: a.businessId, name: a.businessId },
    service: service ? { id: service.id, name: service.name, priceCLP: service.priceCLP } : { id: a.serviceId, name: a.serviceId },
    cancellable: a.status === "confirmed" && isUpcoming(a),
  };
}

export const error = (status: number, message: string) => Response.json({ error: message }, { status });

// db.execute devuelve un arreglo o { rows } según el driver.
export function rowsOf(result: unknown): Record<string, unknown>[] {
  if (Array.isArray(result)) return result as Record<string, unknown>[];
  return ((result as { rows?: Record<string, unknown>[] })?.rows ?? []) as Record<string, unknown>[];
}

const toDateString = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const toDateOrNull = (v: unknown) => (v == null ? null : v instanceof Date ? v : new Date(String(v)));

export function toAppointment(r: Record<string, unknown>): Appointment {
  return {
    id: Number(r.id),
    code: String(r.code),
    businessId: String(r.business_id),
    serviceId: String(r.service_id),
    date: toDateString(r.date),
    startMinute: Number(r.start_minute),
    durationMinutes: Number(r.duration_minutes),
    customerName: String(r.customer_name),
    customerEmail: String(r.customer_email),
    customerPhone: String(r.customer_phone ?? ""),
    notes: String(r.notes ?? ""),
    status: String(r.status),
    createdAt: toDateOrNull(r.created_at) ?? new Date(),
    cancelledAt: toDateOrNull(r.cancelled_at),
  };
}

export function isUniqueViolation(e: unknown): boolean {
  for (let cur: any = e, i = 0; cur && i < 5; cur = cur.cause, i++) {
    if (cur.code === "23505") return true;
  }
  return /duplicate key|unique constraint/i.test(String((e as any)?.message ?? "") + String((e as any)?.cause?.message ?? ""));
}
