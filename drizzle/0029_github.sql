CREATE TABLE "github_repositories" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"full_name" text NOT NULL,
	"access" text DEFAULT 'read' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "github_repositories_owner_name" UNIQUE("user_id","full_name"),
	CONSTRAINT "github_repositories_access_check" CHECK (access IN ('read', 'write')),
	CONSTRAINT "github_repositories_name_check" CHECK (full_name ~ '^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}$')
);
--> statement-breakpoint
CREATE TABLE "webhook_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"source" text NOT NULL,
	"delivery_id" text NOT NULL,
	"kind" text NOT NULL,
	"repository" text NOT NULL,
	"number" integer,
	"title" text NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "webhook_events_owner_delivery" UNIQUE("user_id","source","delivery_id"),
	CONSTRAINT "webhook_events_source_check" CHECK (source IN ('github')),
	CONSTRAINT "webhook_events_kind_check" CHECK (kind IN ('pull_request_opened', 'issue_opened', 'check_failed')),
	CONSTRAINT "webhook_events_delivery_check" CHECK (char_length(delivery_id) between 1 and 100),
	CONSTRAINT "webhook_events_title_check" CHECK (char_length(title) <= 300)
);
--> statement-breakpoint
ALTER TABLE "github_repositories" ADD CONSTRAINT "github_repositories_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_events" ADD CONSTRAINT "webhook_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Written by hand (ADR-057): both tables belong to one owner. A signed webhook arrives before an
-- owner is known, so it may find who chose a repository by naming it in a transaction-local setting.
ALTER TABLE "github_repositories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "github_repositories" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY github_repositories_owner ON "github_repositories"
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY github_repositories_lookup_by_name ON "github_repositories" FOR SELECT
  USING (full_name = nullif(current_setting('app.github_repository', true), ''));--> statement-breakpoint
ALTER TABLE "webhook_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "webhook_events" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY webhook_events_owner ON "webhook_events"
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
