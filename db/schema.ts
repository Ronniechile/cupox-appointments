import { sql } from "drizzle-orm";
import { pgTable, serial, text, integer, date, timestamp, index, primaryKey } from "drizzle-orm/pg-core";

export const appointments = pgTable(
  "appointments",
  {
    id: serial().primaryKey(),
    code: text().notNull().unique(),
    businessId: text("business_id").notNull(),
    serviceId: text("service_id").notNull(),
    date: date({ mode: "string" }).notNull(),
    startMinute: integer("start_minute").notNull(),
    durationMinutes: integer("duration_minutes").notNull(),
    customerName: text("customer_name").notNull(),
    customerEmail: text("customer_email").notNull(),
    customerPhone: text("customer_phone").notNull().default(""),
    notes: text().notNull().default(""),
    status: text().notNull().default("confirmed"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  },
  (t) => [
    index("appointments_business_date_idx")
      .on(t.businessId, t.date)
      .where(sql`${t.status} = 'confirmed'`),
  ],
);

export type Appointment = typeof appointments.$inferSelect;

// Ocupación por tramos de 5 minutos. La clave primaria impide que dos citas
// confirmadas se superpongan en el mismo negocio, incluso con reservas simultáneas.
export const SLOT_GRANULE_MINUTES = 5;

export const appointmentSlots = pgTable(
  "appointment_slots",
  {
    businessId: text("business_id").notNull(),
    date: date({ mode: "string" }).notNull(),
    minute: integer().notNull(),
    appointmentId: integer("appointment_id")
      .notNull()
      .references(() => appointments.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.businessId, t.date, t.minute] }), index("appointment_slots_appointment_idx").on(t.appointmentId)],
);
