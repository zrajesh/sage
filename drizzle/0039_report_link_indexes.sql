CREATE INDEX "research_reports_collection" ON "research_reports" USING btree ("collection_id");--> statement-breakpoint
CREATE INDEX "research_reports_document" ON "research_reports" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "shopping_runs_collection" ON "shopping_runs" USING btree ("collection_id");--> statement-breakpoint
CREATE INDEX "shopping_runs_document" ON "shopping_runs" USING btree ("document_id");