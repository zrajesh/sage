/**
 * The owner's profile as set in Settings (ACC-4; design 04 section 21; ADR-095): name, role, time
 * zone, working hours and answer style. Every field saves on its own, so the update body takes any
 * one or more of them.
 */
import { z } from "zod";
import { ANSWER_LENGTHS, TONES } from "./onboarding";

const shortText = z.string().trim().max(120);
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 09:00.");

export const ownerProfileSchema = z.object({
  displayName: shortText.min(1, "Enter your name."),
  role: shortText,
  timeZone: shortText.min(1, "Enter a time zone."),
  workStart: clockTime,
  workEnd: clockTime,
  answerLength: z.enum(ANSWER_LENGTHS),
  tones: z.array(z.enum(TONES)).max(TONES.length),
});

export const updateOwnerProfileBodySchema = ownerProfileSchema
  .partial()
  .strict()
  .refine((body) => Object.keys(body).length > 0, "Change at least one field.");

export type OwnerProfile = z.infer<typeof ownerProfileSchema>;
export type UpdateOwnerProfileBody = z.infer<typeof updateOwnerProfileBodySchema>;
