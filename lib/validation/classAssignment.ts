import { z } from "zod";
import { RANGE_LIMITS } from "@/lib/classRules";

export const classAssignmentSchema = z
  .object({
    profileId: z.string().trim().min(1).max(100),
    campus: z.enum(["Arlington", "Leesburg"]),
    kind: z.enum(["grade", "age"]),
    low: z.number().int(),
    high: z.number().int(),
  })
  .refine(
    (v) => v.low >= RANGE_LIMITS[v.kind].min && v.high <= RANGE_LIMITS[v.kind].max && v.low <= v.high,
    { message: "Choose a valid range", path: ["low"] }
  );
