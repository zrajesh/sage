CREATE TABLE "shopping_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"request" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"state" jsonb NOT NULL,
	"checkpoint_seq" integer DEFAULT 0 NOT NULL,
	"estimated_tokens" integer NOT NULL,
	"resume_at" timestamp with time zone,
	"failure_code" text,
	"collection_id" uuid,
	"document_id" uuid,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shopping_runs_status_check" CHECK (status IN ('queued', 'running', 'awaiting_quota', 'needs_input', 'done', 'failed', 'cancelled')),
	CONSTRAINT "shopping_runs_request_check" CHECK (char_length(request) between 3 and 500),
	CONSTRAINT "shopping_runs_failure_check" CHECK (failure_code is null or failure_code ~ '^[a-z_]{1,60}$'),
	CONSTRAINT "shopping_runs_tokens_check" CHECK (estimated_tokens > 0)
);
--> statement-breakpoint
ALTER TABLE "workflow_records" DROP CONSTRAINT "workflow_records_kind_check";--> statement-breakpoint
ALTER TABLE "shopping_runs" ADD CONSTRAINT "shopping_runs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_runs" ADD CONSTRAINT "shopping_runs_collection_id_knowledge_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."knowledge_collections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shopping_runs" ADD CONSTRAINT "shopping_runs_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shopping_runs_user_created" ON "shopping_runs" USING btree ("user_id","created_at");--> statement-breakpoint
ALTER TABLE "workflow_records" ADD CONSTRAINT "workflow_records_kind_check" CHECK (kind IN ('memory_extraction', 'document_indexing', 'automation_run', 'notification_delivery', 'agent_run', 'research_run', 'briefing', 'shopping_run'));--> statement-breakpoint
-- Written by hand (ADR-065): every shopping run belongs to one owner.
ALTER TABLE "shopping_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "shopping_runs" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY shopping_runs_owner ON "shopping_runs"
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
