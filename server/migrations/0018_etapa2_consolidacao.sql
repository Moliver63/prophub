CREATE TABLE "crm_sync_queue" (
	"id" serial PRIMARY KEY NOT NULL,
	"task" text NOT NULL,
	"entity_id" integer NOT NULL,
	"status" text DEFAULT 'pendente' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"next_at" timestamp DEFAULT now() NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "link_suggestions" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"source_id" integer NOT NULL,
	"target_id" integer NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'pendente' NOT NULL,
	"decided_by" text,
	"decided_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hub_clients" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "closings" ADD COLUMN "client_id" integer;--> statement-breakpoint
ALTER TABLE "crm_records" ADD COLUMN "client_id" integer;--> statement-breakpoint
ALTER TABLE "demands" ADD COLUMN "client_id" integer;--> statement-breakpoint
ALTER TABLE "hub_clients" ADD COLUMN "document_key" text;--> statement-breakpoint
ALTER TABLE "hub_clients" ADD COLUMN "status" text DEFAULT 'provisorio' NOT NULL;--> statement-breakpoint
ALTER TABLE "hub_clients" ADD COLUMN "origin" text DEFAULT 'hub' NOT NULL;--> statement-breakpoint
ALTER TABLE "hub_clients" ADD COLUMN "merged_into" integer;--> statement-breakpoint
ALTER TABLE "hub_clients" ADD COLUMN "batch" text;--> statement-breakpoint
ALTER TABLE "partners" ADD COLUMN "document_key" text;--> statement-breakpoint
ALTER TABLE "partners" ADD COLUMN "origin" text DEFAULT 'hub' NOT NULL;--> statement-breakpoint
ALTER TABLE "partners" ADD COLUMN "merged_into" integer;--> statement-breakpoint
ALTER TABLE "partners" ADD COLUMN "batch" text;--> statement-breakpoint
CREATE UNIQUE INDEX "crm_sync_queue_task_entity_uq" ON "crm_sync_queue" USING btree ("task","entity_id");--> statement-breakpoint
CREATE INDEX "crm_sync_queue_due_idx" ON "crm_sync_queue" USING btree ("status","next_at");--> statement-breakpoint
CREATE UNIQUE INDEX "link_suggestions_uq" ON "link_suggestions" USING btree ("kind","source_id","target_id");--> statement-breakpoint
ALTER TABLE "closings" ADD CONSTRAINT "closings_client_id_hub_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."hub_clients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "crm_records" ADD CONSTRAINT "crm_records_client_id_hub_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."hub_clients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "demands" ADD CONSTRAINT "demands_client_id_hub_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."hub_clients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "crm_records_client_idx" ON "crm_records" USING btree ("client_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hub_clients_document_key_uq" ON "hub_clients" USING btree ("document_key");--> statement-breakpoint
CREATE UNIQUE INDEX "partners_document_key_uq" ON "partners" USING btree ("document_key");