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
  /** Cloudflare R2 (compatível com S3). Liga só com as quatro variáveis; sem elas os documentos vão para UPLOAD_DIR. */
  r2: {
    enabled: Boolean(process.env.R2_ENDPOINT && process.env.R2_BUCKET && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY),
    endpoint: process.env.R2_ENDPOINT ?? "",
    bucket: process.env.R2_BUCKET ?? "",
    region: process.env.R2_REGION || "auto",
    accessKeyId: process.env.R2_ACCESS_KEY_ID ?? "",
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY ?? "",
  },
  pglitePath: process.env.PGLITE_PATH ?? "./data/pglite",
  resendKey: process.env.RESEND_API_KEY ?? "",
  mailFrom: process.env.MAIL_FROM ?? "Propósito Hub <nao-responder@propositohub.com.br>",
  notifyEmail: process.env.NOTIFY_EMAIL ?? "",
  /** Segredo (whsec_...) do webhook do Resend para a caixa de entrada. Sem ele o webhook recusa tudo. */
  resendWebhookSecret: process.env.RESEND_WEBHOOK_SECRET ?? "",
  /** Remetente das respostas da caixa de entrada (o endereço que recebe). Padrão: MAIL_FROM. */
  mailInboxFrom: process.env.MAIL_INBOX_FROM ?? "",
  groqKey: process.env.GROQ_API_KEY ?? "",
  geminiKey: process.env.GEMINI_API_KEY ?? "",
  whatsappToken: process.env.WHATSAPP_TOKEN ?? "",
  whatsappPhoneId: process.env.WHATSAPP_PHONE_ID ?? "",
  whatsappNotify: process.env.WHATSAPP_NOTIFY_TO ?? "",
  /** API oficial de grupos da Meta: só para conta comercial oficial (OBA). Desligada, o grupo é criado à mão pelo painel. */
  whatsappGroups: process.env.WHATSAPP_GROUPS_ENABLED === "1",
  turnstileSecret: process.env.TURNSTILE_SECRET ?? "",
  googleClientId: process.env.GOOGLE_CLIENT_ID ?? "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
  /** Se vazio, usa APP_URL + /api/auth/google/callback. */
  googleCallbackUrl: process.env.GOOGLE_CALLBACK_URL ?? "",
  ga4: process.env.VITE_GA4_ID ?? "",
  /** Canal público para titulares de dados (LGPD). Opcional: sem ele, o texto remete ao formulário do Hub. */
  privacyEmail: process.env.PRIVACY_EMAIL ?? "",
  privacyOfficer: process.env.PRIVACY_OFFICER ?? "",
  /** Valor inicial do interruptor das camadas (Admin > Manutenção), enquanto o Master não mexer nele. Só "1" liga. */
  get featureCamadas() { return process.env.FEATURE_CAMADAS === "1"; },
  /** Categorias a mais no Consórcio, separadas por vírgula. "Implementos" aqui é só o valor inicial do interruptor do Master. */
  get consorcioExtras() { return (process.env.CONSORCIO_CATEGORIAS_EXTRA ?? "Implementos").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 10); },
};
