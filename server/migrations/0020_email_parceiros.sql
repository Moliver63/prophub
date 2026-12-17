CREATE TABLE "partner_emails" (
	"id" serial PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"ref_id" integer NOT NULL,
	"to_address" text NOT NULL,
	"purpose" text NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"attach_contract" boolean DEFAULT false NOT NULL,
	"status" text NOT NULL,
	"sent_by" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "partner_emails_ref_idx" ON "partner_emails" USING btree ("source","ref_id");--> statement-breakpoint
CREATE INDEX "partner_emails_to_idx" ON "partner_emails" USING btree ("to_address","created_at");