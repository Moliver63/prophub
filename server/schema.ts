import { pgTable, serial, text, timestamp, integer, jsonb, numeric, boolean, index, uniqueIndex, date } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  /** Alternativa ao e-mail no login. Minúsculas, único, opcional. */
  username: text("username"),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  /** master | socio | analista (na tela: Assistente) | assessor | correspondente | indicador | cliente. Regras em shared/staff.ts. */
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
  /** Pode ver e editar a Base de cálculo (percentuais de repartição do câmbio). O Master sempre pode. */
  canEditCalcBase: boolean("can_edit_calc_base").notNull().default(false),
  /** Senha provisória definida pelo Master: a pessoa precisa trocar no primeiro acesso antes de usar o sistema. */
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  /** Sobe a cada troca de senha, redefinição, desativação ou mudança de papel: sessões com versão antiga deixam de valer. */
  sessionVersion: integer("session_version").notNull().default(0),
  /** E-mail confirmado (link, convite, Google ou redefinição de senha). Sem isso a conta não assume cliente pelo e-mail. */
  emailVerifiedAt: timestamp("email_verified_at"),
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
  /** Assessor ou analista que vai atender a demanda, definido pelo Master. */
  assessorId: integer("assessor_id").references(() => users.id),
  assignedAt: timestamp("assigned_at"),
  assignedBy: text("assigned_by"),
  aiSummary: text("ai_summary"),
  internalNotes: text("internal_notes"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => ({ protoIdx: uniqueIndex("demands_protocol_idx").on(t.protocol), stageIdx: index("demands_stage_idx").on(t.stage), assessorIdx: index("demands_assessor_idx").on(t.assessorId) }));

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
  /** instituição (fonte única: partners) */
  partnerId: integer("partner_id").references(() => partners.id),
  /** fechamento gerado pela liquidação de uma consulta do hub: no máximo um por consulta */
  inquiryId: integer("inquiry_id").references(() => inquiries.id),
  versionId: integer("version_id").references(() => proposalVersions.id),
  revenue: numeric("revenue", { precision: 16, scale: 2 }),
  grossMargin: numeric("gross_margin", { precision: 16, scale: 2 }),
  directCosts: numeric("direct_costs", { precision: 16, scale: 2 }),
  operatingMargin: numeric("operating_margin", { precision: 16, scale: 2 }),
  commissionsTotal: numeric("commissions_total", { precision: 16, scale: 2 }),
  resultAfterCommissions: numeric("result_after_commissions", { precision: 16, scale: 2 }),
  /** cálculo completo (motor de câmbio) guardado como foi feito */
  economics: jsonb("economics").$type<Record<string, any>>(),
  createdBy: text("created_by"),
  /** Estorno: o fechamento fica registrado, sai do faturamento e as comissões são canceladas. */
  reversedAt: timestamp("reversed_at"),
  reversedBy: text("reversed_by"),
  reverseReason: text("reverse_reason"),
}, (t) => ({ inqUq: uniqueIndex("closings_inquiry_uq").on(t.inquiryId) }));

export const commissions = pgTable("commissions", {
  id: serial("id").primaryKey(),
  /** indicador | parceiro */
  partyType: text("party_type").notNull().default("indicador"),
  indicatorId: integer("indicator_id").references(() => indicators.id),
  partnerId: integer("partner_id").references(() => partners.id),
  ruleId: integer("rule_id").references(() => commissionRules.id),
  /** margem_operacional | resultado_liquido (regra dos contratos anteriores) */
  base: text("base"),
  baseAmount: numeric("base_amount", { precision: 16, scale: 2 }),
  closingId: integer("closing_id").notNull().references(() => closings.id),
  pct: numeric("pct", { precision: 5, scale: 2 }).notNull(),
  netResult: numeric("net_result", { precision: 16, scale: 2 }).notNull(),
  amount: numeric("amount", { precision: 16, scale: 2 }).notNull(),
  status: text("status").notNull().default("a_pagar"), // a_pagar | pago | cancelado
  paidAt: timestamp("paid_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ uq: uniqueIndex("commissions_closing_uq").on(t.closingId, t.indicatorId), puq: uniqueIndex("commissions_closing_partner_uq").on(t.closingId, t.partnerId) }));

/**
 * Regras de comissão por parceiro (ou indicador) e por produto. product "*" vale para todos.
 * base: margem_operacional (padrão dos contratos novos: margem operacional antes das comissões)
 *       resultado_liquido (contratos anteriores: bruto − impostos − despesas do fechamento)
 */
export const commissionRules = pgTable("commission_rules", {
  id: serial("id").primaryKey(),
  partyType: text("party_type").notNull(),
  indicatorId: integer("indicator_id").references(() => indicators.id),
  partnerId: integer("partner_id").references(() => partners.id),
  product: text("product").notNull().default("*"),
  pct: numeric("pct", { precision: 6, scale: 3 }).notNull(),
  base: text("base").notNull().default("margem_operacional"),
  contractRef: text("contract_ref"),
  active: boolean("active").notNull().default(true),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedBy: text("updated_by"),
  updatedAt: timestamp("updated_at"),
}, (t) => ({ partyIdx: index("commission_rules_party_idx").on(t.partyType, t.indicatorId, t.partnerId) }));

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
  /** data e hora do boletim do Banco Central */
  refAt: text("ref_at"),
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
  /** quem trouxe o cliente: base das comissões das operações do hub */
  indicatorId: integer("indicator_id").references(() => indicators.id),
  referralPartnerId: integer("referral_partner_id").references(() => partners.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ emailIdx: index("hub_clients_email_idx").on(t.email), advisorIdx: index("hub_clients_advisor_idx").on(t.advisorId) }));

export const partners = pgTable("partners", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  kind: text("kind").notNull(), // corretora_cambio | banco | seguradora | credito | parceiro_b2b | outro
  products: jsonb("products").$type<string[]>().notNull(),
  active: boolean("active").notNull().default(true),
  /** parametrizado | manual | http */
  connectorMode: text("connector_mode").notNull().default("parametrizado"),
  /** parametrização por produto. Câmbio: PartnerPricing. http: HttpCfg (credenciais cifradas), ver hub/partnerHttp.ts */
  config: jsonb("config").$type<Record<string, any>>().notNull().default({}),
  demo: boolean("demo").notNull().default(false),
  /** papéis no cadastro único: instituicao (origem de cotação) e/ou parceiro_b2b (recebe comissão) */
  roles: jsonb("roles").$type<string[]>().notNull().default(["instituicao"]),
  document: text("document"),
  email: text("email"),
  phone: text("phone"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** Uma linha por chamada à API de uma instituição. Só protocolo, tempo e resultado: sem segredo, corpo ou dado do cliente. */
export const partnerApiCalls = pgTable("partner_api_calls", {
  id: serial("id").primaryKey(),
  partnerId: integer("partner_id").notNull().references(() => partners.id, { onDelete: "cascade" }),
  /** cotacao | teste */
  kind: text("kind").notNull().default("cotacao"),
  environment: text("environment").notNull(),
  protocol: text("protocol").notNull(),
  /** ok | rede | timeout | http | assinatura | formato | vencida | margem | circuito | config */
  outcome: text("outcome").notNull(),
  httpStatus: integer("http_status"),
  durationMs: integer("duration_ms").notNull().default(0),
  attempts: integer("attempts").notNull().default(1),
  error: text("error"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ partnerIdx: index("partner_api_calls_partner_idx").on(t.partnerId, t.createdAt) }));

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
  /** versão exata da proposta que o cliente confirmou */
  confirmedVersionId: integer("confirmed_version_id"),
  /** referência da contratação na instituição (número do contrato ou da boleta). Sem número imediato, identificador interno provisório. */
  bankReference: text("bank_reference"),
  bankReferenceTemp: boolean("bank_reference_temp").notNull().default(false),
  /** quando a instituição confirmou a execução (fechamento) */
  executedAt: timestamp("executed_at"),
  /** quando a liquidação foi confirmada */
  settledAt: timestamp("settled_at"),
  /** enquadramento usado no fechamento (código BCB, anexo, versão do catálogo) */
  nature: jsonb("nature").$type<Record<string, any>>(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => ({ inqIdx: uniqueIndex("operations_offer_idx").on(t.offerId), oneOpIdx: uniqueIndex("operations_inquiry_uq").on(t.inquiryId) }));

/**
 * Versões de proposta. Cada envio (ou reenvio) é uma linha nova; nada é sobrescrito.
 * Campos internos (custo, tarifas da instituição, referência, responsável) nunca vão ao cliente.
 */
export const proposalVersions = pgTable("proposal_versions", {
  id: serial("id").primaryKey(),
  inquiryId: integer("inquiry_id").notNull().references(() => inquiries.id, { onDelete: "cascade" }),
  offerId: integer("offer_id").notNull().references(() => offers.id),
  version: integer("version").notNull(),
  /** instituição de origem da cotação (fonte única: partners) */
  partnerId: integer("partner_id").references(() => partners.id),
  sourceReference: text("source_reference"),
  costRate: numeric("cost_rate", { precision: 14, scale: 6 }),
  clientRate: numeric("client_rate", { precision: 14, scale: 6 }).notNull(),
  iofPct: numeric("iof_pct", { precision: 6, scale: 3 }).notNull(),
  irPct: integer("ir_pct").notNull().default(0),
  institutionFeesBrl: numeric("institution_fees_brl", { precision: 14, scale: 2 }).notNull().default("0"),
  passedFeesBrl: numeric("passed_fees_brl", { precision: 14, scale: 2 }).notNull().default("0"),
  settlementDays: integer("settlement_days").notNull(),
  validUntil: timestamp("valid_until").notNull(),
  /** cotação vista pelo cliente, calculada pelo motor */
  quote: jsonb("quote").$type<Record<string, any>>().notNull(),
  /** resultado previsto da Propósito (interno) */
  economics: jsonb("economics").$type<Record<string, any>>(),
  clientNote: text("client_note"),
  internalNote: text("internal_note"),
  /** enquadramento cambial desta versão (shared/fxnature.ts): sem ele não há proposta firme */
  nature: jsonb("nature").$type<Record<string, any>>(),
  createdById: integer("created_by_id").references(() => users.id),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  supersededAt: timestamp("superseded_at"),
  /** quando o sistema registrou o vencimento (histórico e Pipeline) */
  expiryLoggedAt: timestamp("expiry_logged_at"),
}, (t) => ({ verUq: uniqueIndex("proposal_versions_inquiry_version_uq").on(t.inquiryId, t.version), inqIdx: index("proposal_versions_inquiry_idx").on(t.inquiryId) }));

/**
 * Aprovação do cliente em cada instituição (Gate 1 do manual de câmbio, item 3.5). Uma linha por cliente e instituição;
 * aprovação em um banco não vale para outro. Preenchida pelo Master.
 */
export const fxBankApprovals = pgTable("fx_bank_approvals", {
  id: serial("id").primaryKey(),
  clientId: integer("client_id").notNull().references(() => hubClients.id),
  partnerId: integer("partner_id").notNull().references(() => partners.id),
  /** aguardando_documentos | em_analise_banco | pendencia_cadastral | aprovado | recusado (shared/fxbank.ts) */
  status: text("status").notNull().default("aguardando_documentos"),
  protocol: text("protocol"),
  submittedAt: timestamp("submitted_at"),
  limitAmount: numeric("limit_amount", { precision: 18, scale: 2 }),
  limitCurrency: text("limit_currency"),
  validUntil: date("valid_until", { mode: "string" }),
  /** finalidades aprovadas pelo banco, em texto */
  purposes: text("purposes"),
  representative: text("representative"),
  note: text("note"),
  updatedBy: text("updated_by").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => ({ uq: uniqueIndex("fx_bank_approvals_client_partner_uq").on(t.clientId, t.partnerId) }));

/**
 * Instruções bancárias de remessa ou ingresso (manual de câmbio, item 4). Nunca se editam: troca é instrução nova,
 * que só vale confirmada por canal independente por um Master que não a registrou. A anterior fica como substituída.
 */
export const fxBankInstructions = pgTable("fx_bank_instructions", {
  id: serial("id").primaryKey(),
  clientId: integer("client_id").notNull().references(() => hubClients.id),
  partnerId: integer("partner_id").notNull().references(() => partners.id),
  direction: text("direction").notNull(), // saida | entrada
  counterpartyName: text("counterparty_name").notNull(),
  country: text("country").notNull(),
  bankName: text("bank_name"),
  account: text("account"),
  swift: text("swift"),
  routing: text("routing"),
  intermediary: text("intermediary"),
  charges: text("charges"),
  details: text("details"),
  /** a_confirmar | confirmada | substituida | descartada */
  status: text("status").notNull().default("a_confirmar"),
  confirmChannel: text("confirm_channel"),
  confirmedBy: text("confirmed_by"),
  confirmedAt: timestamp("confirmed_at"),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ cpIdx: index("fx_bank_instructions_client_partner_idx").on(t.clientId, t.partnerId, t.direction) }));

/**
 * Controle interno de DI, DUIMP e DU-E (manual de câmbio, item 10). Lançamento manual, sem integração com o Portal Único.
 * Documento aduaneiro: número único por tipo; valor elegível na moeda do documento. Edição sobe a versão e fica no histórico.
 */
export const customsDocuments = pgTable("customs_documents", {
  id: serial("id").primaryKey(),
  clientId: integer("client_id").notNull().references(() => hubClients.id),
  /** DI | DUIMP | DUE */
  type: text("type").notNull(),
  number: text("number").notNull(),
  invoiceRef: text("invoice_ref"),
  currency: text("currency").notNull(),
  eligibleAmount: numeric("eligible_amount", { precision: 18, scale: 2 }).notNull(),
  issuedAt: date("issued_at", { mode: "string" }),
  /** embarque, nacionalização ou averbação, conforme o tipo */
  eventDate: date("event_date", { mode: "string" }),
  /** registrado | retificado | cancelado */
  status: text("status").notNull().default("registrado"),
  version: integer("version").notNull().default(1),
  /** origem do número (ex.: extrato do Portal Único enviado pelo despachante) */
  origin: text("origin"),
  responsible: text("responsible"),
  note: text("note"),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => ({ numUq: uniqueIndex("customs_documents_type_number_uq").on(t.type, t.number), clientIdx: index("customs_documents_client_idx").on(t.clientId) }));

/** Pendência documental de uma operação de câmbio: o que falta, de quem, até quando. */
export const customsPendencies = pgTable("customs_pendencies", {
  id: serial("id").primaryKey(),
  inquiryId: integer("inquiry_id").notNull().references(() => inquiries.id),
  /** DI_DUIMP | DUE | INVOICE | OUTRO */
  expected: text("expected").notNull(),
  bankRequired: boolean("bank_required").notNull().default(true),
  dueDate: date("due_date", { mode: "string" }),
  owner: text("owner"),
  contact: text("contact"),
  /** baixa | media | alta */
  criticality: text("criticality").notNull().default("media"),
  /** estados do manual (shared/customs.ts) */
  status: text("status").notNull(),
  reason: text("reason"),
  evidence: text("evidence"),
  lastFollowupAt: timestamp("last_followup_at"),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => ({ inqIdx: index("customs_pendencies_inquiry_idx").on(t.inquiryId), stIdx: index("customs_pendencies_status_idx").on(t.status) }));

/** Vínculo N:N operação × documento × parcela, com valor na moeda do documento. Nunca se apaga: estorno guarda o motivo. */
export const customsAllocations = pgTable("customs_allocations", {
  id: serial("id").primaryKey(),
  inquiryId: integer("inquiry_id").notNull().references(() => inquiries.id),
  documentId: integer("document_id").notNull().references(() => customsDocuments.id),
  installment: integer("installment").notNull().default(1),
  currency: text("currency").notNull(),
  amount: numeric("amount", { precision: 18, scale: 2 }).notNull(),
  /** critério de conversão aprovado, quando as moedas diferem */
  fxNote: text("fx_note"),
  /** ativa | estornada */
  status: text("status").notNull().default("ativa"),
  bankProtocol: text("bank_protocol"),
  deliveredAt: timestamp("delivered_at"),
  bankReturn: text("bank_return"),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  reversedAt: timestamp("reversed_at"),
  reversedBy: text("reversed_by"),
  reverseReason: text("reverse_reason"),
}, (t) => ({ docIdx: index("customs_allocations_document_idx").on(t.documentId), inqIdx: index("customs_allocations_inquiry_idx").on(t.inquiryId) }));

/** Histórico do controle aduaneiro: cada mudança com antes e depois, quem e quando. Nada é sobrescrito sem rastro. */
export const customsEvents = pgTable("customs_events", {
  id: serial("id").primaryKey(),
  documentId: integer("document_id"),
  pendencyId: integer("pendency_id"),
  allocationId: integer("allocation_id"),
  inquiryId: integer("inquiry_id"),
  action: text("action").notNull(),
  detail: jsonb("detail").$type<Record<string, unknown>>().notNull().default({}),
  actor: text("actor").notNull(),
  at: timestamp("at").notNull().defaultNow(),
}, (t) => ({ docIdx: index("customs_events_document_idx").on(t.documentId), inqIdx: index("customs_events_inquiry_idx").on(t.inquiryId) }));

/** Alíquotas de IOF e IR por finalidade e sentido, editadas pela equipe. O código não traz alíquota nenhuma. */
export const fxTaxRates = pgTable("fx_tax_rates", {
  id: serial("id").primaryKey(),
  purpose: text("purpose").notNull(),
  direction: text("direction").notNull(), // saida | entrada
  iofPct: numeric("iof_pct", { precision: 6, scale: 3 }).notNull(),
  irPct: integer("ir_pct").notNull().default(0),
  note: text("note"),
  active: boolean("active").notNull().default(true),
  updatedBy: text("updated_by").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => ({ uq: uniqueIndex("fx_tax_rates_purpose_dir_uq").on(t.purpose, t.direction) }));

/**
 * Alíquota de IOF e IR própria de uma instituição (cada banco repassa um percentual). Vem antes da tabela geral por finalidade.
 * Nenhum percentual vem do código: o Master preenche em Alíquotas e comissões.
 */
export const fxBankTaxRates = pgTable("fx_bank_tax_rates", {
  id: serial("id").primaryKey(),
  partnerId: integer("partner_id").notNull().references(() => partners.id),
  purpose: text("purpose").notNull(),
  direction: text("direction").notNull(), // saida | entrada
  iofPct: numeric("iof_pct", { precision: 6, scale: 3 }).notNull(),
  irPct: integer("ir_pct").notNull().default(0),
  note: text("note"),
  active: boolean("active").notNull().default(true),
  updatedBy: text("updated_by").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => ({ uq: uniqueIndex("fx_bank_tax_rates_uq").on(t.partnerId, t.purpose, t.direction) }));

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
  /** Última verificação (simulação sem gravar consulta): melhor taxa, situação e texto para o cliente. */
  lastCheckedAt: timestamp("last_checked_at"),
  lastBestRate: numeric("last_best_rate", { precision: 12, scale: 6 }),
  lastStatus: text("last_status"), // atingido | distante | sem_cotacao
  lastNote: text("last_note"),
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

/** Link de confirmação de e-mail do cadastro próprio. Guarda só o hash do token. */
export const emailVerifications = pgTable("email_verifications", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ tokenIdx: uniqueIndex("email_verifications_token_idx").on(t.tokenHash), userIdx: index("email_verifications_user_idx").on(t.userId) }));

/** Configurações do sistema em chave e valor (ex.: "modules", o painel de manutenção). */
/** Histórico da Base de cálculo: cada gravação vira uma versão, com quem, quando e o antes e depois de cada campo. */
export const calcBaseHistory = pgTable("calc_base_history", {
  id: serial("id").primaryKey(),
  version: integer("version").notNull(),
  changedBy: text("changed_by").notNull(),
  changedAt: timestamp("changed_at").notNull().defaultNow(),
  /** [{ field, before, after }] */
  changes: jsonb("changes").$type<{ field: string; before: unknown; after: unknown }[]>().notNull(),
  /** base completa depois da mudança */
  snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
}, (t) => ({ verUq: uniqueIndex("calc_base_history_version_uq").on(t.version) }));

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
  /** vínculo com o cadastro único de instituições e parceiros (instituições e parceiros B2B da Base CRM) */
  partnerId: integer("partner_id").references(() => partners.id),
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

/** Histórico de e-mails enviados pelo sistema. Guarda destinatário, assunto e resultado, nunca o corpo (links de senha ficam fora). */
export const mailLog = pgTable("mail_log", {
  id: serial("id").primaryKey(),
  toEmail: text("to_email").notNull(),
  subject: text("subject").notNull(),
  /** enviado | falhou | simulado (sem chave do Resend) */
  status: text("status").notNull(),
  providerId: text("provider_id"),
  error: text("error"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ createdIdx: index("mail_log_created_idx").on(t.createdAt), statusIdx: index("mail_log_status_idx").on(t.status) }));

/** Caixa de entrada: e-mails recebidos pelo Resend (webhook email.received). Só texto, sem HTML de terceiros. */
export const inboxMessages = pgTable("inbox_messages", {
  id: serial("id").primaryKey(),
  /** Idempotência: o Resend pode reenviar o mesmo evento. */
  resendEmailId: text("resend_email_id").notNull(),
  fromAddress: text("from_address").notNull(),
  toAddress: text("to_address"),
  subject: text("subject"),
  bodyText: text("body_text"),
  attachments: jsonb("attachments").$type<{ id: string; filename: string; size: number; contentType: string }[]>(),
  isRead: boolean("is_read").notNull().default(false),
  isReplied: boolean("is_replied").notNull().default(false),
  isArchived: boolean("is_archived").notNull().default(false),
  isDeleted: boolean("is_deleted").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ resendIdx: uniqueIndex("inbox_messages_resend_uq").on(t.resendEmailId), createdIdx: index("inbox_messages_created_idx").on(t.createdAt) }));

/** Respostas e e-mails novos enviados pela caixa de entrada. */
export const sentMessages = pgTable("sent_messages", {
  id: serial("id").primaryKey(),
  originMessageId: integer("origin_message_id").references(() => inboxMessages.id, { onDelete: "set null" }),
  toAddress: text("to_address").notNull(),
  subject: text("subject"),
  body: text("body").notNull(),
  sentBy: text("sent_by"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ createdIdx: index("sent_messages_created_idx").on(t.createdAt) }));

/**
 * Grupo de WhatsApp de um fechamento de câmbio (cliente e assessor). Um registro por fechamento:
 * o índice único garante que o grupo não seja criado duas vezes. Nunca guarda valor, taxa, margem ou comissão.
 */
export const closingGroups = pgTable("closing_groups", {
  id: serial("id").primaryKey(),
  closingId: integer("closing_id").notNull().references(() => closings.id),
  /** criando (pedido aceito pela API) | manual (criar no celular) | criado | cancelado (fechamento estornado) */
  status: text("status").notNull(),
  /** api | manual */
  provider: text("provider").notNull().default("manual"),
  subject: text("subject").notNull(),
  reference: text("reference").notNull(),
  participants: jsonb("participants").$type<{ role: "cliente" | "assessor"; name: string; phone: string | null; email: string | null; emailedAt?: string | null; simulated?: boolean }[]>().notNull(),
  externalId: text("external_id"),
  inviteLink: text("invite_link"),
  /** motivo da alternativa manual ou erro da API */
  note: text("note"),
  requestedAt: timestamp("requested_at"),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => ({ closingUq: uniqueIndex("closing_groups_closing_uq").on(t.closingId), stIdx: index("closing_groups_status_idx").on(t.status) }));

/** E-mails enviados a parceiros e instituições. source: cadastro (partners) | base (crm_records). */
export const partnerEmails = pgTable("partner_emails", {
  id: serial("id").primaryKey(),
  source: text("source").notNull(),
  refId: integer("ref_id").notNull(),
  toAddress: text("to_address").notNull(),
  purpose: text("purpose").notNull(),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  attachContract: boolean("attach_contract").notNull().default(false),
  /** enviado | falhou | simulado */
  status: text("status").notNull(),
  sentBy: text("sent_by").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ refIdx: index("partner_emails_ref_idx").on(t.source, t.refId), toIdx: index("partner_emails_to_idx").on(t.toAddress, t.createdAt) }));
