import { z } from "zod";
import { churchTodayKey } from "@/lib/churchTime";
import { FOLLOW_UP_KINDS } from "@/lib/followUpRules";

export const followUpSchema = z.object({
  contactedOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d), "Choose a valid date")
    .refine((d) => d <= churchTodayKey(), "That date is in the future"),
  kind: z.enum(FOLLOW_UP_KINDS),
  note: z.string().trim().max(1500, "Too long").default(""),
});

export const newFollowUpSchema = followUpSchema.extend({ childProfileId: z.string().trim().min(1).max(100) });
