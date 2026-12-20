import type { Config, Context } from "@netlify/functions";
import { handleApi } from "../../lib/api.js";

export default (request: Request, context: Context) => handleApi(request, context.ip);

export const config: Config = {
  path: "/api/auth/*",
  method: ["GET", "POST", "OPTIONS"],
};
