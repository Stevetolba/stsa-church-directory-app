CREATE TABLE "class_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" text NOT NULL,
	"campus" text NOT NULL,
	"kind" text NOT NULL,
	"low" integer NOT NULL,
	"high" integer NOT NULL,
	"assigned_by_email" text NOT NULL,
	"assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "class_assignments_profile_class_unique" UNIQUE("profile_id","campus","kind","low","high"),
	CONSTRAINT "class_assignments_campus_check" CHECK ("class_assignments"."campus" in ('Arlington','Leesburg')),
	CONSTRAINT "class_assignments_kind_check" CHECK ("class_assignments"."kind" in ('grade','age')),
	CONSTRAINT "class_assignments_range_check" CHECK ("class_assignments"."low" <= "class_assignments"."high")
);
