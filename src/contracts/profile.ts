/**
 * The owner's profile as set in Settings (ACC-4; design 04 section 21; ADR-095): name, role, time
 * zone, working hours and answer style. Every field saves on its own, so the update body takes any
 * one or more of them.
 */
import * as z from "zod/mini";
import { ANSWER_LENGTHS, TONES } from "./onboarding";

// Messages are written out: the interface shows them, and zod/mini carries no default wording.
const shortText = z.string().check(z.trim(), z.maxLength(120, "Use 120 characters or fewer."));
const clockTime = z.string().check(z.regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 09:00."));

export const ownerProfileSchema = z.object({
  displayName: shortText.check(z.minLength(1, "Enter your name.")),
  role: shortText,
  timeZone: shortText.check(z.minLength(1, "Enter a time zone.")),
  workStart: clockTime,
  workEnd: clockTime,
  answerLength: z.enum(ANSWER_LENGTHS),
  tones: z.array(z.enum(TONES)).check(z.maxLength(TONES.length)),
});

export const updateOwnerProfileBodySchema = z
  .strictObject(z.partial(ownerProfileSchema).shape)
  .check(z.refine((body) => Object.keys(body).length > 0, "Change at least one field."));

export type OwnerProfile = z.infer<typeof ownerProfileSchema>;
export type UpdateOwnerProfileBody = z.infer<typeof updateOwnerProfileBodySchema>;
