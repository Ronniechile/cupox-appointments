import { handleApi } from "../../lib/api.js";

export function GET(request: Request) {
  return handleApi(request);
}

export function PUT(request: Request) {
  return handleApi(request);
}
