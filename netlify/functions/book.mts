import type { Config } from "@netlify/functions";
import { handleApi } from "../../lib/api.js";

export default handleApi;

export const config: Config = {
  path: "/api/appointments",
  method: "POST",
  rateLimit: {
    windowSize: 180,
    windowLimit: 5,
    aggregateBy: ["ip"],
    action: "rate_limit",
  },
};
