import { z } from "zod";

// Resend's hard cap is 40MB per email; kept well under that since every
// batch of a multi-batch send re-uploads the same attachments (lib/email.ts).
export const MAX_ATTACHMENTS_TOTAL_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS_COUNT = 10;

// content is base64 (no "data:...;base64," prefix — the client strips it
// before sending). Decoded size is ~3/4 of the base64 string length.
const attachmentSchema = z.object({
  filename: z.string().trim().min(1, "Attachment needs a filename").max(255, "Filename too long"),
  content: z.string().min(1, "Attachment is empty"),
});

// Shared by both email schemas below: subject/body/attachments never differ
// between "email parents" and "email people" — only the recipient-filter
// fields do.
const baseEmailFields = {
  subject: z.string().trim().min(1, "Subject is required").max(200, "Too long"),
  bodyHtml: z.string().trim().min(1, "Message body is required").max(20000, "Too long"),
  attachments: z.array(attachmentSchema).max(MAX_ATTACHMENTS_COUNT, "Too many attachments").optional(),
};

function attachmentsWithinLimit(data: { attachments?: { content: string }[] }): boolean {
  const totalBase64Chars = (data.attachments ?? []).reduce((sum, a) => sum + a.content.length, 0);
  return (totalBase64Chars * 3) / 4 <= MAX_ATTACHMENTS_TOTAL_BYTES;
}
const ATTACHMENTS_REFINE_OPTIONS = {
  message: "Attachments must total 10MB or less",
  path: ["attachments"],
};

// Mirrors the Children page's filter query params (searchChildren's
// SearchChildrenParams) so a send targets exactly the currently-filtered
// set — the server recomputes the recipient list from these filters rather
// than trusting a client-supplied address list.
export const emailParentsSchema = z
  .object({
    ...baseEmailFields,
    search: z.string().trim().max(200, "Too long").optional().or(z.literal("")),
    status: z.array(z.string()).optional(),
    campus: z.array(z.enum(["Arlington", "Leesburg"])).optional(),
    gradeFrom: z.number().int().optional(),
    gradeTo: z.number().int().optional(),
    ageFrom: z.number().int().optional(),
    ageTo: z.number().int().optional(),
    memberType: z.enum(["Child", "Adult", "All"]).optional(),
    // Manually-entered extra recipients (the compose box's comma-separated
    // field, already split client-side). Added to BCC alongside the parents.
    additionalRecipients: z.array(z.string().trim().email("Invalid email address")).max(50, "Too many addresses").optional(),
  })
  .refine(attachmentsWithinLimit, ATTACHMENTS_REFINE_OPTIONS);

export type EmailParentsValues = z.infer<typeof emailParentsSchema>;

// Mirrors SearchProfilesParams's withChildren ("Adults with children in
// [Grade/Age/All]") — the same shape /api/profiles's GET route builds from
// its own childrenMode/childGradeFrom/childGradeTo/childAgeFrom/childAgeTo
// query params.
const withChildrenSchema = z
  .object({
    mode: z.enum(["grade", "age", "all"]),
    gradeFrom: z.number().int().optional(),
    gradeTo: z.number().int().optional(),
    ageFrom: z.number().int().optional(),
    ageTo: z.number().int().optional(),
  })
  .optional();

// Mirrors the People page's filter query params (searchProfiles's
// SearchProfilesParams) — same server-recomputes-recipients principle as
// emailParentsSchema, but recipients are the profiles' own emails, not a
// resolved parent contact.
export const emailPeopleSchema = z
  .object({
    ...baseEmailFields,
    search: z.string().trim().max(200, "Too long").optional().or(z.literal("")),
    status: z.array(z.string()).optional(),
    campus: z.array(z.enum(["Arlington", "Leesburg"])).optional(),
    gradeFrom: z.number().int().optional(),
    gradeTo: z.number().int().optional(),
    ageFrom: z.number().int().optional(),
    ageTo: z.number().int().optional(),
    gender: z.array(z.string()).optional(),
    maritalStatus: z.array(z.string()).optional(),
    birthday: z.enum(["today", "this_week", "this_month", "next_month"]).optional(),
    withChildren: withChildrenSchema,
  })
  .refine(attachmentsWithinLimit, ATTACHMENTS_REFINE_OPTIONS);

export type EmailPeopleValues = z.infer<typeof emailPeopleSchema>;

// Mirrors /api/attendance/absentees's query params (ADR-0015 Phase 5) — same
// server-recomputes-recipients principle: seriesId+lastN+filters are
// resent, and the server recomputes the absentee set and its resolved
// parent/self emails itself rather than trusting a client-supplied list.
export const emailAbsenteesSchema = z
  .object({
    ...baseEmailFields,
    seriesId: z.string().trim().min(1, "seriesId is required"),
    lastN: z.number().int().positive().max(52).optional(),
    childrenOnly: z.boolean().optional(),
    search: z.string().trim().max(200, "Too long").optional().or(z.literal("")),
    campus: z.array(z.enum(["Arlington", "Leesburg"])).optional(),
    status: z.array(z.string()).optional(),
    gradeFrom: z.number().int().optional(),
    gradeTo: z.number().int().optional(),
  })
  .refine(attachmentsWithinLimit, ATTACHMENTS_REFINE_OPTIONS);

export type EmailAbsenteesValues = z.infer<typeof emailAbsenteesSchema>;

// ADR-0037: the adult-member directory's filters, and one team's name.
export const emailDirectorySchema = z
  .object({
    ...baseEmailFields,
    search: z.string().trim().max(200, "Too long").optional().or(z.literal("")),
    campus: z.array(z.enum(["Arlington", "Leesburg"])).optional(),
  })
  .refine(attachmentsWithinLimit, ATTACHMENTS_REFINE_OPTIONS);

export const emailTeamSchema = z
  .object({ ...baseEmailFields, team: z.string().trim().min(1, "Pick a team").max(200, "Too long") })
  .refine(attachmentsWithinLimit, ATTACHMENTS_REFINE_OPTIONS);

// ADR-0038: the people an admin's list is showing, by profile id. The server
// looks up their addresses.
const profileIds = z.array(z.string().min(1).max(100)).min(1, "No one to email").max(20000, "Too many people");

export const adminRecipientsSchema = z.object({ profileIds });

export const adminEmailSchema = z
  .object({ ...baseEmailFields, profileIds })
  .refine(attachmentsWithinLimit, ATTACHMENTS_REFINE_OPTIONS);
