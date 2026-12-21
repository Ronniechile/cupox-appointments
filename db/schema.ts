import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("emailVerified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expiresAt").notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
  ipAddress: text("ipAddress"),
  userAgent: text("userAgent"),
  userId: text("userId")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("accountId").notNull(),
  providerId: text("providerId").notNull(),
  userId: text("userId")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("accessToken"),
  refreshToken: text("refreshToken"),
  idToken: text("idToken"),
  accessTokenExpiresAt: timestamp("accessTokenExpiresAt"),
  refreshTokenExpiresAt: timestamp("refreshTokenExpiresAt"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("createdAt").notNull().defaultNow(),
  updatedAt: timestamp("updatedAt").notNull().defaultNow(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expiresAt").notNull(),
  createdAt: timestamp("createdAt").defaultNow(),
  updatedAt: timestamp("updatedAt").defaultNow(),
});

export const businessCategories = pgTable(
  "business_categories",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    position: integer("position").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("business_categories_name_lower_idx").on(sql`lower(${table.name})`)],
);

export type CategoryRow = typeof businessCategories.$inferSelect;

export const businesses = pgTable(
  "businesses",
  {
    id: text("id").primaryKey(),
    ownerUserId: text("owner_user_id"),
    name: text("name").notNull(),
    sector: text("sector").notNull(),
    sectorLabel: text("sector_label").notNull(),
    tagline: text("tagline").notNull().default(""),
    address: text("address").notNull().default(""),
    timezone: text("timezone").notNull().default("America/Santiago"),
    plan: text("plan").notNull().default("free"),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("businesses_owner_user_idx")
      .on(table.ownerUserId)
      .where(sql`${table.ownerUserId} is not null`),
    uniqueIndex("businesses_owner_user_unique_idx")
      .on(table.ownerUserId)
      .where(sql`${table.ownerUserId} is not null`),
  ],
);

export const services = pgTable(
  "services",
  {
    id: text("id").primaryKey(),
    businessId: text("business_id").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    durationMinutes: integer("duration_minutes").notNull(),
    priceCLP: integer("price_clp").notNull().default(0),
    active: boolean("active").notNull().default(true),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("services_business_position_idx").on(table.businessId, table.position)],
);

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
  (table) => [
    index("appointments_business_date_idx")
      .on(table.businessId, table.date)
      .where(sql`${table.status} = 'confirmed'`),
  ],
);

export type Appointment = typeof appointments.$inferSelect;
export type BusinessRow = typeof businesses.$inferSelect;
export type ServiceRow = typeof services.$inferSelect;

export const SLOT_GRANULE_MINUTES = 30;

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
  (table) => [
    primaryKey({ columns: [table.businessId, table.date, table.minute] }),
    index("appointment_slots_appointment_idx").on(table.appointmentId),
  ],
);
