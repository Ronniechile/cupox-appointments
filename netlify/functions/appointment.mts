import type { Config } from "@netlify/functions";
import { handleApi } from "../../lib/api.js";

export default handleApi;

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
