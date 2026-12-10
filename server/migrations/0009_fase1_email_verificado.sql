CREATE TABLE IF NOT EXISTS "email_tokens" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"purpose" text NOT NULL,
	"token_hash" text NOT NULL,
	"email" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"used_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "email_verified_at" timestamp;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "session_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "email_tokens" ADD CONSTRAINT "email_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "email_tokens_hash_idx" ON "email_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "email_tokens_user_idx" ON "email_tokens" USING btree ("user_id","purpose");--> statement-breakpoint
-- Revisão das contas existentes: só conta como verificado quem já provou o e-mail
-- (equipe, login Google ou convite aceito). Clientes e indicadores do formulário precisam confirmar pelo link.
UPDATE "users" SET "email_verified_at" = now()
WHERE "email_verified_at" IS NULL AND (
  "role" IN ('master', 'analista', 'assessor')
  OR "id" IN (SELECT "user_id" FROM "auth_identities" WHERE "provider" = 'google' AND lower("email") = lower("users"."email"))
  OR "id" IN (SELECT "accepted_by" FROM "staff_invites" WHERE "accepted_by" IS NOT NULL)
);
