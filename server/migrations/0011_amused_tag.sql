ALTER TABLE "crm_records" ADD COLUMN "source" text DEFAULT 'planilha' NOT NULL;--> statement-breakpoint
ALTER TABLE "crm_records" ADD COLUMN "manual_keys" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "crm_records" ADD COLUMN "updated_by" text;--> statement-breakpoint
ALTER TABLE "crm_records" ADD COLUMN "updated_at" timestamp DEFAULT now() NOT NULL;