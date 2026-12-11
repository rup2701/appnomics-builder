CREATE TABLE "pipeline" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"org" text DEFAULT '' NOT NULL,
	"via" text DEFAULT '' NOT NULL,
	"stage" text DEFAULT 'Approached' NOT NULL,
	"last_contact" date,
	"next_step" text DEFAULT '' NOT NULL,
	"next_date" date,
	"notes" text DEFAULT '' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "weeks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"week_end" date NOT NULL,
	"sections" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "weeks_week_end_unique" UNIQUE("week_end")
);
