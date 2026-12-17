ALTER TABLE "partner_emails" ADD COLUMN "cc" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "partner_emails" ADD COLUMN "bcc" text DEFAULT '' NOT NULL;