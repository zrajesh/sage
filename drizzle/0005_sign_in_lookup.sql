-- Pre-authentication lookups. Before an owner is known, sign-in must find a session by the hash of
-- its token and a user by their provider ID. Each policy matches exactly one row and only when the
-- caller supplies the secret hash or provider ID in a transaction-local setting.
CREATE POLICY sessions_lookup_by_token ON sessions FOR SELECT
  USING (token_hash = decode(nullif(current_setting('app.session_hash', true), ''), 'hex'));
--> statement-breakpoint
CREATE POLICY sessions_touch_by_token ON sessions FOR UPDATE
  USING (token_hash = decode(nullif(current_setting('app.session_hash', true), ''), 'hex'))
  WITH CHECK (token_hash = decode(nullif(current_setting('app.session_hash', true), ''), 'hex'));
--> statement-breakpoint
CREATE POLICY users_lookup_by_provider_id ON users FOR SELECT
  USING (github_id = nullif(current_setting('app.github_id', true), ''));
