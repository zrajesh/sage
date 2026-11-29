CREATE TABLE "memories" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"project_id" uuid,
	"supersedes_id" uuid,
	"content" text NOT NULL,
	"memory_type" text NOT NULL,
	"trust" text NOT NULL,
	"sensitivity" text DEFAULT 'personal' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"valid_from" timestamp with time zone,
	"valid_until" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"search" "tsvector" GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memories_type_check" CHECK (memory_type IN ('profile', 'episodic', 'semantic', 'project', 'procedural')),
	CONSTRAINT "memories_trust_check" CHECK (trust IN ('owner_stated', 'observed', 'inferred', 'untrusted')),
	CONSTRAINT "memories_sensitivity_check" CHECK (sensitivity IN ('public', 'personal', 'sensitive')),
	CONSTRAINT "memories_status_check" CHECK (status IN ('active', 'superseded', 'expired', 'rejected'))
);
--> statement-breakpoint
ALTER TABLE "memories" ADD CONSTRAINT "memories_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "memories_user_status_type" ON "memories" USING btree ("user_id","status","memory_type");--> statement-breakpoint
CREATE INDEX "memories_search" ON "memories" USING gin ("search");--> statement-breakpoint
ALTER TABLE "memories" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "memories" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY memories_owner ON "memories"
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
