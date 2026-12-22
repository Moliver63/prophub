ALTER TABLE "operations" ADD COLUMN "bank_reference" text;--> statement-breakpoint
ALTER TABLE "operations" ADD COLUMN "bank_reference_temp" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "operations" ADD COLUMN "executed_at" timestamp;--> statement-breakpoint
ALTER TABLE "operations" ADD COLUMN "settled_at" timestamp;--> statement-breakpoint
ALTER TABLE "operations" ADD COLUMN "nature" jsonb;--> statement-breakpoint
ALTER TABLE "proposal_versions" ADD COLUMN "nature" jsonb;