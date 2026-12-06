ALTER TABLE "suggestions" DROP CONSTRAINT "suggestions_status_check";--> statement-breakpoint
ALTER TABLE "suggestions" ADD COLUMN "acted_by" text;--> statement-breakpoint
ALTER TABLE "suggestions" ADD COLUMN "task_id" uuid;--> statement-breakpoint
ALTER TABLE "suggestions" ADD CONSTRAINT "suggestions_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suggestions" ADD CONSTRAINT "suggestions_actor_check" CHECK (acted_by is null or acted_by in ('owner', 'sage'));--> statement-breakpoint
ALTER TABLE "suggestions" ADD CONSTRAINT "suggestions_status_check" CHECK (status IN ('open', 'accepted', 'dismissed', 'muted', 'resolved'));