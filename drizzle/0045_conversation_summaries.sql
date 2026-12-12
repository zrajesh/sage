CREATE TABLE "conversation_summaries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"through_message_id" uuid NOT NULL,
	"message_count" integer NOT NULL,
	"content" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_summaries_count" CHECK (message_count > 0),
	CONSTRAINT "conversation_summaries_length" CHECK (char_length(content) between 1 and 6000)
);
--> statement-breakpoint
ALTER TABLE "workflow_records" DROP CONSTRAINT "workflow_records_kind_check";--> statement-breakpoint
ALTER TABLE "conversation_summaries" ADD CONSTRAINT "conversation_summaries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_summaries" ADD CONSTRAINT "conversation_summaries_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "conversation_summaries_conversation" ON "conversation_summaries" USING btree ("conversation_id");--> statement-breakpoint
ALTER TABLE "workflow_records" ADD CONSTRAINT "workflow_records_kind_check" CHECK (kind IN ('memory_extraction', 'document_indexing', 'automation_run', 'notification_delivery', 'agent_run', 'research_run', 'briefing', 'shopping_run', 'price_check', 'suggestion_scan', 'evaluation_run', 'conversation_summary'));--> statement-breakpoint
-- Written by hand (ADR-099): every summary belongs to one owner.
ALTER TABLE "conversation_summaries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "conversation_summaries" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY conversation_summaries_owner ON "conversation_summaries"
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
