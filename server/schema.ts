import { pgTable, serial, text, timestamp, integer, jsonb, numeric, boolean, index, uniqueIndex } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  /** Alternativa ao e-mail no login. Minúsculas, único, opcional. */
  username: text("username"),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  /** master | analista | cliente | indicador */
  role: text("role").notNull().default("cliente"),
  phone: text("phone"),
  active: boolean("active").notNull().default(true),
  /** false quando a conta nasceu pelo Google e ainda não tem senha própria. */
  passwordSet: boolean("password_set").notNull().default(true),
  /** Cadastro próprio (cliente) só ganha acesso completo depois do ok do Master. Contas antigas e convidadas nascem aprovadas. */
  approved: boolean("approved").notNull().default(true),
  approvedAt: timestamp("approved_at"),
  /** Analista só importa dados na Base CRM se o Master liberar. Master sempre pode. */
  canImport: boolean("can_import").notNull().default(false),
  /** Recusa do cadastro: quando e o motivo (opcional). Conta recusada fica inativa; o Master pode reconsiderar. */
  rejectedAt: timestamp("rejected_at"),
  rejectReason: text("reject_reason"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ emailIdx: uniqueIndex("users_email_idx").on(t.email), usernameIdx: uniqueIndex("users_username_idx").on(t.username) }));

/** Identidades externas (Google). Só identifica a pessoa; papel e permissões ficam em users.role e nas regras do Hub. */
export const authIdentities = pgTable("auth_identities", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  provider: text("provider").notNull(),
  subject: text("subject").notNull(),
  email: text("email").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  lastLoginAt: timestamp("last_login_at"),
}, (t) => ({ subjIdx: uniqueIndex("auth_identities_provider_subject_idx").on(t.provider, t.subject), userIdx: uniqueIndex("auth_identities_user_provider_idx").on(t.userId, t.provider) }));

export const demands = pgTable("demands", {
  id: serial("id").primaryKey(),
  protocol: text("protocol").notNull(),
  userId: integer("user_id").references(() => users.id),
  indicatorId: integer("indicator_id"),
  profile: text("profile").notNull(), // PF | PJ
  services: jsonb("services").$type<string[]>().notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  stage: text("stage").notNull().default("novo"),
  contactName: text("contact_name").notNull(),
  contactRole: text("contact_role"),
  contactEmail: text("contact_email").notNull(),
  contactPhone: text("contact_phone"),
  companyOrPerson: text("company_or_person"),
  amount: numeric("amount", { precision: 16, scale: 2 }),
  assignee: text("assignee"),
  aiSummary: text("ai_summary"),
  internalNotes: text("internal_notes"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => ({ protoIdx: uniqueIndex("demands_protocol_idx").on(t.protocol), stageIdx: index("demands_stage_idx").on(t.stage) }));

export const demandDocs = pgTable("demand_docs", {
  id: serial("id").primaryKey(),
  demandId: integer("demand_id").notNull().references(() => demands.id, { onDelete: "cascade" }),
  itemId: text("item_id").notNull(), // groupKey:docKey
  status: text("status").notNull().default("pendente"),
  fileName: text("file_name"),
  fileUrl: text("file_url"),
  note: text("note"),
  checkedBy: text("checked_by"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => ({ uq: uniqueIndex("demand_docs_uq").on(t.demandId, t.itemId, t.fileName) }));

export const indicators = pgTable("indicators", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  legalName: text("legal_name").notNull(),
  document: text("document").notNull(), // CNPJ ou CPF
  address: text("address"),
  pixKey: text("pix_key"),
  commissionPct: numeric("commission_pct", { precision: 5, scale: 2 }).notNull().default("0"),
  code: text("code").notNull(),
  status: text("status").notNull().default("pendente"), // pendente | ativo | suspenso
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ codeIdx: uniqueIndex("indicators_code_idx").on(t.code) }));

export const contractAcceptances = pgTable("contract_acceptances", {
  id: serial("id").primaryKey(),
  indicatorId: integer("indicator_id").notNull().references(() => indicators.id),
  version: text("version").notNull(),
  textHash: text("text_hash").notNull(),
  signerName: text("signer_name").notNull(),
  signerDocument: text("signer_document").notNull(),
  ip: text("ip"),
  userAgent: text("user_agent"),
  acceptedAt: timestamp("accepted_at").notNull().defaultNow(),
  countersignedBy: text("countersigned_by"),
  countersignedAt: timestamp("countersigned_at"),
});

export const closings = pgTable("closings", {
  id: serial("id").primaryKey(),
  demandId: integer("demand_id").references(() => demands.id),
  indicatorId: integer("indicator_id"),
  product: text("product").notNull(), // Câmbio, Corban, Seguro...
  bank: text("bank"),
  closedAt: timestamp("closed_at").notNull().defaultNow(),
  originator: text("originator"),
  clientName: text("client_name").notNull(),
  currency: text("currency"),
  quantity: numeric("quantity", { precision: 18, scale: 2 }),
  closingRate: numeric("closing_rate", { precision: 12, scale: 6 }),
  coverRate: numeric("cover_rate", { precision: 12, scale: 6 }),
  totalBrl: numeric("total_brl", { precision: 18, scale: 2 }),
  gross: numeric("gross", { precision: 16, scale: 2 }).notNull().default("0"),
  taxes: numeric("taxes", { precision: 16, scale: 2 }).notNull().default("0"),
  expenses: numeric("expenses", { precision: 16, scale: 2 }).notNull().default("0"),
});

export const commissions = pgTable("commissions", {
  id: serial("id").primaryKey(),
  indicatorId: integer("indicator_id").notNull().references(() => indicators.id),
  closingId: integer("closing_id").notNull().references(() => closings.id),
  pct: numeric("pct", { precision: 5, scale: 2 }).notNull(),
  netResult: numeric("net_result", { precision: 16, scale: 2 }).notNull(),
  amount: numeric("amount", { precision: 16, scale: 2 }).notNull(),
  status: text("status").notNull().default("a_pagar"), // a_pagar | pago | cancelado
  paidAt: timestamp("paid_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ uq: uniqueIndex("commissions_closing_uq").on(t.closingId, t.indicatorId) }));

export const apiKeys = pgTable("api_keys", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  prefix: text("prefix").notNull(),
  hash: text("hash").notNull(),
  /** read | write */
  scopes: jsonb("scopes").$type<string[]>().notNull(),
  lastUsedAt: timestamp("last_used_at"),
  revokedAt: timestamp("revoked_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const webhooks = pgTable("webhooks", {
  id: serial("id").primaryKey(),
  url: text("url").notNull(),
  secret: text("secret").notNull(),
  events: jsonb("events").$type<string[]>().notNull(),
  active: boolean("active").notNull().default(true),
  lastStatus: text("last_status"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const auditLog = pgTable("audit_log", {
  id: serial("id").primaryKey(),
  actor: text("actor").notNull(),
  action: text("action").notNull(),
  entity: text("entity"),
  entityId: text("entity_id"),
  meta: jsonb("meta").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const quotesCache = pgTable("quotes_cache", {
  id: serial("id").primaryKey(),
  symbol: text("symbol").notNull(),
  buy: numeric("buy", { precision: 12, scale: 6 }),
  sell: numeric("sell", { precision: 12, scale: 6 }),
  refDate: text("ref_date"),
  source: text("source").notNull(),
  fetchedAt: timestamp("fetched_at").notNull().defaultNow(),
}, (t) => ({ symIdx: uniqueIndex("quotes_symbol_idx").on(t.symbol) }));

/* ===== Base comum do hub (clientes, parceiros, consultas, ofertas, operações, alertas) ===== */

export const hubClients = pgTable("hub_clients", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").references(() => users.id),
  advisorId: integer("advisor_id").references(() => users.id),
  type: text("type").notNull().default("PF"), // PF | PJ
  name: text("name").notNull(),
  document: text("document"),
  email: text("email").notNull(),
  phone: text("phone"),
  /** preferências usadas para ordenar propostas em todos os produtos */
  preferences: jsonb("preferences").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ emailIdx: index("hub_clients_email_idx").on(t.email), advisorIdx: index("hub_clients_advisor_idx").on(t.advisorId) }));

export const partners = pgTable("partners", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  kind: text("kind").notNull(), // corretora_cambio | banco | seguradora | credito
  products: jsonb("products").$type<string[]>().notNull(),
  active: boolean("active").notNull().default(true),
  /** parametrizado | manual | http */
  connectorMode: text("connector_mode").notNull().default("parametrizado"),
  /** parametrização por produto. Câmbio: PartnerPricing. http: { url, secret } */
  config: jsonb("config").$type<Record<string, any>>().notNull().default({}),
  demo: boolean("demo").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const inquiries = pgTable("inquiries", {
  id: serial("id").primaryKey(),
  protocol: text("protocol").notNull(),
  product: text("product").notNull(),
  clientId: integer("client_id").notNull().references(() => hubClients.id),
  createdBy: integer("created_by").references(() => users.id),
  /** parâmetros do produto. Câmbio: direction, currency, amountForeign, purpose */
  params: jsonb("params").$type<Record<string, any>>().notNull(),
  prefsSnapshot: jsonb("prefs_snapshot").$type<Record<string, any>>().notNull().default({}),
  sharedWithClient: boolean("shared_with_client").notNull().default(true),
  referenceRate: jsonb("reference_rate").$type<Record<string, any>>(),
  /** auto: consulta aos parceiros | manual: pedido de cotação à equipe quando não houve ofertas */
  requestMode: text("request_mode").notNull().default("auto"),
  /** chave gerada pelo formulário; o mesmo envio repetido devolve o mesmo pedido */
  requestKey: text("request_key"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ protoIdx: uniqueIndex("inquiries_protocol_idx").on(t.protocol), clientIdx: index("inquiries_client_idx").on(t.clientId), keyIdx: uniqueIndex("inquiries_request_key_idx").on(t.clientId, t.requestKey) }));

export const offers = pgTable("offers", {
  id: serial("id").primaryKey(),
  inquiryId: integer("inquiry_id").notNull().references(() => inquiries.id, { onDelete: "cascade" }),
  partnerId: integer("partner_id").notNull().references(() => partners.id),
  /** simulacao | proposta */
  kind: text("kind").notNull().default("simulacao"),
  /** aguardando_parceiro | valida | expirada | escolhida | recusada */
  status: text("status").notNull().default("valida"),
  metrics: jsonb("metrics").$type<Record<string, any>>(),
  expiresAt: timestamp("expires_at"),
  source: text("source").notNull(), // ex.: "parametrizado + PTAX BCB", "proposta manual", "API do parceiro"
  partnerReference: text("partner_reference"),
  pendencies: jsonb("pendencies").$type<string[]>().notNull().default([]),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => ({ inqIdx: index("offers_inquiry_idx").on(t.inquiryId) }));

export const operations = pgTable("operations", {
  id: serial("id").primaryKey(),
  inquiryId: integer("inquiry_id").notNull().references(() => inquiries.id),
  offerId: integer("offer_id").notNull().references(() => offers.id),
  clientId: integer("client_id").notNull().references(() => hubClients.id),
  product: text("product").notNull(),
  status: text("status").notNull().default("proposta_solicitada"),
  confirmedAt: timestamp("confirmed_at"),
  confirmedBy: text("confirmed_by"),
  confirmationIp: text("confirmation_ip"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => ({ inqIdx: uniqueIndex("operations_offer_idx").on(t.offerId) }));

export const caseEvents = pgTable("case_events", {
  id: serial("id").primaryKey(),
  inquiryId: integer("inquiry_id").references(() => inquiries.id, { onDelete: "cascade" }),
  operationId: integer("operation_id").references(() => operations.id),
  stepKey: text("step_key"),
  label: text("label").notNull(),
  owner: text("owner").notNull(), // cliente | assessor | parceiro | hub
  mode: text("mode").notNull().default("auto"), // auto | manual
  /** pendente | feito */
  status: text("status").notNull().default("feito"),
  actor: text("actor"),
  at: timestamp("at").notNull().defaultNow(),
}, (t) => ({ inqIdx: index("case_events_inquiry_idx").on(t.inquiryId) }));

export const alertRules = pgTable("alert_rules", {
  id: serial("id").primaryKey(),
  clientId: integer("client_id").notNull().references(() => hubClients.id),
  createdBy: integer("created_by").references(() => users.id),
  product: text("product").notNull().default("cambio"),
  /** fx_target_cost (ativo) | cashflow_gap (próxima etapa) */
  kind: text("kind").notNull(),
  params: jsonb("params").$type<Record<string, any>>().notNull(),
  channels: jsonb("channels").$type<string[]>().notNull(), // app | email | whatsapp
  notifyClient: boolean("notify_client").notNull().default(true),
  notifyAdvisor: boolean("notify_advisor").notNull().default(true),
  active: boolean("active").notNull().default(true),
  cooldownMinutes: integer("cooldown_minutes").notNull().default(720),
  lastTriggeredAt: timestamp("last_triggered_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const notifications = pgTable("notifications", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  title: text("title").notNull(),
  body: text("body").notNull(),
  link: text("link"),
  channelStatus: jsonb("channel_status").$type<Record<string, string>>().notNull().default({}),
  readAt: timestamp("read_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ userIdx: index("notifications_user_idx").on(t.userId) }));

export const consents = pgTable("consents", {
  id: serial("id").primaryKey(),
  clientId: integer("client_id").notNull().references(() => hubClients.id),
  inquiryId: integer("inquiry_id").references(() => inquiries.id),
  scope: text("scope").notNull(),
  partnerIds: jsonb("partner_ids").$type<number[]>().notNull(),
  fields: jsonb("fields").$type<string[]>().notNull(),
  grantedBy: text("granted_by").notNull(),
  grantedAt: timestamp("granted_at").notNull().defaultNow(),
  revokedAt: timestamp("revoked_at"),
});

/** Procedência e circulação dos dados: quem recebeu, de onde veio, quando atualizou. */
export const dataFlows = pgTable("data_flows", {
  id: serial("id").primaryKey(),
  clientId: integer("client_id").references(() => hubClients.id),
  inquiryId: integer("inquiry_id").references(() => inquiries.id, { onDelete: "cascade" }),
  direction: text("direction").notNull(), // enviado | recebido
  counterparty: text("counterparty").notNull(),
  dataset: text("dataset").notNull(),
  fields: jsonb("fields").$type<string[]>().notNull().default([]),
  mode: text("mode").notNull(), // api | manual | webhook | calculo
  at: timestamp("at").notNull().defaultNow(),
}, (t) => ({ inqIdx: index("data_flows_inquiry_idx").on(t.inquiryId) }));

export const shares = pgTable("shares", {
  id: serial("id").primaryKey(),
  inquiryId: integer("inquiry_id").notNull().references(() => inquiries.id, { onDelete: "cascade" }),
  offerId: integer("offer_id"),
  channel: text("channel").notNull(), // email | whatsapp_direto | manual_grupo
  recipient: text("recipient"),
  status: text("status").notNull(), // enviado | falhou | link_aberto | manual
  kind: text("kind").notNull(),
  sharedBy: text("shared_by").notNull(),
  at: timestamp("at").notNull().defaultNow(),
});

/** Fila de eventos para CRM, ERP e automações, com retentativa e etapa manual. */
export const outbox = pgTable("outbox", {
  id: serial("id").primaryKey(),
  event: text("event").notNull(),
  payload: jsonb("payload").$type<Record<string, any>>().notNull(),
  webhookId: integer("webhook_id"),
  /** pendente | entregue | falhou | manual */
  status: text("status").notNull().default("pendente"),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at").notNull().defaultNow(),
  lastError: text("last_error"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  deliveredAt: timestamp("delivered_at"),
}, (t) => ({ stIdx: index("outbox_status_idx").on(t.status, t.nextAttemptAt) }));

/** Convites para a equipe (master, analista, assessor). O token aparece uma vez; aqui só o hash SHA-256. */
export const staffInvites = pgTable("staff_invites", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  role: text("role").notNull(),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  invitedBy: integer("invited_by").notNull().references(() => users.id),
  acceptedAt: timestamp("accepted_at"),
  acceptedBy: integer("accepted_by").references(() => users.id),
  revokedAt: timestamp("revoked_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ tokenIdx: uniqueIndex("staff_invites_token_idx").on(t.tokenHash), emailIdx: index("staff_invites_email_idx").on(t.email) }));

/** Links de nova senha (uso único). No banco fica só o hash SHA-256 do token. requestedBy nulo = pedido pela própria pessoa. */
export const passwordResets = pgTable("password_resets", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  usedAt: timestamp("used_at"),
  requestedBy: integer("requested_by").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ tokenIdx: uniqueIndex("password_resets_token_idx").on(t.tokenHash), userIdx: index("password_resets_user_idx").on(t.userId) }));

/** Configurações do sistema em chave e valor (ex.: "modules", o painel de manutenção). */
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedBy: text("updated_by"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/* ===== Base do CRM de gestão (importada da planilha/HTML da Propósito) ===== */

/**
 * Registros do CRM em formato único: o que varia por tipo vive em `data` (jsonb). Tipos novos entram sem migração.
 * kind: client | pipe | cambio | other | contact | partner | partner_access | referral | institution | position | position_asset
 */
export const crmRecords = pgTable("crm_records", {
  id: serial("id").primaryKey(),
  kind: text("kind").notNull(),
  /** chave estável dentro do tipo (linha da planilha, id do pipe). Reimportar atualiza em vez de duplicar. */
  ref: text("ref").notNull(),
  line: integer("line"),
  name: text("name"),
  data: jsonb("data").$type<Record<string, any>>().notNull(),
  /** planilha | site | equipe. Quem criou o registro. */
  source: text("source").notNull().default("planilha"),
  /** Campos digitados no sistema (site ou equipe). A reimportação da planilha só preenche esses campos se estiverem vazios. */
  manualKeys: jsonb("manual_keys").$type<string[]>().notNull().default([]),
  updatedBy: text("updated_by"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => ({ refIdx: uniqueIndex("crm_records_kind_ref_idx").on(t.kind, t.ref), nameIdx: index("crm_records_kind_name_idx").on(t.kind, t.name) }));

/** Conjuntos que não são lista de linhas: cabeçalhos, séries financeiras, metas, scorecard, planilha de fechamentos. */
export const crmDatasets = pgTable("crm_datasets", {
  key: text("key").primaryKey(),
  payload: jsonb("payload").$type<any>().notNull(),
  source: text("source"),
  importedAt: timestamp("imported_at").notNull().defaultNow(),
});

export const crmImports = pgTable("crm_imports", {
  id: serial("id").primaryKey(),
  actor: text("actor").notNull(),
  source: text("source"),
  counts: jsonb("counts").$type<Record<string, number>>().notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
