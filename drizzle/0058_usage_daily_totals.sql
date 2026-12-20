ALTER TABLE "usage_records" ADD COLUMN "is_daily_total" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "usage_records" ADD COLUMN "call_count" integer DEFAULT 1 NOT NULL;