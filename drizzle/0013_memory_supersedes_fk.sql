-- NOT VALID: rows written before this migration may point at a deleted version (row-level
-- security keeps the migration from cleaning them up); every new or changed row is checked.
ALTER TABLE "memories" ADD CONSTRAINT "memories_supersedes_id_memories_id_fk" FOREIGN KEY ("supersedes_id") REFERENCES "public"."memories"("id") ON DELETE set null ON UPDATE no action NOT VALID;
