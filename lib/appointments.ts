import { randomInt } from "node:crypto";
import { nowIn, toHHMM } from "./schedule.js";
import type { Appointment } from "../db/schema.js";
import type { Business, Service } from "./catalog.js";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const newCode = () =>
  "CPX-" + Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");

export const normalizeCode = (code: string) => code.trim().toUpperCase();
export const normalizeEmail = (email: string) => email.trim().toLowerCase();
export const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);

export function isUpcoming(appointment: Appointment, timezone = "America/Santiago") {
  const now = nowIn(timezone);
  return appointment.date > now.date || (appointment.date === now.date && appointment.startMinute > now.minute);
}

export function present(appointment: Appointment, business?: Business, service?: Service) {
  return {
    code: appointment.code,
    status: appointment.status,
    date: appointment.date,
    time: toHHMM(appointment.startMinute),
    endTime: toHHMM(appointment.startMinute + appointment.durationMinutes),
    durationMinutes: appointment.durationMinutes,
    customerName: appointment.customerName,
    customerEmail: appointment.customerEmail,
    customerPhone: appointment.customerPhone,
    notes: appointment.notes,
    business: business
      ? {
          id: business.id,
          name: business.name,
          sector: business.sector,
          sectorLabel: business.sectorLabel,
          address: business.address,
        }
      : { id: appointment.businessId, name: appointment.businessId },
    service: service
      ? { id: service.id, name: service.name, priceCLP: service.priceCLP }
      : { id: appointment.serviceId, name: appointment.serviceId },
    cancellable: appointment.status === "confirmed" && isUpcoming(appointment, business?.timezone),
  };
}

export const error = (status: number, message: string) => Response.json({ error: message }, { status });

export function rowsOf(result: unknown): Record<string, unknown>[] {
  if (Array.isArray(result)) return result as Record<string, unknown>[];
  return ((result as { rows?: Record<string, unknown>[] })?.rows ?? []) as Record<string, unknown>[];
}

const toDateString = (value: unknown) =>
  value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
const toDateOrNull = (value: unknown) => (value == null ? null : value instanceof Date ? value : new Date(String(value)));

export function toAppointment(row: Record<string, unknown>): Appointment {
  return {
    id: Number(row.id),
    code: String(row.code),
    businessId: String(row.business_id),
    serviceId: String(row.service_id),
    date: toDateString(row.date),
    startMinute: Number(row.start_minute),
    durationMinutes: Number(row.duration_minutes),
    customerName: String(row.customer_name),
    customerEmail: String(row.customer_email),
    customerPhone: String(row.customer_phone ?? ""),
    notes: String(row.notes ?? ""),
    status: String(row.status),
    createdAt: toDateOrNull(row.created_at) ?? new Date(),
    cancelledAt: toDateOrNull(row.cancelled_at),
  };
}

export function isUniqueViolation(errorValue: unknown): boolean {
  for (let current: any = errorValue, depth = 0; current && depth < 5; current = current.cause, depth++) {
    if (current.code === "23505") return true;
  }
  return /duplicate key|unique constraint/i.test(
    String((errorValue as any)?.message ?? "") + String((errorValue as any)?.cause?.message ?? ""),
  );
}
