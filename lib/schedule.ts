import { BOOKING_WINDOW_DAYS, MIN_LEAD_MINUTES, type Business } from "./catalog.js";

export const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

export const toHHMM = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDate(value: string) {
  if (!DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

// Fecha (YYYY-MM-DD) y minuto del día actuales en la zona horaria del negocio.
export function nowIn(timezone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minute: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

export type Busy = { startMinute: number; durationMinutes: number };

const overlaps = (start: number, duration: number, busy: Busy[]) =>
  busy.some((b) => start < b.startMinute + b.durationMinutes && b.startMinute < start + duration);

// Devuelve los horarios de inicio posibles para un servicio en una fecha.
export function slotsFor(business: Business, date: string, duration: number, busy: Busy[]) {
  const hours = business.hours[weekday(date)];
  const now = nowIn(business.timezone);
  const lastDate = addDays(now.date, BOOKING_WINDOW_DAYS);
  if (!hours || date < now.date || date > lastDate) return { open: false, slots: [] as { time: string; available: boolean }[] };

  const open = toMinutes(hours.open);
  const close = toMinutes(hours.close);
  const earliest = date === now.date ? now.minute + MIN_LEAD_MINUTES : -1;
  const slots: { time: string; available: boolean }[] = [];
  for (let start = open; start + duration <= close; start += business.slotStepMinutes) {
    if (start < earliest) continue;
    slots.push({ time: toHHMM(start), available: !overlaps(start, duration, busy) });
  }
  return { open: true, slots };
}

export function isSlotBookable(business: Business, date: string, start: number, duration: number, busy: Busy[]) {
  const { slots } = slotsFor(business, date, duration, busy);
  return slots.some((s) => s.available && toMinutes(s.time) === start);
}
