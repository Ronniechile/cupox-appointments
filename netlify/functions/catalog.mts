import type { Config } from "@netlify/functions";
import { BOOKING_WINDOW_DAYS, businesses } from "../../lib/catalog.js";
import { nowIn } from "../../lib/schedule.js";

export default async () => {
  return Response.json(
    { businesses, bookingWindowDays: BOOKING_WINDOW_DAYS, today: nowIn("America/Santiago").date },
    { headers: { "cache-control": "public, max-age=60" } },
  );
};

export const config: Config = {
  path: "/api/catalog",
  method: "GET",
  rateLimit: {
    windowSize: 60,
    windowLimit: 60,
    aggregateBy: ["ip"],
    action: "rate_limit",
  },
};
