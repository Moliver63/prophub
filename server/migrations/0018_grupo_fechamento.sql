CREATE TABLE "closing_groups" (
	"id" serial PRIMARY KEY NOT NULL,
	"closing_id" integer NOT NULL,
	"status" text NOT NULL,
	"provider" text DEFAULT 'manual' NOT NULL,
	"subject" text NOT NULL,
	"reference" text NOT NULL,
	"participants" jsonb NOT NULL,
	"external_id" text,
	"invite_link" text,
	"note" text,
	"requested_at" timestamp,
	"created_by" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "closing_groups" ADD CONSTRAINT "closing_groups_closing_id_closings_id_fk" FOREIGN KEY ("closing_id") REFERENCES "public"."closings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "closing_groups_closing_uq" ON "closing_groups" USING btree ("closing_id");--> statement-breakpoint
CREATE INDEX "closing_groups_status_idx" ON "closing_groups" USING btree ("status");