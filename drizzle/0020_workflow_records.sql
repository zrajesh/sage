CREATE TABLE "workflow_records" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"subject_id" uuid NOT NULL,
	"input" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 5 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_until" timestamp with time zone,
	"last_error_code" text,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workflow_records_kind_check" CHECK (kind IN ('memory_extraction')),
	CONSTRAINT "workflow_records_status_check" CHECK (status IN ('queued', 'running', 'succeeded', 'dead', 'cancelled')),
	CONSTRAINT "workflow_records_attempts_check" CHECK (attempts >= 0 and max_attempts between 1 and 20),
	CONSTRAINT "workflow_records_lease_check" CHECK ((status = 'running') = (lease_until is not null)),
	CONSTRAINT "workflow_records_error_code_check" CHECK (last_error_code is null or last_error_code ~ '^[a-z_]{1,60}$')
);
--> statement-breakpoint
ALTER TABLE "workflow_records" ADD CONSTRAINT "workflow_records_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "workflow_records_subject" ON "workflow_records" USING btree ("user_id","kind","subject_id");--> statement-breakpoint
CREATE INDEX "workflow_records_due" ON "workflow_records" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "workflow_records_lease" ON "workflow_records" USING btree ("status","lease_until");--> statement-breakpoint
CREATE INDEX "workflow_records_owner_status" ON "workflow_records" USING btree ("user_id","status");--> statement-breakpoint
ALTER TABLE "workflow_records" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workflow_records" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY workflow_records_owner ON "workflow_records"
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
-- Written by hand (ADR-040): the dispatcher works across owners, but it may only see rows that are
-- due (queued and past their time, or running with a lapsed lease), and only read them. It claims and
-- finishes each row inside that row's owner transaction, under the owner policy above.
CREATE POLICY workflow_records_dispatch ON "workflow_records" FOR SELECT
  USING (
    current_setting('app.dispatcher', true) = 'on'
    AND ((status = 'queued' AND next_attempt_at <= now()) OR (status = 'running' AND lease_until < now()))
  );
