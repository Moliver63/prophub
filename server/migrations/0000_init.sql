CREATE TABLE IF NOT EXISTS "api_keys" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"prefix" text NOT NULL,
	"hash" text NOT NULL,
	"scopes" jsonb NOT NULL,
	"last_used_at" timestamp,
	"revoked_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "audit_log" (
	"id" serial PRIMARY KEY NOT NULL,
	"actor" text NOT NULL,
	"action" text NOT NULL,
	"entity" text,
	"entity_id" text,
	"meta" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "closings" (
	"id" serial PRIMARY KEY NOT NULL,
	"demand_id" integer,
	"indicator_id" integer,
	"product" text NOT NULL,
	"bank" text,
	"closed_at" timestamp DEFAULT now() NOT NULL,
	"originator" text,
	"client_name" text NOT NULL,
	"currency" text,
	"quantity" numeric(18, 2),
	"closing_rate" numeric(12, 6),
	"cover_rate" numeric(12, 6),
	"total_brl" numeric(18, 2),
	"gross" numeric(16, 2) DEFAULT '0' NOT NULL,
	"taxes" numeric(16, 2) DEFAULT '0' NOT NULL,
	"expenses" numeric(16, 2) DEFAULT '0' NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "commissions" (
	"id" serial PRIMARY KEY NOT NULL,
	"indicator_id" integer NOT NULL,
	"closing_id" integer NOT NULL,
	"pct" numeric(5, 2) NOT NULL,
	"net_result" numeric(16, 2) NOT NULL,
	"amount" numeric(16, 2) NOT NULL,
	"status" text DEFAULT 'a_pagar' NOT NULL,
	"paid_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "contract_acceptances" (
	"id" serial PRIMARY KEY NOT NULL,
	"indicator_id" integer NOT NULL,
	"version" text NOT NULL,
	"text_hash" text NOT NULL,
	"signer_name" text NOT NULL,
	"signer_document" text NOT NULL,
	"ip" text,
	"user_agent" text,
	"accepted_at" timestamp DEFAULT now() NOT NULL,
	"countersigned_by" text,
	"countersigned_at" timestamp
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "demand_docs" (
	"id" serial PRIMARY KEY NOT NULL,
	"demand_id" integer NOT NULL,
	"item_id" text NOT NULL,
	"status" text DEFAULT 'pendente' NOT NULL,
	"file_name" text,
	"file_url" text,
	"note" text,
	"checked_by" text,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "demands" (
	"id" serial PRIMARY KEY NOT NULL,
	"protocol" text NOT NULL,
	"user_id" integer,
	"indicator_id" integer,
	"profile" text NOT NULL,
	"services" jsonb NOT NULL,
	"payload" jsonb NOT NULL,
	"stage" text DEFAULT 'novo' NOT NULL,
	"contact_name" text NOT NULL,
	"contact_role" text,
	"contact_email" text NOT NULL,
	"contact_phone" text,
	"company_or_person" text,
	"amount" numeric(16, 2),
	"assignee" text,
	"ai_summary" text,
	"internal_notes" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "indicators" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"legal_name" text NOT NULL,
	"document" text NOT NULL,
	"address" text,
	"pix_key" text,
	"commission_pct" numeric(5, 2) DEFAULT '0' NOT NULL,
	"code" text NOT NULL,
	"status" text DEFAULT 'pendente' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "quotes_cache" (
	"id" serial PRIMARY KEY NOT NULL,
	"symbol" text NOT NULL,
	"buy" numeric(12, 6),
	"sell" numeric(12, 6),
	"ref_date" text,
	"source" text NOT NULL,
	"fetched_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" text DEFAULT 'cliente' NOT NULL,
	"phone" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "webhooks" (
	"id" serial PRIMARY KEY NOT NULL,
	"url" text NOT NULL,
	"secret" text NOT NULL,
	"events" jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"last_status" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "closings" ADD CONSTRAINT "closings_demand_id_demands_id_fk" FOREIGN KEY ("demand_id") REFERENCES "public"."demands"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "commissions" ADD CONSTRAINT "commissions_indicator_id_indicators_id_fk" FOREIGN KEY ("indicator_id") REFERENCES "public"."indicators"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "commissions" ADD CONSTRAINT "commissions_closing_id_closings_id_fk" FOREIGN KEY ("closing_id") REFERENCES "public"."closings"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "contract_acceptances" ADD CONSTRAINT "contract_acceptances_indicator_id_indicators_id_fk" FOREIGN KEY ("indicator_id") REFERENCES "public"."indicators"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "demand_docs" ADD CONSTRAINT "demand_docs_demand_id_demands_id_fk" FOREIGN KEY ("demand_id") REFERENCES "public"."demands"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "demands" ADD CONSTRAINT "demands_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "indicators" ADD CONSTRAINT "indicators_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "commissions_closing_uq" ON "commissions" USING btree ("closing_id","indicator_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "demand_docs_uq" ON "demand_docs" USING btree ("demand_id","item_id","file_name");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "demands_protocol_idx" ON "demands" USING btree ("protocol");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "demands_stage_idx" ON "demands" USING btree ("stage");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "indicators_code_idx" ON "indicators" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "quotes_symbol_idx" ON "quotes_cache" USING btree ("symbol");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "users_email_idx" ON "users" USING btree ("email");