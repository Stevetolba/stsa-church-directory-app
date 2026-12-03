CREATE TABLE "ministry_access" (
	"ministry_key" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"audience" text NOT NULL,
	"lead_export" boolean NOT NULL,
	"lead_email" boolean NOT NULL,
	"volunteer_view" boolean NOT NULL,
	"updated_by_email" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ministry_access_audience_check" CHECK ("ministry_access"."audience" in ('children_families','adult_members','team_only'))
);
