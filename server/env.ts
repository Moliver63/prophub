const DEV_JWT = "dev-secret-troque-em-producao";
const isProd = process.env.NODE_ENV === "production";
// Em produção o servidor se recusa a subir sem um segredo de sessão próprio e forte.
if (isProd && (!process.env.JWT_SECRET || process.env.JWT_SECRET === DEV_JWT || process.env.JWT_SECRET.length < 32)) {
  throw new Error("JWT_SECRET ausente, padrão ou curto demais (mínimo 32 caracteres). Configure antes de subir em produção.");
}

export const env = {
  port: Number(process.env.PORT ?? 3000),
  isProd: process.env.NODE_ENV === "production",
  databaseUrl: process.env.DATABASE_URL ?? "",
  jwtSecret: process.env.JWT_SECRET ?? DEV_JWT,
  appUrl: process.env.APP_URL ?? "http://localhost:3000",
  masterEmail: process.env.MASTER_EMAIL ?? "master@propositopartners.local",
  masterPassword: process.env.MASTER_PASSWORD ?? "",
  uploadDir: process.env.UPLOAD_DIR ?? "./data/uploads",
  pglitePath: process.env.PGLITE_PATH ?? "./data/pglite",
  resendKey: process.env.RESEND_API_KEY ?? "",
  mailFrom: process.env.MAIL_FROM ?? "Propósito Hub <nao-responder@propositopartners.com>",
  notifyEmail: process.env.NOTIFY_EMAIL ?? "",
  groqKey: process.env.GROQ_API_KEY ?? "",
  geminiKey: process.env.GEMINI_API_KEY ?? "",
  whatsappToken: process.env.WHATSAPP_TOKEN ?? "",
  whatsappPhoneId: process.env.WHATSAPP_PHONE_ID ?? "",
  whatsappNotify: process.env.WHATSAPP_NOTIFY_TO ?? "",
  turnstileSecret: process.env.TURNSTILE_SECRET ?? "",
  googleClientId: process.env.GOOGLE_CLIENT_ID ?? "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
  /** Se vazio, usa APP_URL + /api/auth/google/callback. */
  googleCallbackUrl: process.env.GOOGLE_CALLBACK_URL ?? "",
  ga4: process.env.VITE_GA4_ID ?? "",
  /** Canal público para titulares de dados (LGPD). Opcional: sem ele, o texto remete ao formulário do Hub. */
  privacyEmail: process.env.PRIVACY_EMAIL ?? "",
  privacyOfficer: process.env.PRIVACY_OFFICER ?? "",
};
