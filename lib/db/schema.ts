// Drizzle schema for the app-owned attendance store (ADR-0015, capture
// retired in favor of Subsplash import per ADR-0021). Subsplash's Events API
// exposes only a `check_in_enabled` toggle and a read-only `has_check_ins`
// flag — there is no endpoint to read or write per-person check-ins, and no
// check-in webhook — so attendance lives here, keyed to Subsplash
// profile/event ids and populated by a scheduled import from the Subsplash
// Check-In dashboard's own attendee export.
//
// People are NOT duplicated: a check-in stores only the Subsplash profile_id
// plus a display-name snapshot (so reports still render if a profile is later
// merged/archived) and an is_child flag (fast child counts without re-joining
// the directory).

import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const checkIns = pgTable(
  "check_ins",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Repeating-event id when the occurrence came from a Subsplash series,
    // else the one-off event's own id. Keying attendance on
    // (series_id, occurrence_date) makes "the last N Sundays" a simple
    // GROUP BY and survives Subsplash re-materializing an occurrence under a
    // new event id.
    seriesId: text("series_id").notNull(),
    // The concrete Subsplash event id for this specific occurrence.
    eventId: text("event_id").notNull(),
    // Event-local calendar date (derived from start_at + the event timezone).
    occurrenceDate: date("occurrence_date").notNull(),
    // Subsplash profile id, or a synthetic `guest:<uuid>` for a walk-in not in
    // the directory (stays NOT NULL, never collides).
    profileId: text("profile_id").notNull(),
    displayName: text("display_name").notNull(),
    isChild: boolean("is_child").notNull().default(false),
    // Subsplash session (class/room). Null when the event has no sessions.
    sessionId: text("session_id"),
    sessionName: text("session_name"),
    checkedInAt: timestamp("checked_in_at", { withTimezone: true }).notNull().defaultNow(),
    // User email, or `device:<device_id>` for a kiosk device actor — who
    // *operated* the check-in, not who brought the child (see below).
    checkedInBy: text("checked_in_by").notNull(),
    // For a child, the adult household member who dropped them off — distinct
    // from checked_in_by, which is the staff/volunteer running the screen.
    // Lets a classroom teacher match drop-off against pickup. Null for an
    // adult/guest checking themselves in, or when no adult was on the roster
    // to pick from.
    droppedOffByProfileId: text("dropped_off_by_profile_id"),
    droppedOffByName: text("dropped_off_by_name"),
    // Short code printed on the child's label and a matching tag for the
    // adult who dropped them off, so pickup can be verified at a glance.
    // Shared across siblings checked in in the same batch. Null for an
    // adult/guest check-in or an "everyone"-type session (kids stay with
    // their parents there, same rule as droppedOffBy*).
    matchCode: text("match_code"),
    checkedOutAt: timestamp("checked_out_at", { withTimezone: true }),
    checkedOutBy: text("checked_out_by"),
    // 'live'/'kiosk' are retired capture methods (ADR-0015, superseded by
    // ADR-0021) kept in the constraint so historical rows stay valid;
    // 'backfill' is a staff/admin manual entry; 'subsplash' is an imported row.
    method: text("method").notNull().default("live"), // 'live' | 'backfill' | 'kiosk' | 'subsplash'
    isGuest: boolean("is_guest").notNull().default(false),
  },
  (t) => ({
    // Doubles as double-tap protection: one check-in per person per occurrence.
    uniquePerOccurrence: unique("check_ins_unique").on(
      t.seriesId,
      t.occurrenceDate,
      t.profileId
    ),
    seriesOccurrenceIdx: index("check_ins_series_occurrence_idx").on(
      t.seriesId,
      t.occurrenceDate
    ),
    profileIdx: index("check_ins_profile_idx").on(t.profileId),
    methodCheck: check(
      "check_ins_method_check",
      sql`${t.method} in ('live','backfill','kiosk','subsplash')`
    ),
    checkoutOrderCheck: check(
      "check_ins_checkout_order_check",
      sql`${t.checkedOutAt} is null or ${t.checkedOutAt} >= ${t.checkedInAt}`
    ),
  })
);

// One row per attempted attendance-import run for one series/occurrence
// (ADR-0021) — the last-run status the Reports UI shows, and the record of
// which attendees couldn't be matched to a directory profile (they're still
// counted via a guest row, per lib/attendanceImport.ts, but need a human to
// notice and fix them or they silently pollute the absentee list).
export const attendanceImports = pgTable(
  "attendance_imports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ranAt: timestamp("ran_at", { withTimezone: true }).notNull().defaultNow(),
    source: text("source").notNull(), // currently always 'subsplash'
    seriesId: text("series_id").notNull(),
    occurrenceDate: date("occurrence_date").notNull(),
    rowsSeen: integer("rows_seen").notNull(),
    rowsMatched: integer("rows_matched").notNull(),
    rowsUnmatched: integer("rows_unmatched").notNull(),
    // Names Subsplash exported that couldn't be resolved to a profile —
    // surfaced verbatim in the report UI so an admin can go fix the mismatch
    // (typo, name change, not yet in the directory) rather than it silently
    // showing that person as absent forever.
    unmatchedNames: jsonb("unmatched_names").$type<string[]>().notNull().default([]),
    error: text("error"),
  },
  (t) => ({
    seriesOccurrenceIdx: index("attendance_imports_series_occurrence_idx").on(
      t.seriesId,
      t.occurrenceDate
    ),
  })
);

// Audit log (ADR-0016): every sign-in attempt (allowed or denied) and every
// directory read (People/Households/Children search, attendance reports) —
// so an admin can see who's accessed the directory and when. Logging is
// best-effort (lib/accessLog.ts never lets a write here fail the request
// it's recording), so this table has no foreign keys into anything else.
export const accessEvents = pgTable(
  "access_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    email: text("email").notNull(),
    // Display name from the Google/session profile at the time of the event.
    // Null for rows recorded before this column existed — the UI falls back
    // to email for those.
    name: text("name"),
    // Resolved via lib/roles.ts's resolveRole — set even for a denied sign-in
    // (resolveRole only classifies the email shape, it doesn't itself decide
    // access) so a denied row still shows who they would have been.
    role: text("role").notNull(), // 'admin' | 'staff' | 'volunteer' | 'learner'
    eventType: text("event_type").notNull(), // see AccessEventType in lib/accessLog.ts
    // Short label for what was read — e.g. "profiles", "households",
    // "children", "attendance-report". Null for sign_in/sign_in_denied.
    resource: text("resource"),
  },
  (t) => ({
    occurredAtIdx: index("access_events_occurred_at_idx").on(t.occurredAt),
    emailIdx: index("access_events_email_idx").on(t.email),
    roleCheck: check("access_events_role_check", sql`${t.role} in ('admin','staff','volunteer','learner','household')`),
    eventTypeCheck: check(
      "access_events_event_type_check",
      sql`${t.eventType} in ('sign_in','sign_in_denied','directory_read','household_update_view','household_update_submit','household_update_apply','email_sent','email_failed','access_changed')`
    ),
  })
);

// One-time email codes for learner sign-in (ADR-0025). The code itself is
// never stored — only a salted hash — and a row is dead once consumed,
// expired, or after too many wrong guesses (lib/loginCode.ts).
export const loginCodes = pgTable(
  "login_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(), // lowercased
    codeHash: text("code_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    attempts: integer("attempts").notNull().default(0),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // Which sign-in a code belongs to, so a training code can never open the
    // household-update pages (or the reverse). 'training' | 'household'.
    purpose: text("purpose").notNull().default("training"),
  },
  (t) => ({
    emailIdx: index("login_codes_email_idx").on(t.email),
    purposeCheck: check("login_codes_purpose_check", sql`${t.purpose} in ('training','household')`),
  })
);

// Household self-update requests. Parents propose edits through the
// /household-update pages; nothing is written to Subsplash until an admin
// accepts individual changes (lib/householdUpdates.ts). One open
// (draft/pending) request per household, enforced by the partial unique
// index below.
export const householdUpdateRequests = pgTable(
  "household_update_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: text("household_id").notNull(),
    householdName: text("household_name"),
    submittedByProfileId: text("submitted_by_profile_id").notNull(),
    submittedByEmail: text("submitted_by_email").notNull(),
    note: text("note"),
    // 'draft' | 'pending' | 'applied' | 'partially_applied' | 'rejected'
    status: text("status").notNull().default("draft"),
    rejectionReason: text("rejection_reason"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    reviewedByEmail: text("reviewed_by_email"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    householdIdx: index("household_update_requests_household_idx").on(t.householdId),
    statusIdx: index("household_update_requests_status_idx").on(t.status),
    oneOpenPerHousehold: uniqueIndex("household_update_requests_one_open_idx")
      .on(t.householdId)
      .where(sql`${t.status} in ('draft','pending')`),
    statusCheck: check(
      "household_update_requests_status_check",
      sql`${t.status} in ('draft','pending','applied','partially_applied','rejected')`
    ),
  })
);

// One row per proposed field change. old_value is the snapshot taken when
// the household saved the change, so the admin can see drift if Subsplash
// changed in the meantime.
export const householdUpdateChanges = pgTable(
  "household_update_changes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requestId: uuid("request_id")
      .notNull()
      .references(() => householdUpdateRequests.id, { onDelete: "cascade" }),
    // 'profile' | 'household' | 'new_member'
    subjectType: text("subject_type").notNull(),
    // Profile id, household id, or a temporary key ("new-1") grouping the
    // fields of one proposed new member.
    subjectId: text("subject_id").notNull(),
    subjectLabel: text("subject_label"),
    field: text("field").notNull(),
    oldValue: text("old_value"),
    newValue: text("new_value"),
    // 'pending' | 'accepted' | 'rejected'
    decision: text("decision").notNull().default("pending"),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    applyError: text("apply_error"),
    createdProfileId: text("created_profile_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    requestIdx: index("household_update_changes_request_idx").on(t.requestId),
    uniqueField: unique("household_update_changes_unique_field").on(t.requestId, t.subjectType, t.subjectId, t.field),
    decisionCheck: check(
      "household_update_changes_decision_check",
      sql`${t.decision} in ('pending','accepted','rejected')`
    ),
  })
);

export type HouseholdUpdateRequestRow = typeof householdUpdateRequests.$inferSelect;
export type HouseholdUpdateChangeRow = typeof householdUpdateChanges.$inferSelect;

// Training courses (video lessons + quizzes). Content and per-person
// progress live here in Postgres — Subsplash only gets a one-field summary
// per course (a choice custom field named by trainingCourses.subsplashFieldName,
// e.g. "MembershipGroupStatus" = "In Progress"/"Completed"), written by
// lib/training.ts's recomputeCourseStatus. Quiz answer keys
// (trainingQuizQuestions.correctOptionIds) are never sent to a learner's
// browser — only app/api/training routes read this table server-side.
export const trainingCourses = pgTable("training_courses", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  description: text("description"),
  coverImageUrl: text("cover_image_url"),
  // 'all' = any signed-in role (admin/staff/volunteer/learner) can see it in
  // the catalog once enrolled/published; 'volunteer' hides it from learners
  // entirely (a volunteer-only training) even if they're somehow enrolled;
  // 'invite_only' hides it from everyone but admins and whoever is actually
  // enrolled — staff/volunteer no longer see it automatically either.
  audience: text("audience").notNull().default("all"),
  published: boolean("published").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  // The Subsplash custom field this course's completion status is written
  // to (a per-course choice field, e.g. "MembershipGroupStatus") — see
  // lib/subsplash.ts's resolveChoiceFieldMeta/setCourseStatusField.
  subsplashFieldName: text("subsplash_field_name"),
  passThreshold: integer("pass_threshold").notNull().default(80),
  // 'off' | 'weekly' | 'biweekly' | 'monthly' — how often unfinished
  // enrollees get a reminder email (lib/trainingReminders.ts, ADR-0026).
  reminderFrequency: text("reminder_frequency").notNull().default("off"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const trainingLessons = pgTable(
  "training_lessons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => trainingCourses.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
    title: text("title").notNull(),
    // For a 'video' lesson, supplementary text shown under the video. For a
    // 'reading' lesson, this IS the lesson body (rendered the same way).
    description: text("description"),
    // 'video' | 'reading'. A reading lesson has no youtubeVideoId.
    type: text("type").notNull().default("video"),
    // Bare 11-char YouTube video id (not a full URL) — the admin lesson
    // editor extracts it from a pasted URL; see lib/youtube.ts. Null for a
    // 'reading' lesson.
    youtubeVideoId: text("youtube_video_id"),
    // % of the video that must be watched before the lesson counts as
    // content-complete (and, if it has no quiz, complete outright). Unused
    // for 'reading' lessons — those complete via an explicit "Mark as read".
    minWatchPct: integer("min_watch_pct").notNull().default(90),
    // A pasted link to a handout (Drive/Dropbox/S3/etc.) — no upload/storage
    // integration exists in this app, so this is a URL like coverImageUrl.
    handoutUrl: text("handout_url"),
    published: boolean("published").notNull().default(false),
  },
  (t) => ({
    courseIdx: index("training_lessons_course_idx").on(t.courseId),
  })
);

export const trainingQuizQuestions = pgTable(
  "training_quiz_questions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    lessonId: uuid("lesson_id")
      .notNull()
      .references(() => trainingLessons.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
    prompt: text("prompt").notNull(),
    kind: text("kind").notNull().default("single"), // 'single' | 'multi' | 'true_false'
    // [{id, text}] — option ids are short strings (e.g. "a","b","c") stable
    // across edits so past training_progress answers stay interpretable.
    options: jsonb("options").notNull(),
    correctOptionIds: jsonb("correct_option_ids").notNull(), // string[]
  },
  (t) => ({
    lessonIdx: index("training_quiz_questions_lesson_idx").on(t.lessonId),
  })
);

// Per-person, per-lesson progress. Keyed on the Subsplash profile id (not a
// local user table — this app has none; see ADR-0002/0010) plus an email/
// name snapshot so the admin roster still reads if a profile is later
// merged, same convention as checkIns.profileId/displayName.
export const trainingProgress = pgTable(
  "training_progress",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profileId: text("profile_id").notNull(),
    email: text("email").notNull(),
    displayName: text("display_name").notNull(),
    lessonId: uuid("lesson_id")
      .notNull()
      .references(() => trainingLessons.id, { onDelete: "cascade" }),
    courseId: uuid("course_id")
      .notNull()
      .references(() => trainingCourses.id, { onDelete: "cascade" }),
    watchedPct: integer("watched_pct").notNull().default(0),
    // Named "content" (not "video") because it also gates a 'reading'
    // lesson's explicit "Mark as read" — the underlying column name is kept
    // as video_completed_at to avoid a rename migration on a table with real
    // production progress data; see docs/adr/0024.
    contentCompletedAt: timestamp("video_completed_at", { withTimezone: true }),
    quizScore: integer("quiz_score"),
    quizPassedAt: timestamp("quiz_passed_at", { withTimezone: true }),
    attempts: integer("attempts").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    uniquePerLesson: unique("training_progress_unique").on(t.profileId, t.lessonId),
    profileIdx: index("training_progress_profile_idx").on(t.profileId),
    courseIdx: index("training_progress_course_idx").on(t.courseId),
  })
);

// Who's allowed to see a course. An admin enrolls someone (People list
// "Invite to training" action, ADR-0023) — a learner only sees courses
// they're enrolled in; a volunteer/admin sees every published course
// without needing a row here (see lib/training.ts's listCoursesForViewer).
export const trainingEnrollments = pgTable(
  "training_enrollments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profileId: text("profile_id").notNull(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => trainingCourses.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    displayName: text("display_name").notNull(),
    invitedBy: text("invited_by").notNull(),
    invitedAt: timestamp("invited_at", { withTimezone: true }).notNull().defaultNow(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    // Reminder clock: the next reminder is due one interval after this (or
    // after invitedAt if they've never been reminded).
    lastRemindedAt: timestamp("last_reminded_at", { withTimezone: true }),
    reminderCount: integer("reminder_count").notNull().default(0),
  },
  (t) => ({
    uniquePerCourse: unique("training_enrollments_unique").on(t.profileId, t.courseId),
    profileIdx: index("training_enrollments_profile_idx").on(t.profileId),
  })
);

// Whole-course status per person, derived from training_progress by
// lib/training.ts's recomputeCourseStatus — also the retry queue for
// syncing to Subsplash (subsplashSyncedStatus lags status until the write
// to the custom field succeeds; subsplashSyncError holds the last failure
// so the admin roster/cron can retry rather than fail silently).
export const trainingCourseStatus = pgTable(
  "training_course_status",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profileId: text("profile_id").notNull(),
    email: text("email").notNull(),
    displayName: text("display_name").notNull(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => trainingCourses.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("in_progress"), // 'in_progress' | 'completed'
    completedAt: timestamp("completed_at", { withTimezone: true }),
    subsplashSyncedStatus: text("subsplash_synced_status"),
    subsplashSyncError: text("subsplash_sync_error"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    uniquePerCourse: unique("training_course_status_unique").on(t.profileId, t.courseId),
    courseIdx: index("training_course_status_course_idx").on(t.courseId),
  })
);

// Discovered write-metadata (definition id, revision id, dropdown choice
// ids) for a Subsplash custom field, keyed by field name — Subsplash has no
// custom-field-definitions endpoint, so this is learned once (by sampling
// real profiles, or by an admin's "Verify field" click) and reused, rather
// than re-sampled on every write. Generalizes the per-field *FieldMeta
// interfaces already hand-written in lib/subsplash.ts (Campus, DirectoryAccess,
// DirectoryRole, VolunteerNotes) to any field a training course names —
// see lib/subsplash.ts's resolveChoiceFieldMeta.
export const customFieldMetaCache = pgTable("custom_field_meta_cache", {
  fieldName: text("field_name").primaryKey(),
  definitionId: text("definition_id").notNull(),
  revisionId: text("revision_id"),
  type: text("type"),
  choiceIds: jsonb("choice_ids").notNull().default({}), // Record<choiceName, choiceId>
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Small admin-controlled switches (lib/appSettings.ts). Values are JSON so a
// setting can be a flag today and richer later.
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedByEmail: text("updated_by_email"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// ADR-0035: per-ministry access an admin has changed from the default
// (lib/ministryRules.ts). Keyed by the normalized ministry name.
export const ministryAccess = pgTable(
  "ministry_access",
  {
    ministryKey: text("ministry_key").primaryKey(),
    name: text("name").notNull(),
    audience: text("audience").notNull(),
    leadExport: boolean("lead_export").notNull(),
    leadEmail: boolean("lead_email").notNull(),
    volunteerView: boolean("volunteer_view").notNull(),
    updatedByEmail: text("updated_by_email"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    audienceCheck: check(
      "ministry_access_audience_check",
      sql`${t.audience} in ('children_families','adult_members','team_only')`
    ),
  })
);

export type TrainingCourseRow = typeof trainingCourses.$inferSelect;
export type NewTrainingCourseRow = typeof trainingCourses.$inferInsert;
export type TrainingLessonRow = typeof trainingLessons.$inferSelect;
export type NewTrainingLessonRow = typeof trainingLessons.$inferInsert;
export type TrainingQuizQuestionRow = typeof trainingQuizQuestions.$inferSelect;
export type NewTrainingQuizQuestionRow = typeof trainingQuizQuestions.$inferInsert;
export type TrainingProgressRow = typeof trainingProgress.$inferSelect;
export type NewTrainingProgressRow = typeof trainingProgress.$inferInsert;
export type TrainingEnrollmentRow = typeof trainingEnrollments.$inferSelect;
export type NewTrainingEnrollmentRow = typeof trainingEnrollments.$inferInsert;
export type TrainingCourseStatusRow = typeof trainingCourseStatus.$inferSelect;
export type NewTrainingCourseStatusRow = typeof trainingCourseStatus.$inferInsert;
export type CustomFieldMetaCacheRow = typeof customFieldMetaCache.$inferSelect;
export type NewCustomFieldMetaCacheRow = typeof customFieldMetaCache.$inferInsert;

export type CheckInRow = typeof checkIns.$inferSelect;
export type NewCheckInRow = typeof checkIns.$inferInsert;
// One row per attempted "sync public Subsplash events to Google Calendar"
// run, triggered by the admin-only button on the Events page. Mirrors
// attendanceImports' shape/purpose — the last-run status a status banner on
// the Events page shows.
export const calendarSyncs = pgTable("calendar_syncs", {
  id: uuid("id").primaryKey().defaultRandom(),
  ranAt: timestamp("ran_at", { withTimezone: true }).notNull().defaultNow(),
  eventsSeen: integer("events_seen").notNull(),
  eventsCreated: integer("events_created").notNull(),
  eventsUpdated: integer("events_updated").notNull(),
  eventsDeleted: integer("events_deleted").notNull(),
  error: text("error"),
});

export type AttendanceImportRow = typeof attendanceImports.$inferSelect;
export type NewAttendanceImportRow = typeof attendanceImports.$inferInsert;
export type CalendarSyncRow = typeof calendarSyncs.$inferSelect;
export type NewCalendarSyncRow = typeof calendarSyncs.$inferInsert;
export type AccessEventRow = typeof accessEvents.$inferSelect;
export type NewAccessEventRow = typeof accessEvents.$inferInsert;

// One row per (campus, Sunday) weekly Sunday School attendance email sent to
// Team Leads (ADR-0028). The unique key is what keeps the retrying cron from
// emailing the same week twice.
export const attendanceReportSends = pgTable(
  "attendance_report_sends",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campus: text("campus").notNull(),
    sundayDate: date("sunday_date").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
    recipients: integer("recipients").notNull().default(0),
  },
  (t) => [unique("attendance_report_sends_campus_sunday_unique").on(t.campus, t.sundayDate)]
);

export type AttendanceReportSendRow = typeof attendanceReportSends.$inferSelect;

// ADR-0041: the Sunday School classes a volunteer follows up on. A class is a
// campus plus a grade or age range (lib/classRules.ts), not a list of
// children, so it keeps up with promotions.
export const classAssignments = pgTable(
  "class_assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    profileId: text("profile_id").notNull(),
    campus: text("campus").notNull(),
    kind: text("kind").notNull(),
    low: integer("low").notNull(),
    high: integer("high").notNull(),
    assignedByEmail: text("assigned_by_email").notNull(),
    assignedAt: timestamp("assigned_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    onePerClass: unique("class_assignments_profile_class_unique").on(t.profileId, t.campus, t.kind, t.low, t.high),
    campusCheck: check("class_assignments_campus_check", sql`${t.campus} in ('Arlington','Leesburg')`),
    kindCheck: check("class_assignments_kind_check", sql`${t.kind} in ('grade','age')`),
    rangeCheck: check("class_assignments_range_check", sql`${t.low} <= ${t.high}`),
  })
);

// ADR-0043: a volunteer's contacts with a child's family. Private to the app:
// never written to Subsplash, shown to parents, emailed or exported.
export const followUps = pgTable(
  "follow_ups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    childProfileId: text("child_profile_id").notNull(),
    authorEmail: text("author_email").notNull(),
    authorName: text("author_name").notNull(),
    contactedOn: date("contacted_on").notNull(),
    kind: text("kind").notNull(),
    note: text("note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    childIdx: index("follow_ups_child_idx").on(t.childProfileId, t.contactedOn),
    kindCheck: check("follow_ups_kind_check", sql`${t.kind} in ('call','text','visit','in_person')`),
  })
);

// ADR-0045: a passkey (Face ID / Touch ID) someone registered while signed in.
// It only proves who they are; their access is re-checked at every sign-in.
export const passkeys = pgTable(
  "passkeys",
  {
    // The WebAuthn credential id, base64url.
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    name: text("name"),
    // Set for a learner, whose identity is one profile on a shared email (ADR-0025).
    learnerProfileId: text("learner_profile_id"),
    publicKey: text("public_key").notNull(),
    counter: bigint("counter", { mode: "number" }).notNull().default(0),
    transports: jsonb("transports").$type<string[]>().notNull().default([]),
    label: text("label").notNull(),
    // Last time this person signed in with Google. Church accounts need a
    // recent one, so a disabled account stops working.
    googleVerifiedAt: timestamp("google_verified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => ({ emailIdx: index("passkeys_email_idx").on(t.email) })
);

// ADR-0046: a browser that asked for the Monday outreach reminder. Deleted
// when the person turns it off or the push service says it's gone.
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    endpoint: text("endpoint").primaryKey(),
    profileId: text("profile_id").notNull(),
    email: text("email").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    // The Monday last reminded, so a repeated cron run doesn't notify twice.
    lastSentOn: date("last_sent_on"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ profileIdx: index("push_subscriptions_profile_idx").on(t.profileId) })
);
