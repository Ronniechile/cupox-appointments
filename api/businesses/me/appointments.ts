import { handleApi } from "../../../lib/api.js";

export function GET(request: Request) {
  return handleApi(request);
}
