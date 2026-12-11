CREATE TABLE "commission_rules" (
	"id" serial PRIMARY KEY NOT NULL,
	"party_type" text NOT NULL,
	"indicator_id" integer,
	"partner_id" integer,
	"product" text DEFAULT '*' NOT NULL,
	"pct" numeric(6, 3) NOT NULL,
	"base" text DEFAULT 'margem_operacional' NOT NULL,
	"contract_ref" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_by" text,
	"updated_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "fx_tax_rates" (
	"id" serial PRIMARY KEY NOT NULL,
	"purpose" text NOT NULL,
	"direction" text NOT NULL,
	"iof_pct" numeric(6, 3) NOT NULL,
	"ir_pct" integer DEFAULT 0 NOT NULL,
	"note" text,
	"active" boolean DEFAULT true NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "proposal_versions" (
	"id" serial PRIMARY KEY NOT NULL,
	"inquiry_id" integer NOT NULL,
	"offer_id" integer NOT NULL,
	"version" integer NOT NULL,
	"partner_id" integer,
	"source_reference" text,
	"cost_rate" numeric(14, 6),
	"client_rate" numeric(14, 6) NOT NULL,
	"iof_pct" numeric(6, 3) NOT NULL,
	"ir_pct" integer DEFAULT 0 NOT NULL,
	"institution_fees_brl" numeric(14, 2) DEFAULT '0' NOT NULL,
	"passed_fees_brl" numeric(14, 2) DEFAULT '0' NOT NULL,
	"settlement_days" integer NOT NULL,
	"valid_until" timestamp NOT NULL,
	"quote" jsonb NOT NULL,
	"economics" jsonb,
	"client_note" text,
	"internal_note" text,
	"created_by_id" integer,
	"created_by" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"superseded_at" timestamp,
	"expiry_logged_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "commissions" ALTER COLUMN "indicator_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "closings" ADD COLUMN "partner_id" integer;--> statement-breakpoint
ALTER TABLE "closings" ADD COLUMN "inquiry_id" integer;--> statement-breakpoint
ALTER TABLE "closings" ADD COLUMN "version_id" integer;--> statement-breakpoint
ALTER TABLE "closings" ADD COLUMN "revenue" numeric(16, 2);--> statement-breakpoint
ALTER TABLE "closings" ADD COLUMN "gross_margin" numeric(16, 2);--> statement-breakpoint
ALTER TABLE "closings" ADD COLUMN "direct_costs" numeric(16, 2);--> statement-breakpoint
ALTER TABLE "closings" ADD COLUMN "operating_margin" numeric(16, 2);--> statement-breakpoint
ALTER TABLE "closings" ADD COLUMN "commissions_total" numeric(16, 2);--> statement-breakpoint
ALTER TABLE "closings" ADD COLUMN "result_after_commissions" numeric(16, 2);--> statement-breakpoint
ALTER TABLE "closings" ADD COLUMN "economics" jsonb;--> statement-breakpoint
ALTER TABLE "closings" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "commissions" ADD COLUMN "party_type" text DEFAULT 'indicador' NOT NULL;--> statement-breakpoint
ALTER TABLE "commissions" ADD COLUMN "partner_id" integer;--> statement-breakpoint
ALTER TABLE "commissions" ADD COLUMN "rule_id" integer;--> statement-breakpoint
ALTER TABLE "commissions" ADD COLUMN "base" text;--> statement-breakpoint
ALTER TABLE "commissions" ADD COLUMN "base_amount" numeric(16, 2);--> statement-breakpoint
ALTER TABLE "crm_records" ADD COLUMN "partner_id" integer;--> statement-breakpoint
ALTER TABLE "hub_clients" ADD COLUMN "indicator_id" integer;--> statement-breakpoint
ALTER TABLE "hub_clients" ADD COLUMN "referral_partner_id" integer;--> statement-breakpoint
ALTER TABLE "operations" ADD COLUMN "confirmed_version_id" integer;--> statement-breakpoint
ALTER TABLE "partners" ADD COLUMN "roles" jsonb DEFAULT '["instituicao"]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "partners" ADD COLUMN "document" text;--> statement-breakpoint
ALTER TABLE "partners" ADD COLUMN "email" text;--> statement-breakpoint
ALTER TABLE "partners" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_indicator_id_indicators_id_fk" FOREIGN KEY ("indicator_id") REFERENCES "public"."indicators"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposal_versions" ADD CONSTRAINT "proposal_versions_inquiry_id_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposal_versions" ADD CONSTRAINT "proposal_versions_offer_id_offers_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."offers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposal_versions" ADD CONSTRAINT "proposal_versions_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposal_versions" ADD CONSTRAINT "proposal_versions_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "commission_rules_party_idx" ON "commission_rules" USING btree ("party_type","indicator_id","partner_id");--> statement-breakpoint
CREATE UNIQUE INDEX "fx_tax_rates_purpose_dir_uq" ON "fx_tax_rates" USING btree ("purpose","direction");--> statement-breakpoint
CREATE UNIQUE INDEX "proposal_versions_inquiry_version_uq" ON "proposal_versions" USING btree ("inquiry_id","version");--> statement-breakpoint
CREATE INDEX "proposal_versions_inquiry_idx" ON "proposal_versions" USING btree ("inquiry_id");--> statement-breakpoint
ALTER TABLE "closings" ADD CONSTRAINT "closings_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "closings" ADD CONSTRAINT "closings_inquiry_id_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "closings" ADD CONSTRAINT "closings_version_id_proposal_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."proposal_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_rule_id_commission_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."commission_rules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crm_records" ADD CONSTRAINT "crm_records_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_clients" ADD CONSTRAINT "hub_clients_indicator_id_indicators_id_fk" FOREIGN KEY ("indicator_id") REFERENCES "public"."indicators"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hub_clients" ADD CONSTRAINT "hub_clients_referral_partner_id_partners_id_fk" FOREIGN KEY ("referral_partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "closings_inquiry_uq" ON "closings" USING btree ("inquiry_id");--> statement-breakpoint
CREATE UNIQUE INDEX "commissions_closing_partner_uq" ON "commissions" USING btree ("closing_id","partner_id");--> statement-breakpoint
DO $$
BEGIN
  -- Uma operação por consulta. Se já houver consulta com duas operações, o índice não é criado,
  -- nada é apagado, e o caso fica registrado na auditoria para a equipe resolver.
  IF EXISTS (SELECT 1 FROM "operations" GROUP BY "inquiry_id" HAVING count(*) > 1) THEN
    INSERT INTO "audit_log" ("actor", "action", "entity", "meta")
    SELECT 'migracao:0013', 'migration.operations_duplicadas', 'inquiry', jsonb_build_object('inquiry_ids', jsonb_agg("inquiry_id"))
    FROM (SELECT "inquiry_id" FROM "operations" GROUP BY "inquiry_id" HAVING count(*) > 1) d;
  ELSE
    CREATE UNIQUE INDEX "operations_inquiry_uq" ON "operations" USING btree ("inquiry_id");
  END IF;
END $$;--> statement-breakpoint
-- Cadastro único: instituições e parceiros B2B da Base CRM passam a existir em partners (inativos, fora da cotação automática).
-- Mesmo nome (sem diferença de maiúsculas e espaços) = mesmo cadastro. Os registros da Base CRM não são alterados, só ganham o vínculo.
INSERT INTO "partners" ("name", "kind", "products", "active", "connector_mode", "config", "demo", "roles")
SELECT DISTINCT ON (lower(trim(r."name"))) trim(r."name"),
  CASE WHEN r."kind" = 'partner' THEN 'parceiro_b2b' ELSE 'outro' END,
  '[]'::jsonb, false, 'manual',
  jsonb_build_object('origin', 'crm', 'crmKind', r."kind", 'crmRef', r."ref"), false,
  CASE WHEN r."kind" = 'partner' THEN '["parceiro"]'::jsonb ELSE '["instituicao"]'::jsonb END
FROM "crm_records" r
WHERE r."kind" IN ('institution', 'partner') AND coalesce(trim(r."name"), '') <> ''
  AND NOT EXISTS (SELECT 1 FROM "partners" p WHERE lower(trim(p."name")) = lower(trim(r."name")))
ORDER BY lower(trim(r."name")), CASE WHEN r."kind" = 'institution' THEN 0 ELSE 1 END, r."id";--> statement-breakpoint
UPDATE "crm_records" r SET "partner_id" = p."id"
FROM "partners" p
WHERE r."kind" IN ('institution', 'partner') AND r."partner_id" IS NULL AND lower(trim(p."name")) = lower(trim(r."name"));--> statement-breakpoint
UPDATE "partners" p SET "roles" = p."roles" || '["parceiro"]'::jsonb
WHERE NOT (p."roles" ? 'parceiro') AND EXISTS (SELECT 1 FROM "crm_records" r WHERE r."kind" = 'partner' AND r."partner_id" = p."id");--> statement-breakpoint
UPDATE "partners" p SET "roles" = p."roles" || '["instituicao"]'::jsonb
WHERE NOT (p."roles" ? 'instituicao') AND EXISTS (SELECT 1 FROM "crm_records" r WHERE r."kind" = 'institution' AND r."partner_id" = p."id");--> statement-breakpoint
UPDATE "closings" c SET "partner_id" = p."id"
FROM "partners" p
WHERE c."partner_id" IS NULL AND c."bank" IS NOT NULL AND lower(trim(p."name")) = lower(trim(c."bank"));--> statement-breakpoint
-- A mesa interna da Propósito não é instituição de origem nem parceiro.
UPDATE "partners" SET "roles" = '[]'::jsonb WHERE "config"->>'house' = 'true';--> statement-breakpoint
-- Contratos existentes de indicadores mantêm a regra antiga: percentual sobre o resultado líquido (bruto − impostos − despesas).
INSERT INTO "commission_rules" ("party_type", "indicator_id", "product", "pct", "base", "contract_ref", "created_by")
SELECT 'indicador', i."id", '*', i."commission_pct", 'resultado_liquido', 'Contrato anterior à migração 0013', 'migracao:0013'
FROM "indicators" i;--> statement-breakpoint
UPDATE "commissions" SET "base" = 'resultado_liquido', "base_amount" = "net_result" WHERE "base" IS NULL;--> statement-breakpoint
-- Propostas formais em aberto ganham a versão 1, para que a confirmação aponte para uma versão.
INSERT INTO "proposal_versions" ("inquiry_id", "offer_id", "version", "partner_id", "source_reference", "client_rate", "iof_pct", "ir_pct", "institution_fees_brl", "passed_fees_brl", "settlement_days", "valid_until", "quote", "created_by", "created_at")
SELECT DISTINCT ON (o."inquiry_id") o."inquiry_id", f."id", 1, f."partner_id", f."partner_reference",
  (f."metrics"->'quote'->>'rate')::numeric,
  coalesce((f."metrics"->>'iofPct')::numeric, CASE WHEN (f."metrics"->'quote'->>'gross')::numeric > 0 THEN round((f."metrics"->'quote'->>'iof')::numeric / (f."metrics"->'quote'->>'gross')::numeric * 100, 3) ELSE 0 END),
  0, 0, coalesce((f."metrics"->'quote'->>'fees')::numeric, 0),
  coalesce((f."metrics"->'quote'->>'settlementDays')::int, 0), f."expires_at", f."metrics"->'quote', 'migracao:0013', f."updated_at"
FROM "operations" o JOIN "offers" f ON f."id" = o."offer_id"
WHERE o."status" = 'aguardando_confirmacao' AND f."kind" = 'proposta' AND f."expires_at" IS NOT NULL AND f."metrics" ? 'quote'
  AND NOT EXISTS (SELECT 1 FROM "proposal_versions" v WHERE v."inquiry_id" = o."inquiry_id")
ORDER BY o."inquiry_id", o."id";--> statement-breakpoint
INSERT INTO "audit_log" ("actor", "action", "entity", "meta")
SELECT 'migracao:0013', 'migration.cambio_margem', 'schema', jsonb_build_object(
  'parceiros_criados_da_base_crm', (SELECT count(*) FROM "partners" WHERE "config"->>'origin' = 'crm'),
  'registros_crm_vinculados', (SELECT count(*) FROM "crm_records" WHERE "partner_id" IS NOT NULL),
  'fechamentos_vinculados', (SELECT count(*) FROM "closings" WHERE "partner_id" IS NOT NULL),
  'regras_de_comissao_legadas', (SELECT count(*) FROM "commission_rules" WHERE "created_by" = 'migracao:0013'),
  'versoes_criadas', (SELECT count(*) FROM "proposal_versions" WHERE "created_by" = 'migracao:0013'));