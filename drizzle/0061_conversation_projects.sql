ALTER TABLE "conversations" ADD COLUMN "project_id" uuid;--> statement-breakpoint
CREATE INDEX "conversations_owner_project" ON "conversations" USING btree ("user_id","project_id");--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_project_fk" FOREIGN KEY ("project_id", "user_id") REFERENCES "projects"("id", "user_id") ON DELETE SET NULL ("project_id");