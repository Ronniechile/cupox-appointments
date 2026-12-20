function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

export async function sendResendVerificationEmail(
  email: string,
  verificationUrl: string,
  fetcher: typeof fetch = fetch,
) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;

  if (!apiKey || !from) {
    throw new Error("Resend email settings are unavailable");
  }

  const response = await fetcher("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [email],
      subject: "Confirma tu correo de Cupox",
      text: `Confirma tu correo para activar tu cuenta de Cupox. El enlace vence en 1 hora. Después de confirmar, vuelve al panel e inicia sesión: ${verificationUrl}`,
      html: `<p>Confirma tu correo para activar tu cuenta de Cupox.</p><p><a href="${escapeHtml(verificationUrl)}">Confirmar mi correo</a></p><p>El enlace vence en 1 hora. Después de confirmar, vuelve al panel e inicia sesión.</p>`,
    }),
  });

  if (!response.ok) {
    throw new Error(`Resend rejected the verification email (${response.status})`);
  }
}
