CREATE TABLE "automation_definitions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"trigger" jsonb NOT NULL,
	"action" jsonb NOT NULL,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"paused_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "automation_definitions_status_check" CHECK (status IN ('draft', 'active', 'paused')),
	CONSTRAINT "automation_definitions_name_check" CHECK (char_length(name) between 1 and 120),
	CONSTRAINT "automation_definitions_failures_check" CHECK (consecutive_failures >= 0)
);
--> statement-breakpoint
CREATE TABLE "automation_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"automation_id" uuid NOT NULL,
	"reason" text DEFAULT 'schedule' NOT NULL,
	"scheduled_for" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"outcome_code" text,
	"result_id" uuid,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "automation_runs_status_check" CHECK (status IN ('scheduled', 'running', 'completed', 'failed', 'skipped')),
	CONSTRAINT "automation_runs_reason_check" CHECK (reason IN ('schedule', 'test')),
	CONSTRAINT "automation_runs_outcome_code_check" CHECK (outcome_code is null or outcome_code ~ '^[a-z_]{1,60}$')
);
--> statement-breakpoint
ALTER TABLE "workflow_records" DROP CONSTRAINT "workflow_records_kind_check";--> statement-breakpoint
ALTER TABLE "automation_definitions" ADD CONSTRAINT "automation_definitions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automation_runs" ADD CONSTRAINT "automation_runs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automation_runs" ADD CONSTRAINT "automation_runs_automation_id_automation_definitions_id_fk" FOREIGN KEY ("automation_id") REFERENCES "public"."automation_definitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "automation_definitions_owner_status" ON "automation_definitions" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "automation_definitions_active" ON "automation_definitions" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "automation_runs_occurrence" ON "automation_runs" USING btree ("automation_id","scheduled_for");--> statement-breakpoint
CREATE INDEX "automation_runs_owner_status" ON "automation_runs" USING btree ("user_id","status");--> statement-breakpoint
ALTER TABLE "workflow_records" ADD CONSTRAINT "workflow_records_kind_check" CHECK (kind IN ('memory_extraction', 'document_indexing', 'automation_run'));--> statement-breakpoint
ALTER TABLE "automation_definitions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "automation_definitions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY automation_definitions_owner ON "automation_definitions"
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
-- Written by hand (ADR-043): the daily reconciler works across owners, but it may only read active
-- automations, and it plans each owner's runs inside that owner's transaction under the policy above.
CREATE POLICY automation_definitions_reconcile ON "automation_definitions" FOR SELECT
  USING (current_setting('app.reconciler', true) = 'on' AND status = 'active');--> statement-breakpoint
ALTER TABLE "automation_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "automation_runs" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY automation_runs_owner ON "automation_runs"
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
