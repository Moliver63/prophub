CREATE TABLE "fx_bank_approvals" (
	"id" serial PRIMARY KEY NOT NULL,
	"client_id" integer NOT NULL,
	"partner_id" integer NOT NULL,
	"status" text DEFAULT 'aguardando_documentos' NOT NULL,
	"protocol" text,
	"submitted_at" timestamp,
	"limit_amount" numeric(18, 2),
	"limit_currency" text,
	"valid_until" date,
	"purposes" text,
	"representative" text,
	"note" text,
	"updated_by" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fx_bank_instructions" (
	"id" serial PRIMARY KEY NOT NULL,
	"client_id" integer NOT NULL,
	"partner_id" integer NOT NULL,
	"direction" text NOT NULL,
	"counterparty_name" text NOT NULL,
	"country" text NOT NULL,
	"bank_name" text,
	"account" text,
	"swift" text,
	"routing" text,
	"intermediary" text,
	"charges" text,
	"details" text,
	"status" text DEFAULT 'a_confirmar' NOT NULL,
	"confirm_channel" text,
	"confirmed_by" text,
	"confirmed_at" timestamp,
	"created_by" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "fx_bank_approvals" ADD CONSTRAINT "fx_bank_approvals_client_id_hub_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."hub_clients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fx_bank_approvals" ADD CONSTRAINT "fx_bank_approvals_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fx_bank_instructions" ADD CONSTRAINT "fx_bank_instructions_client_id_hub_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."hub_clients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fx_bank_instructions" ADD CONSTRAINT "fx_bank_instructions_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "fx_bank_approvals_client_partner_uq" ON "fx_bank_approvals" USING btree ("client_id","partner_id");--> statement-breakpoint
CREATE INDEX "fx_bank_instructions_client_partner_idx" ON "fx_bank_instructions" USING btree ("client_id","partner_id","direction");