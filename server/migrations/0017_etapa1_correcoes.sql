CREATE TABLE "email_verifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"used_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "alert_rules" ADD COLUMN "last_checked_at" timestamp;--> statement-breakpoint
ALTER TABLE "alert_rules" ADD COLUMN "last_best_rate" numeric(12, 6);--> statement-breakpoint
ALTER TABLE "alert_rules" ADD COLUMN "last_status" text;--> statement-breakpoint
ALTER TABLE "alert_rules" ADD COLUMN "last_note" text;--> statement-breakpoint
ALTER TABLE "closings" ADD COLUMN "reversed_at" timestamp;--> statement-breakpoint
ALTER TABLE "closings" ADD COLUMN "reversed_by" text;--> statement-breakpoint
ALTER TABLE "closings" ADD COLUMN "reverse_reason" text;--> statement-breakpoint
ALTER TABLE "quotes_cache" ADD COLUMN "ref_at" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "session_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email_verified_at" timestamp;--> statement-breakpoint
ALTER TABLE "email_verifications" ADD CONSTRAINT "email_verifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "email_verifications_token_idx" ON "email_verifications" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "email_verifications_user_idx" ON "email_verifications" USING btree ("user_id");--> statement-breakpoint
-- Contas que já provaram o e-mail (equipe convidada, aprovadas pelo Master ou com login Google) ficam confirmadas.
-- Cadastros próprios ainda pendentes continuam sem confirmação e recebem o link.
UPDATE "users" SET "email_verified_at" = "created_at" WHERE "email_verified_at" IS NULL AND ("approved" = true OR "role" <> 'cliente' OR "id" IN (SELECT "user_id" FROM "auth_identities"));
