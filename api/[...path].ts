import { handleApi } from "../lib/api.js";

export default async function handler(request: Request) {
  return handleApi(request);
}
