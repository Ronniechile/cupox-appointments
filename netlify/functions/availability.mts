import type { Config } from "@netlify/functions";
import { handleApi } from "../../lib/api.js";

export default handleApi;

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
