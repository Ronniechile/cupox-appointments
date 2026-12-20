import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { sendResendVerificationEmail } from "../lib/resend-email.ts";

const originalApiKey = process.env.RESEND_API_KEY;
const originalFrom = process.env.RESEND_FROM_EMAIL;

afterEach(() => {
  if (originalApiKey === undefined) delete process.env.RESEND_API_KEY;
  else process.env.RESEND_API_KEY = originalApiKey;
  if (originalFrom === undefined) delete process.env.RESEND_FROM_EMAIL;
  else process.env.RESEND_FROM_EMAIL = originalFrom;
});

test("sends the verification link through the Resend API", async () => {
  process.env.RESEND_API_KEY = "re_test_key";
  process.env.RESEND_FROM_EMAIL = "Cupox <test@example.com>";
  let capturedUrl;
  let capturedOptions;

  await sendResendVerificationEmail(
    "owner@example.com",
    "https://cupox.example/verify?token=test&callbackURL=%2F",
    async (url, options) => {
      capturedUrl = url;
      capturedOptions = options;
      return new Response(null, { status: 200 });
    },
  );

  assert.equal(capturedUrl, "https://api.resend.com/emails");
  assert.equal(capturedOptions.method, "POST");
  assert.equal(capturedOptions.headers.Authorization, "Bearer re_test_key");
  assert.equal(capturedOptions.headers["Content-Type"], "application/json");

  const payload = JSON.parse(capturedOptions.body);
  assert.equal(payload.from, "Cupox <test@example.com>");
  assert.deepEqual(payload.to, ["owner@example.com"]);
  assert.match(payload.text, /https:\/\/cupox\.example\/verify\?token=test&callbackURL=%2F/);
  assert.match(payload.text, /enlace vence en 1 hora/i);
  assert.match(payload.html, /token=test&amp;callbackURL=/);
  assert.match(payload.html, /el enlace vence en 1 hora/i);
});

test("fails closed when Resend settings are unavailable", async () => {
  delete process.env.RESEND_API_KEY;
  delete process.env.RESEND_FROM_EMAIL;

  await assert.rejects(
    sendResendVerificationEmail("owner@example.com", "https://cupox.example/verify", async () => {
      throw new Error("fetch should not be called");
    }),
    /Resend email settings are unavailable/,
  );
});

test("reports a failed Resend API response", async () => {
  process.env.RESEND_API_KEY = "re_test_key";
  process.env.RESEND_FROM_EMAIL = "Cupox <test@example.com>";

  await assert.rejects(
    sendResendVerificationEmail("owner@example.com", "https://cupox.example/verify", async () =>
      new Response(null, { status: 503 }),
    ),
    /Resend rejected the verification email \(503\)/,
  );
});
