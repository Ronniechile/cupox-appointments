import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "../db/index.js";
import { businessCategories, businesses, services, type BusinessRow, type CategoryRow, type ServiceRow } from "../db/schema.js";

export type Service = {
  id: string;
  name: string;
  description: string;
  durationMinutes: number;
  priceCLP: number;
};

export type DayHours = { open: string; close: string } | null;
export type Sector = string;

export type Category = { id: string; name: string };

export async function listCategories(includeInactive = false): Promise<CategoryRow[]> {
  const query = db.select().from(businessCategories);
  const rows = includeInactive
    ? await query.orderBy(asc(businessCategories.position), asc(businessCategories.name))
    : await query.where(eq(businessCategories.active, true)).orderBy(asc(businessCategories.position), asc(businessCategories.name));
  return rows;
}

export async function findCategory(id: string, requireActive = true) {
  if (!id || id.length > 60) return undefined;
  const conditions = [eq(businessCategories.id, id)];
  if (requireActive) conditions.push(eq(businessCategories.active, true));
  const [row] = await db.select().from(businessCategories).where(and(...conditions)).limit(1);
  return row;
}

const FREE_HOURS: DayHours[] = [
  null,
  ...Array.from({ length: 6 }, () => ({ open: "08:00", close: "19:00" })),
];

export const FREE_SLOT_STEP_MINUTES = 30;
export const BOOKING_WINDOW_DAYS = 30;
export const MIN_LEAD_MINUTES = 60;

export type Business = {
  id: string;
  name: string;
  sector: Sector;
  sectorLabel: string;
  tagline: string;
  address: string;
  timezone: string;
  slotStepMinutes: number;
  hours: DayHours[];
  services: Service[];
};

function toService(row: ServiceRow, plan: string): Service {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    durationMinutes: plan === "free" ? 30 : row.durationMinutes,
    priceCLP: row.priceCLP,
  };
}

function toBusiness(row: BusinessRow, serviceRows: ServiceRow[], includeInactive = false): Business {
  return {
    id: row.id,
    name: row.name,
    sector: row.sector as Sector,
    sectorLabel: row.sectorLabel,
    tagline: row.tagline,
    address: row.address,
    timezone: row.timezone,
    slotStepMinutes: FREE_SLOT_STEP_MINUTES,
    hours: FREE_HOURS,
    services: serviceRows.filter((service) => includeInactive || service.active).map((service) => toService(service, row.plan)),
  };
}

export async function getPublicBusinesses(): Promise<{ businesses: Business[]; categories: Category[] }> {
  const rows = await db
    .select({ business: businesses })
    .from(businesses)
    .innerJoin(businessCategories, and(eq(businessCategories.id, businesses.sector), eq(businessCategories.active, true)))
    .where(and(eq(businesses.status, "active"), eq(businesses.plan, "premium")))
    .orderBy(asc(businesses.name), asc(businesses.id))
    .then((result) => result.map((row) => row.business));

  const usedSectors = new Set(rows.map((row) => row.sector));
  const categories = (await listCategories())
    .filter((category) => usedSectors.has(category.id))
    .map((category) => ({ id: category.id, name: category.name }));

  if (rows.length === 0) return { businesses: [], categories };

  const serviceRows = await db
    .select()
    .from(services)
    .where(and(inArray(services.businessId, rows.map((row) => row.id)), eq(services.active, true)))
    .orderBy(asc(services.position), asc(services.name));


  return {
    businesses: rows.map((row) => toBusiness(row, serviceRows.filter((service) => service.businessId === row.id))),
    categories,
  };
}

export async function findBusiness(id: string | null | undefined, includeInactive = false) {
  if (!id) return undefined;
  const conditions = [eq(businesses.id, id)];
  if (!includeInactive) conditions.push(eq(businesses.status, "active"));
  const [row] = await db.select().from(businesses).where(and(...conditions)).limit(1);
  if (!row) return undefined;

  const serviceConditions = [eq(services.businessId, row.id)];
  if (!includeInactive) serviceConditions.push(eq(services.active, true));
  const serviceRows = await db
    .select()
    .from(services)
    .where(and(...serviceConditions))
    .orderBy(asc(services.position), asc(services.name));

  return toBusiness(row, serviceRows, includeInactive);
}

export function findService(business: Business, id: string | null | undefined) {
  return business.services.find((service) => service.id === id);
}
