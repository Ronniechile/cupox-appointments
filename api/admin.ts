import { handleApi } from "../lib/api.js";

function handleAdminRoute(request: Request) {
  const rewrittenUrl = new URL(request.url);
  const adminPath = rewrittenUrl.searchParams.get("__adminRoute");

  if (adminPath === null) return handleApi(request);

  if (
    adminPath.startsWith("/") ||
    adminPath.includes("\\") ||
    adminPath.split("/").some((segment) => segment === "." || segment === "..")
  ) {
    return Response.json({ error: "Ruta administrativa no encontrada." }, { status: 404 });
  }

  rewrittenUrl.searchParams.delete("__adminRoute");
  rewrittenUrl.pathname = adminPath ? `/api/admin/${adminPath}` : "/api/admin";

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
  return handleAdminRoute(request);
}

export function POST(request: Request) {
  return handleAdminRoute(request);
}

export function PATCH(request: Request) {
  return handleAdminRoute(request);
}

export function DELETE(request: Request) {
  return handleAdminRoute(request);
}

export function OPTIONS(request: Request) {
  return handleAdminRoute(request);
}
