ALTER TABLE "memory_sources" DROP CONSTRAINT "memory_sources_memory_id_memories_id_fk";
--> statement-breakpoint
ALTER TABLE "memory_sources" DROP CONSTRAINT "memory_sources_conversation_id_conversations_id_fk";
--> statement-breakpoint
ALTER TABLE "memory_sources" ADD COLUMN "message_id" uuid;
--> statement-breakpoint
CREATE UNIQUE INDEX "conversation_messages_id_owner" ON "conversation_messages" USING btree ("id","user_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "conversations_id_owner" ON "conversations" USING btree ("id","user_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "memories_id_owner" ON "memories" USING btree ("id","user_id");
--> statement-breakpoint
ALTER TABLE "memory_sources" ADD CONSTRAINT "memory_sources_memory_fk" FOREIGN KEY ("memory_id","user_id") REFERENCES "public"."memories"("id","user_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "memory_sources" ADD CONSTRAINT "memory_sources_conversation_fk" FOREIGN KEY ("conversation_id","user_id") REFERENCES "public"."conversations"("id","user_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "memory_sources" ADD CONSTRAINT "memory_sources_message_fk" FOREIGN KEY ("message_id","user_id") REFERENCES "public"."conversation_messages"("id","user_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "memory_sources_conversation" ON "memory_sources" USING btree ("conversation_id");
--> statement-breakpoint
CREATE INDEX "memory_sources_message" ON "memory_sources" USING btree ("message_id");
--> statement-breakpoint
CREATE INDEX "memory_sources_owner" ON "memory_sources" USING btree ("user_id");
