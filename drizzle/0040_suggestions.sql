CREATE TABLE "suggestion_scans" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"scan_date" date NOT NULL,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "suggestion_scans_owner_date" UNIQUE("user_id","scan_date")
);
--> statement-breakpoint
CREATE TABLE "suggestions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"subject_key" text NOT NULL,
	"title" text NOT NULL,
	"reason" text NOT NULL,
	"evidence" jsonb NOT NULL,
	"weight" integer DEFAULT 0 NOT NULL,
	"facts_hash" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"detected_at" timestamp with time zone NOT NULL,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "suggestions_owner_subject" UNIQUE("user_id","kind","subject_key"),
	CONSTRAINT "suggestions_kind_check" CHECK (kind IN ('deadline_at_risk', 'inactive_project', 'unanswered_mail', 'topic_changed')),
	CONSTRAINT "suggestions_status_check" CHECK (status IN ('open', 'accepted', 'dismissed', 'resolved')),
	CONSTRAINT "suggestions_subject_check" CHECK (char_length(subject_key) between 1 and 500),
	CONSTRAINT "suggestions_hash_check" CHECK (facts_hash ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "suggestions_weight_check" CHECK (weight between 0 and 100)
);
--> statement-breakpoint
ALTER TABLE "workflow_records" DROP CONSTRAINT "workflow_records_kind_check";--> statement-breakpoint
ALTER TABLE "suggestion_scans" ADD CONSTRAINT "suggestion_scans_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "suggestions" ADD CONSTRAINT "suggestions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "suggestions_owner_status" ON "suggestions" USING btree ("user_id","status");--> statement-breakpoint
ALTER TABLE "workflow_records" ADD CONSTRAINT "workflow_records_kind_check" CHECK (kind IN ('memory_extraction', 'document_indexing', 'automation_run', 'notification_delivery', 'agent_run', 'research_run', 'briefing', 'shopping_run', 'price_check', 'suggestion_scan'));--> statement-breakpoint
-- Written by hand (ADR-083): every suggestion and scan belongs to one owner.
ALTER TABLE "suggestions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "suggestions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY suggestions_owner ON "suggestions"
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "suggestion_scans" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "suggestion_scans" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY suggestion_scans_owner ON "suggestion_scans"
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
-- The daily reconciler plans one scan per owner, so in its read-only mode it may list owners;
-- it reads their ids alone and plans each scan inside that owner's transaction (ADR-083).
CREATE POLICY users_reconcile ON "users" FOR SELECT
  USING (current_setting('app.reconciler', true) = 'on');
