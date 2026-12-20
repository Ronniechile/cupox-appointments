import { handleApi } from "../../../../lib/api.js";

export function POST(request: Request) {
  return handleApi(request);
}
