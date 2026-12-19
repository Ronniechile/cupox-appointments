import type { Config } from "@netlify/functions";
import { handleApi } from "../../lib/api.js";

export default handleApi;

export const config: Config = {
  path: "/api/auth/*",
  method: ["GET", "POST", "OPTIONS"],
};
