CREATE TABLE "price_checks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"automation_id" uuid NOT NULL,
	"run_id" uuid NOT NULL,
	"status" text NOT NULL,
	"amount" numeric(14, 2),
	"currency" text NOT NULL,
	"url" text,
	"pages_read" integer NOT NULL,
	"pages_blocked" integer NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "price_checks_status_check" CHECK (status IN ('priced', 'no_price')),
	CONSTRAINT "price_checks_amount_check" CHECK ((status = 'priced') = (amount is not null and amount > 0 and url is not null)),
	CONSTRAINT "price_checks_currency_check" CHECK (currency ~ '^[A-Z]{3}$'),
	CONSTRAINT "price_checks_pages_check" CHECK (pages_read >= 0 and pages_blocked >= 0)
);
--> statement-breakpoint
ALTER TABLE "workflow_records" DROP CONSTRAINT "workflow_records_kind_check";--> statement-breakpoint
ALTER TABLE "price_checks" ADD CONSTRAINT "price_checks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_checks" ADD CONSTRAINT "price_checks_automation_id_automation_definitions_id_fk" FOREIGN KEY ("automation_id") REFERENCES "public"."automation_definitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_checks" ADD CONSTRAINT "price_checks_run_id_automation_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."automation_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "price_checks_run" ON "price_checks" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "price_checks_automation_checked" ON "price_checks" USING btree ("automation_id","checked_at");--> statement-breakpoint
ALTER TABLE "workflow_records" ADD CONSTRAINT "workflow_records_kind_check" CHECK (kind IN ('memory_extraction', 'document_indexing', 'automation_run', 'notification_delivery', 'agent_run', 'research_run', 'briefing', 'shopping_run', 'price_check'));--> statement-breakpoint
-- Written by hand (ADR-078): every price check belongs to one owner.
ALTER TABLE "price_checks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "price_checks" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY price_checks_owner ON "price_checks"
  USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid)
  WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);
