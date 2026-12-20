-- Audit logs stay append-only for a year (architecture 03 section 5, ADR-170): the owner may delete
-- only their own rows written more than 365 days ago; nothing can update a row.
CREATE POLICY audit_logs_delete_expired ON audit_logs FOR DELETE USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid AND created_at < now() - interval '365 days');
