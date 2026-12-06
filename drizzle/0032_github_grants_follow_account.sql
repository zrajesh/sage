-- Written by hand (ADR-064): repository grants belong to the GitHub account that was connected when
-- the owner chose them. Disconnecting GitHub, or connecting a different GitHub account, removes them,
-- so a new account never inherits read or write grants. Runs in the owner's transaction, so the
-- owner policy on github_repositories applies.
CREATE FUNCTION github_repositories_follow_account() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.provider = 'github' AND (TG_OP = 'DELETE'
      OR OLD.external_account_id IS DISTINCT FROM NEW.external_account_id) THEN
    DELETE FROM github_repositories WHERE user_id = OLD.user_id;
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER integration_accounts_github_grants
  AFTER DELETE OR UPDATE OF external_account_id ON integration_accounts
  FOR EACH ROW EXECUTE FUNCTION github_repositories_follow_account();
