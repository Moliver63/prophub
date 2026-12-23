CREATE TABLE "customs_allocations" (
	"id" serial PRIMARY KEY NOT NULL,
	"inquiry_id" integer NOT NULL,
	"document_id" integer NOT NULL,
	"installment" integer DEFAULT 1 NOT NULL,
	"currency" text NOT NULL,
	"amount" numeric(18, 2) NOT NULL,
	"fx_note" text,
	"status" text DEFAULT 'ativa' NOT NULL,
	"bank_protocol" text,
	"delivered_at" timestamp,
	"bank_return" text,
	"created_by" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"reversed_at" timestamp,
	"reversed_by" text,
	"reverse_reason" text
);
--> statement-breakpoint
CREATE TABLE "customs_documents" (
	"id" serial PRIMARY KEY NOT NULL,
	"client_id" integer NOT NULL,
	"type" text NOT NULL,
	"number" text NOT NULL,
	"invoice_ref" text,
	"currency" text NOT NULL,
	"eligible_amount" numeric(18, 2) NOT NULL,
	"issued_at" date,
	"event_date" date,
	"status" text DEFAULT 'registrado' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"origin" text,
	"responsible" text,
	"note" text,
	"created_by" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customs_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"document_id" integer,
	"pendency_id" integer,
	"allocation_id" integer,
	"inquiry_id" integer,
	"action" text NOT NULL,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"actor" text NOT NULL,
	"at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customs_pendencies" (
	"id" serial PRIMARY KEY NOT NULL,
	"inquiry_id" integer NOT NULL,
	"expected" text NOT NULL,
	"bank_required" boolean DEFAULT true NOT NULL,
	"due_date" date,
	"owner" text,
	"contact" text,
	"criticality" text DEFAULT 'media' NOT NULL,
	"status" text NOT NULL,
	"reason" text,
	"evidence" text,
	"last_followup_at" timestamp,
	"created_by" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "customs_allocations" ADD CONSTRAINT "customs_allocations_inquiry_id_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customs_allocations" ADD CONSTRAINT "customs_allocations_document_id_customs_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."customs_documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customs_documents" ADD CONSTRAINT "customs_documents_client_id_hub_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."hub_clients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customs_pendencies" ADD CONSTRAINT "customs_pendencies_inquiry_id_inquiries_id_fk" FOREIGN KEY ("inquiry_id") REFERENCES "public"."inquiries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "customs_allocations_document_idx" ON "customs_allocations" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "customs_allocations_inquiry_idx" ON "customs_allocations" USING btree ("inquiry_id");--> statement-breakpoint
CREATE UNIQUE INDEX "customs_documents_type_number_uq" ON "customs_documents" USING btree ("type","number");--> statement-breakpoint
CREATE INDEX "customs_documents_client_idx" ON "customs_documents" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "customs_events_document_idx" ON "customs_events" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "customs_events_inquiry_idx" ON "customs_events" USING btree ("inquiry_id");--> statement-breakpoint
CREATE INDEX "customs_pendencies_inquiry_idx" ON "customs_pendencies" USING btree ("inquiry_id");--> statement-breakpoint
CREATE INDEX "customs_pendencies_status_idx" ON "customs_pendencies" USING btree ("status");