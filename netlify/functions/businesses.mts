import type { Config } from "@netlify/functions";
import { handleApi } from "../../lib/api.js";

export default handleApi;

export const config: Config = {
  path: ["/api/businesses", "/api/businesses/*"],
  method: ["GET", "POST", "PUT", "PATCH", "DELETE"],
};
