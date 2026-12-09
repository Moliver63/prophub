CREATE TABLE IF NOT EXISTS "crm_datasets" (
	"key" text PRIMARY KEY NOT NULL,
	"payload" jsonb NOT NULL,
	"source" text,
	"imported_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "crm_imports" (
	"id" serial PRIMARY KEY NOT NULL,
	"actor" text NOT NULL,
	"source" text,
	"counts" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "crm_records" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"ref" text NOT NULL,
	"line" integer,
	"name" text,
	"data" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "crm_records_kind_ref_idx" ON "crm_records" USING btree ("kind","ref");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "crm_records_kind_name_idx" ON "crm_records" USING btree ("kind","name");