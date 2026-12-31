CREATE TABLE "follow_ups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"child_profile_id" text NOT NULL,
	"author_email" text NOT NULL,
	"author_name" text NOT NULL,
	"contacted_on" date NOT NULL,
	"kind" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "follow_ups_kind_check" CHECK ("follow_ups"."kind" in ('call','text','visit','in_person'))
);
--> statement-breakpoint
CREATE INDEX "follow_ups_child_idx" ON "follow_ups" USING btree ("child_profile_id","contacted_on");