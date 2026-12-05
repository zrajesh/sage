CREATE TABLE "mcp_servers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"url" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"last_error_code" text,
	"last_checked_at" timestamp with time zone,
	"credential_ciphertext" "bytea",
	"credential_nonce" "bytea",
	"credential_key_version" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mcp_servers_owner_url" UNIQUE("user_id","url"),
	CONSTRAINT "mcp_servers_status_check" CHECK (status IN ('active', 'needs_attention')),
	CONSTRAINT "mcp_servers_name_check" CHECK (char_length(name) between 1 and 80),
	CONSTRAINT "mcp_servers_url_check" CHECK (url ~ '^https://' and char_length(url) <= 2000),
	CONSTRAINT "mcp_servers_error_check" CHECK (last_error_code is null or last_error_code ~ '^[a-z_]{1,60}$'),
	CONSTRAINT "mcp_servers_credential_check" CHECK ((credential_ciphertext is null and credential_nonce is null and credential_key_version is null)
        or (credential_ciphertext is not null and octet_length(credential_nonce) = 12 and credential_key_version > 0))
);
--> statement-breakpoint
CREATE TABLE "mcp_tools" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"server_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"input_schema" jsonb NOT NULL,
	"fingerprint" text NOT NULL,
	"review_state" text DEFAULT 'new' NOT NULL,
	"is_enabled" boolean DEFAULT false NOT NULL,
	"effect" text DEFAULT 'act' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mcp_tools_server_name" UNIQUE("server_id","name"),
	CONSTRAINT "mcp_tools_name_check" CHECK (name ~ '^[A-Za-z0-9_.-]{1,128}$'),
	CONSTRAINT "mcp_tools_description_check" CHECK (char_length(description) <= 4000),
	CONSTRAINT "mcp_tools_fingerprint_check" CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "mcp_tools_review_state_check" CHECK (review_state IN ('new', 'approved', 'changed', 'removed')),
	CONSTRAINT "mcp_tools_effect_check" CHECK (effect IN ('none', 'act')),
	CONSTRAINT "mcp_tools_enabled_check" CHECK (not is_enabled or review_state = 'approved')
);
--> statement-breakpoint
ALTER TABLE "mcp_servers" ADD CONSTRAINT "mcp_servers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_tools" ADD CONSTRAINT "mcp_tools_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_tools" ADD CONSTRAINT "mcp_tools_server_id_mcp_servers_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."mcp_servers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Written by hand (ADR-060): every MCP table belongs to one owner.
ALTER TABLE "mcp_servers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mcp_servers" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY mcp_servers_owner ON "mcp_servers"
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
ALTER TABLE "mcp_tools" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mcp_tools" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY mcp_tools_owner ON "mcp_tools"
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
