ALTER TABLE "access_codes" ADD COLUMN "access_days" integer;--> statement-breakpoint
ALTER TABLE "access_codes" ADD COLUMN "project_limit" integer;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "access_until" timestamp with time zone;