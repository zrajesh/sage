ALTER TABLE "workflow_records" DROP CONSTRAINT "workflow_records_kind_check";--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "state" jsonb;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "checkpoint_seq" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "resume_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workflow_records" ADD CONSTRAINT "workflow_records_kind_check" CHECK (kind IN ('memory_extraction', 'document_indexing', 'automation_run', 'notification_delivery', 'agent_run'));