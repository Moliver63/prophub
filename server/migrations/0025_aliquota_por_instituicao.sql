CREATE TABLE "fx_bank_tax_rates" (
	"id" serial PRIMARY KEY NOT NULL,
	"partner_id" integer NOT NULL,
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
ALTER TABLE "fx_bank_tax_rates" ADD CONSTRAINT "fx_bank_tax_rates_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "fx_bank_tax_rates_uq" ON "fx_bank_tax_rates" USING btree ("partner_id","purpose","direction");