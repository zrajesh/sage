ALTER TABLE "automation_definitions" ADD COLUMN "permissions" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "automation_definitions" ADD CONSTRAINT "automation_definitions_permissions_check" CHECK (case when jsonb_typeof(permissions) = 'array' then jsonb_array_length(permissions) <= 6 else false end);--> statement-breakpoint
-- Written by hand (ADR-119): automations made before permissions existed keep running, so each is
-- granted what its trigger and action need (the same rule as `requiredPermissions`). The owner's
-- policies hide every row from a migration, so they are lifted for this one update.
ALTER TABLE "automation_definitions" NO FORCE ROW LEVEL SECURITY;--> statement-breakpoint
UPDATE "automation_definitions" SET "permissions" = to_jsonb(array_remove(array[
  case when trigger->>'event' = 'important_mail'
    or (action->>'type' = 'briefing' and action->>'kind' = 'daily') then 'read_mail' end,
  case when trigger->>'event' = 'upcoming_meeting'
    or (action->>'type' = 'briefing' and action->>'kind' = 'daily') then 'read_calendar' end,
  case when trigger->>'event' = 'github_activity' then 'read_github' end,
  case when action->>'type' in ('research', 'price_watch') then 'read_web' end,
  case when action->>'type' = 'create_task' then 'create_tasks' end,
  case when action->>'type' = 'research' then 'save_to_knowledge' end
]::text[], null));--> statement-breakpoint
ALTER TABLE "automation_definitions" FORCE ROW LEVEL SECURITY;
