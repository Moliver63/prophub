CREATE TABLE "inbox_messages" (
	"id" serial PRIMARY KEY NOT NULL,
	"resend_email_id" text NOT NULL,
	"from_address" text NOT NULL,
	"to_address" text,
	"subject" text,
	"body_text" text,
	"attachments" jsonb,
	"is_read" boolean DEFAULT false NOT NULL,
	"is_replied" boolean DEFAULT false NOT NULL,
	"is_archived" boolean DEFAULT false NOT NULL,
	"is_deleted" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sent_messages" (
	"id" serial PRIMARY KEY NOT NULL,
	"origin_message_id" integer,
	"to_address" text NOT NULL,
	"subject" text,
	"body" text NOT NULL,
	"sent_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sent_messages" ADD CONSTRAINT "sent_messages_origin_message_id_inbox_messages_id_fk" FOREIGN KEY ("origin_message_id") REFERENCES "public"."inbox_messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "inbox_messages_resend_uq" ON "inbox_messages" USING btree ("resend_email_id");--> statement-breakpoint
CREATE INDEX "inbox_messages_created_idx" ON "inbox_messages" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "sent_messages_created_idx" ON "sent_messages" USING btree ("created_at");