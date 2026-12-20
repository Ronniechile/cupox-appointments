import { handleApi } from "../../lib/api.js";

function handleAuthRoute(request: Request) {
  const rewrittenUrl = new URL(request.url);
  const authRoute = rewrittenUrl.searchParams.get("__authRoute");

  if (authRoute === null) return handleApi(request);
  if (authRoute !== "verify-email") {
    return Response.json({ error: "Ruta de autenticación no encontrada." }, { status: 404 });
  }

  rewrittenUrl.searchParams.delete("__authRoute");
  rewrittenUrl.pathname = "/api/auth/verify-email";

  const routedRequest = new Proxy(request, {
    get(target, property) {
      if (property === "url") return rewrittenUrl.toString();

      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) as Request;

  return handleApi(routedRequest);
}

export function GET(request: Request) {
  return handleAuthRoute(request);
}
