CREATE TABLE "project_activities" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"summary" text NOT NULL,
	"subject_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_activities_kind_check" CHECK (kind IN ('project_created', 'project_updated', 'status_changed', 'milestone_added', 'milestone_updated', 'milestone_completed', 'milestone_reopened', 'milestone_deleted', 'decision_recorded', 'risk_added', 'risk_updated', 'risk_closed')),
	CONSTRAINT "project_activities_summary_check" CHECK (char_length(summary) between 1 and 500)
);
--> statement-breakpoint
CREATE TABLE "project_decisions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"decided_on" date NOT NULL,
	"decision" text NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"alternatives" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_decisions_text_check" CHECK (char_length(decision) between 1 and 1000 and char_length(reason) <= 2000 and char_length(alternatives) <= 2000)
);
--> statement-breakpoint
CREATE TABLE "project_milestones" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"title" text NOT NULL,
	"due_date" date,
	"completed_at" timestamp with time zone,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_milestones_title_check" CHECK (char_length(title) between 1 and 200)
);
--> statement-breakpoint
CREATE TABLE "project_risks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"title" text NOT NULL,
	"likelihood" text DEFAULT 'medium' NOT NULL,
	"impact" text DEFAULT 'medium' NOT NULL,
	"mitigation" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_risks_likelihood_check" CHECK (likelihood IN ('low', 'medium', 'high')),
	CONSTRAINT "project_risks_impact_check" CHECK (impact IN ('low', 'medium', 'high')),
	CONSTRAINT "project_risks_status_check" CHECK (status IN ('open', 'closed')),
	CONSTRAINT "project_risks_text_check" CHECK (char_length(title) between 1 and 300 and char_length(mitigation) <= 2000)
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"objective" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"priority" text DEFAULT 'medium' NOT NULL,
	"start_date" date,
	"target_date" date,
	"last_activity_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "projects_status_check" CHECK (status IN ('active', 'paused', 'completed', 'archived')),
	CONSTRAINT "projects_priority_check" CHECK (priority IN ('low', 'medium', 'high')),
	CONSTRAINT "projects_name_check" CHECK (char_length(name) between 1 and 120),
	CONSTRAINT "projects_text_check" CHECK (char_length(description) <= 4000 and char_length(objective) <= 1000),
	CONSTRAINT "projects_dates_check" CHECK (start_date is null or target_date is null or start_date <= target_date)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "projects_id_owner" ON "projects" USING btree ("id","user_id");
--> statement-breakpoint
ALTER TABLE "project_activities" ADD CONSTRAINT "project_activities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "project_activities" ADD CONSTRAINT "project_activities_project_fk" FOREIGN KEY ("project_id","user_id") REFERENCES "public"."projects"("id","user_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "project_decisions" ADD CONSTRAINT "project_decisions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "project_decisions" ADD CONSTRAINT "project_decisions_project_fk" FOREIGN KEY ("project_id","user_id") REFERENCES "public"."projects"("id","user_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "project_milestones" ADD CONSTRAINT "project_milestones_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "project_milestones" ADD CONSTRAINT "project_milestones_project_fk" FOREIGN KEY ("project_id","user_id") REFERENCES "public"."projects"("id","user_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "project_risks" ADD CONSTRAINT "project_risks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "project_risks" ADD CONSTRAINT "project_risks_project_fk" FOREIGN KEY ("project_id","user_id") REFERENCES "public"."projects"("id","user_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "project_activities_project_created" ON "project_activities" USING btree ("project_id","created_at");
--> statement-breakpoint
CREATE INDEX "project_decisions_project" ON "project_decisions" USING btree ("project_id","decided_on");
--> statement-breakpoint
CREATE INDEX "project_milestones_project" ON "project_milestones" USING btree ("project_id","due_date");
--> statement-breakpoint
CREATE INDEX "project_risks_project" ON "project_risks" USING btree ("project_id","status");
--> statement-breakpoint
CREATE UNIQUE INDEX "projects_name" ON "projects" USING btree ("user_id",lower("name"));
--> statement-breakpoint
CREATE INDEX "projects_owner_status" ON "projects" USING btree ("user_id","status");
--> statement-breakpoint
ALTER TABLE "projects" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "projects" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY projects_owner ON "projects"
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "project_milestones" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "project_milestones" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY project_milestones_owner ON "project_milestones"
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "project_decisions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "project_decisions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY project_decisions_owner ON "project_decisions"
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "project_risks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "project_risks" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY project_risks_owner ON "project_risks"
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "project_activities" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "project_activities" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY project_activities_owner ON "project_activities"
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
