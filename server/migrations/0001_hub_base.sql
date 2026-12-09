CREATE TABLE IF NOT EXISTS "alert_rules" (
	"id" serial PRIMARY KEY NOT NULL,
	"client_id" integer NOT NULL,
	"created_by" integer,
	"product" text DEFAULT 'cambio' NOT NULL,
	"kind" text NOT NULL,
	"params" jsonb NOT NULL,
	"channels" jsonb NOT NULL,
	"notify_client" boolean DEFAULT true NOT NULL,
	"notify_advisor" boolean DEFAULT true NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"cooldown_minutes" integer DEFAULT 720 NOT NULL,
	"last_triggered_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "case_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"inquiry_id" integer,
	"operation_id" integer,
	"step_key" text,
	"label" text NOT NULL,
	"owner" text NOT NULL,
	"mode" text DEFAULT 'auto' NOT NULL,
	"status" text DEFAULT 'feito' NOT NULL,
	"actor" text,
	"at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "consents" (
	"id" serial PRIMARY KEY NOT NULL,
	"client_id" integer NOT NULL,
	"inquiry_id" integer,
	"scope" text NOT NULL,
	"partner_ids" jsonb NOT NULL,
	"fields" jsonb NOT NULL,
	"granted_by" text NOT NULL,
	"granted_at" timestamp DEFAULT now() NOT NULL,
	"revoked_at" timestamp
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "data_flows" (
	"id" serial PRIMARY KEY NOT NULL,
	"client_id" integer,
	"inquiry_id" integer,
	"direction" text NOT NULL,
	"counterparty" text NOT NULL,
	"dataset" text NOT NULL,
	"fields" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"mode" text NOT NULL,
	"at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "hub_clients" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer,
	"advisor_id" integer,
	"type" text DEFAULT 'PF' NOT NULL,
	"name" text NOT NULL,
	"document" text,
	"email" text NOT NULL,
	"phone" text,
	"preferences" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "inquiries" (
	"id" serial PRIMARY KEY NOT NULL,
	"protocol" text NOT NULL,
	"product" text NOT NULL,
	"client_id" integer NOT NULL,
	"created_by" integer,
	"params" jsonb NOT NULL,
	"prefs_snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"shared_with_client" boolean DEFAULT true NOT NULL,
	"reference_rate" jsonb,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "notifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"link" text,
	"channel_status" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"read_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "offers" (
	"id" serial PRIMARY KEY NOT NULL,
	"inquiry_id" integer NOT NULL,
	"partner_id" integer NOT NULL,
	"kind" text DEFAULT 'simulacao' NOT NULL,
	"status" text DEFAULT 'valida' NOT NULL,
	"metrics" jsonb,
	"expires_at" timestamp,
	"source" text NOT NULL,
	"partner_reference" text,
	"pendencies" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "operations" (
	"id" serial PRIMARY KEY NOT NULL,
	"inquiry_id" integer NOT NULL,
	"offer_id" integer NOT NULL,
	"client_id" integer NOT NULL,
	"product" text NOT NULL,
	"status" text DEFAULT 'proposta_solicitada' NOT NULL,
	"confirmed_at" timestamp,
	"confirmed_by" text,
	"confirmation_ip" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "outbox" (
	"id" serial PRIMARY KEY NOT NULL,
	"event" text NOT NULL,
	"payload" jsonb NOT NULL,
	"webhook_id" integer,
	"status" text DEFAULT 'pendente' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp DEFAULT now() NOT NULL,
	"last_error" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"delivered_at" timestamp
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "partners" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"products" jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"connector_mode" text DEFAULT 'parametrizado' NOT NULL,
	"config" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "shares" (
	"id" serial PRIMARY KEY NOT NULL,
	"inquiry_id" integer NOT NULL,
	"offer_id" integer,
	"channel" text NOT NULL,
	"recipient" text,
	"status" text NOT NULL,
	"kind" text NOT NULL,
	"shared_by" text NOT NULL,
	"at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "alert_rules" ADD CONSTRAINT "alert_rules_client_id_hub_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."hub_clients"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "alert_rules" ADD CONSTRAINT "alert_rules_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "case_events" ADD CONSTRAINT "case_events_inquiry_id_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "case_events" ADD CONSTRAINT "case_events_operation_id_operations_id_fk" FOREIGN KEY ("operation_id") REFERENCES "public"."operations"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "consents" ADD CONSTRAINT "consents_client_id_hub_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."hub_clients"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "consents" ADD CONSTRAINT "consents_inquiry_id_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "data_flows" ADD CONSTRAINT "data_flows_client_id_hub_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."hub_clients"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "data_flows" ADD CONSTRAINT "data_flows_inquiry_id_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_clients" ADD CONSTRAINT "hub_clients_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "hub_clients" ADD CONSTRAINT "hub_clients_advisor_id_users_id_fk" FOREIGN KEY ("advisor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_client_id_hub_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."hub_clients"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "offers" ADD CONSTRAINT "offers_inquiry_id_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "offers" ADD CONSTRAINT "offers_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "operations" ADD CONSTRAINT "operations_inquiry_id_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "operations" ADD CONSTRAINT "operations_offer_id_offers_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."offers"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "operations" ADD CONSTRAINT "operations_client_id_hub_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."hub_clients"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "shares" ADD CONSTRAINT "shares_inquiry_id_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "case_events_inquiry_idx" ON "case_events" USING btree ("inquiry_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "data_flows_inquiry_idx" ON "data_flows" USING btree ("inquiry_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "hub_clients_email_idx" ON "hub_clients" USING btree ("email");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "hub_clients_advisor_idx" ON "hub_clients" USING btree ("advisor_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "inquiries_protocol_idx" ON "inquiries" USING btree ("protocol");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "inquiries_client_idx" ON "inquiries" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notifications_user_idx" ON "notifications" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "offers_inquiry_idx" ON "offers" USING btree ("inquiry_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "operations_offer_idx" ON "operations" USING btree ("offer_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "outbox_status_idx" ON "outbox" USING btree ("status","next_attempt_at");