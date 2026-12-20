import type { Config } from "@netlify/functions";
import { handleApi } from "../../lib/api.js";

export default handleApi;

export const config: Config = {
  path: ["/api/admin", "/api/admin/*"],
  method: ["GET", "POST", "PATCH", "DELETE"],
};
