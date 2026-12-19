import { handleApi } from "../../../../lib/api.js";

export function PATCH(request: Request) {
  return handleApi(request);
}
