ALTER TABLE "demands" ADD COLUMN "assessor_id" integer;--> statement-breakpoint
ALTER TABLE "demands" ADD COLUMN "assigned_at" timestamp;--> statement-breakpoint
ALTER TABLE "demands" ADD COLUMN "assigned_by" text;--> statement-breakpoint
ALTER TABLE "demands" ADD CONSTRAINT "demands_assessor_id_users_id_fk" FOREIGN KEY ("assessor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "demands_assessor_idx" ON "demands" USING btree ("assessor_id");