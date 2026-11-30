CREATE INDEX "knowledge_collections_project" ON "knowledge_collections" USING btree ("user_id","project_id");--> statement-breakpoint
CREATE INDEX "memories_user_project" ON "memories" USING btree ("user_id","project_id") WHERE status = 'active';--> statement-breakpoint
-- Written by hand: a memory or collection may only point at its owner's own project, and deleting the
-- project clears only project_id (never user_id, which is part of the key).
ALTER TABLE "memories" ADD CONSTRAINT "memories_project_fk" FOREIGN KEY ("project_id", "user_id") REFERENCES "projects"("id", "user_id") ON DELETE SET NULL ("project_id");--> statement-breakpoint
ALTER TABLE "knowledge_collections" ADD CONSTRAINT "knowledge_collections_project_fk" FOREIGN KEY ("project_id", "user_id") REFERENCES "projects"("id", "user_id") ON DELETE SET NULL ("project_id");
