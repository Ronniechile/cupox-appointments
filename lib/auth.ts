import { getContext } from "@netlify/functions";
import { betterAuth } from "better-auth";
import { pool } from "../db/index.js";
import { sendResendVerificationEmail } from "./resend-email.js";

function originFrom(value?: string) {
  if (!value) return null;
  try {
    const candidate = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    const url = new URL(candidate);
    return url.protocol === "https:" || url.hostname === "localhost" ? url.origin : null;
  } catch {
    return null;
  }
}

function uniqueOrigins(values: Array<string | undefined>) {
  return [...new Set(values.map(originFrom).filter((value): value is string => Boolean(value)))];
}

const isDevelopment = process.env.NODE_ENV === "development";
const baseURL =
  originFrom(process.env.BETTER_AUTH_URL) ??
  originFrom(process.env.VERCEL_PROJECT_PRODUCTION_URL) ??
  originFrom(process.env.VERCEL_URL) ??
  originFrom(process.env.URL) ??
  originFrom(process.env.DEPLOY_PRIME_URL) ??
  originFrom(process.env.DEPLOY_URL) ??
  originFrom(process.env.V0_RUNTIME_URL) ??
  undefined;

const configuredOrigins = (process.env.BETTER_AUTH_TRUSTED_ORIGINS ?? "")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);

const deploymentOrigins = uniqueOrigins([
  process.env.URL,
  process.env.DEPLOY_URL,
  process.env.DEPLOY_PRIME_URL,
  process.env.VERCEL_URL,
  process.env.VERCEL_PROJECT_PRODUCTION_URL,
]);

const developmentOrigins = isDevelopment
  ? uniqueOrigins([
      "http://localhost:3000",
      "http://localhost:8888",
      process.env.V0_RUNTIME_URL,
      process.env.V0_DEV_APP_URL,
      process.env.V0_BUILD_URL,
      process.env.V0_SANDBOX_URL,
    ])
  : [];

async function queueVerificationEmail(email: string, url: string) {
  const delivery = sendResendVerificationEmail(email, url).catch((cause: unknown) => {
    console.error("[auth] Resend verification email failed", cause instanceof Error ? cause.name : "unknown");
  });

  try {
    getContext().waitUntil(delivery);
  } catch {
    return delivery;
  }
}

export const auth = betterAuth({
  database: pool,
  baseURL,
  emailAndPassword: {
    enabled: true,
    autoSignIn: false,
    requireEmailVerification: true,
  },
  emailVerification: {
    sendVerificationEmail: ({ user, url }) => queueVerificationEmail(user.email, url),
    sendOnSignUp: true,
    sendOnSignIn: true,
    autoSignInAfterVerification: true,
  },
  trustedOrigins: [...new Set([...(baseURL ? [baseURL] : []), ...deploymentOrigins, ...developmentOrigins, ...configuredOrigins])],
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },
  ...(isDevelopment
    ? {
        advanced: {
          defaultCookieAttributes: {
            sameSite: "none" as const,
            secure: true,
          },
        },
      }
    : {}),
});
