CREATE TABLE "backups" (
	"id" uuid PRIMARY KEY NOT NULL,
	"day" text NOT NULL,
	"file_key" text NOT NULL,
	"bytes" integer NOT NULL,
	"rows" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "backups_day" UNIQUE("day"),
	CONSTRAINT "backups_day_check" CHECK (day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
);
