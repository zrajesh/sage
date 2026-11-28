ALTER TABLE usage_records ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE usage_records FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY usage_records_owner ON usage_records
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
