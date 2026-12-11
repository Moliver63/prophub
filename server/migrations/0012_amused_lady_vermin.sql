ALTER TABLE "inquiries" ADD COLUMN "request_mode" text DEFAULT 'auto' NOT NULL;--> statement-breakpoint
ALTER TABLE "inquiries" ADD COLUMN "request_key" text;--> statement-breakpoint
CREATE UNIQUE INDEX "inquiries_request_key_idx" ON "inquiries" USING btree ("client_id","request_key");