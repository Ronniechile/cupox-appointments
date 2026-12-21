import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

let redisClient: Redis | null = null;
const limiters = new Map<string, Ratelimit>();

function getLimiter(name: string, count: number, window: string) {
  const cached = limiters.get(name);
  if (cached) return cached;

  const url = process.env.KV_REST_API_URL;
  const token = process.env.KV_REST_API_TOKEN;
  if (!url || !token) throw new Error("Shared rate-limit storage is not configured.");

  redisClient ??= new Redis({ url, token });
  const limiter = new Ratelimit({
    redis: redisClient,
    limiter: Ratelimit.slidingWindow(count, window as `${number} ${"s" | "m" | "h" | "d"}`),
    prefix: `cupox:${name}`,
  });
  limiters.set(name, limiter);
  return limiter;
}

export function clientIpFromRequest(request: Request) {
  const candidates = [
    request.headers.get("x-nf-client-connection-ip"),
    request.headers.get("x-real-ip"),
    request.headers.get("x-forwarded-for")?.split(",", 1)[0],
  ];
  return candidates
    .map((value) => value?.trim())
    .find((value): value is string => Boolean(value && isIP(value)));
}

function requestKey(request: Request) {
  return createHash("sha256").update(clientIpFromRequest(request) ?? "unknown").digest("hex");
}

export async function enforceRateLimit(
  request: Request,
  name: string,
  count: number,
  window: string,
) {
  try {
    const result = await getLimiter(name, count, window).limit(requestKey(request));
    if (result.success) return null;
    return Response.json({ error: "Demasiados intentos. Espera un momento y vuelve a intentarlo." }, { status: 429 });
  } catch {
    return Response.json({ error: "El servicio está temporalmente ocupado. Intenta nuevamente." }, { status: 503 });
  }
}

export async function verifyTurnstile(token: string, expectedAction: string) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  const expectedHostnames = new Set(
    (process.env.TURNSTILE_HOSTNAMES ?? "")
      .split(",")
      .map((hostname) => hostname.trim().toLowerCase())
      .filter(Boolean),
  );
  if (!secret || !token || token.length > 2048 || expectedHostnames.size === 0) return false;

  try {
    const body = new URLSearchParams({ secret, response: token });
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return false;
    const result = (await response.json()) as { success?: boolean; action?: string; hostname?: string };
    return (
      result.success === true &&
      result.action === expectedAction &&
      typeof result.hostname === "string" &&
      expectedHostnames.has(result.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}
