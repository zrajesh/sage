CREATE TABLE "eval_results" (
	"id" uuid PRIMARY KEY NOT NULL,
	"run_id" uuid NOT NULL,
	"route_key" text NOT NULL,
	"tier" text NOT NULL,
	"case_id" text NOT NULL,
	"category" text NOT NULL,
	"is_passed" boolean NOT NULL,
	"latency_ms" integer NOT NULL,
	"tokens" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "eval_results_case" UNIQUE("run_id","route_key","tier","case_id"),
	CONSTRAINT "eval_results_latency" CHECK ("eval_results"."latency_ms" >= 0),
	CONSTRAINT "eval_results_tokens" CHECK ("eval_results"."tokens" >= 0)
);
--> statement-breakpoint
CREATE TABLE "eval_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"started_by" uuid,
	"case_count" integer DEFAULT 0 NOT NULL,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "eval_runs_kind" CHECK ("eval_runs"."kind" in ('recorded', 'smoke', 'full')),
	CONSTRAINT "eval_runs_status" CHECK ("eval_runs"."status" in ('running', 'completed', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "eval_results" ADD CONSTRAINT "eval_results_run_id_eval_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."eval_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eval_runs" ADD CONSTRAINT "eval_runs_started_by_users_id_fk" FOREIGN KEY ("started_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "eval_results_route" ON "eval_results" USING btree ("route_key","tier");--> statement-breakpoint
CREATE INDEX "eval_runs_status_created" ON "eval_runs" USING btree ("status","created_at");