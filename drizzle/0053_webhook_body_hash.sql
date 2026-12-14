ALTER TABLE "webhook_events" ADD COLUMN "body_hash" text;--> statement-breakpoint
ALTER TABLE "webhook_events" ADD CONSTRAINT "webhook_events_owner_body" UNIQUE("user_id","source","body_hash");--> statement-breakpoint
ALTER TABLE "webhook_events" ADD CONSTRAINT "webhook_events_body_hash_check" CHECK (body_hash is null or body_hash ~ '^[0-9a-f]{64}$');