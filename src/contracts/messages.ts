/**
 * Messages shared from other apps (MSG-1, MSG-3): asking Sage to summarize a shared message or to
 * draft a reply the owner copies and sends themselves. Public: assistBodySchema,
 * assistResponseSchema, MAX_SHARED_MESSAGE_LENGTH, ASSIST_ACTIONS and their types.
 */
import * as z from "zod/mini";

/** Longest shared text Sage reads, matching the capture field. */
export const MAX_SHARED_MESSAGE_LENGTH = 10000;

export const ASSIST_ACTIONS = ["summarize", "reply"] as const;
export type AssistAction = (typeof ASSIST_ACTIONS)[number];

export const assistBodySchema = z.object({
  action: z.enum(ASSIST_ACTIONS),
  text: z.string().check(z.trim(), z.minLength(1), z.maxLength(MAX_SHARED_MESSAGE_LENGTH)),
});

export type AssistBody = z.infer<typeof assistBodySchema>;

/** The summary or drafted reply, or why there is none right now. Nothing is ever sent. */
export const assistResponseSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ok"), action: z.enum(ASSIST_ACTIONS), text: z.string() }),
  z.object({ status: z.literal("quota"), resetAt: z.iso.datetime() }),
  z.object({ status: z.literal("unavailable") }),
]);

export type AssistResponse = z.infer<typeof assistResponseSchema>;
