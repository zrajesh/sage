/** Onboarding contracts shared by the API and the interface (ONB-1 to ONB-3). */
import * as z from "zod/mini";
import { MAX_MEMORY_LENGTH, MEMORY_TYPE_VALUES } from "./memory";

export const ANSWER_LENGTHS = ["short", "balanced", "detailed"] as const;
export const TONES = ["Direct", "Warm", "Formal", "Playful"] as const;
export const PROJECT_STATUSES = ["Active", "Paused", "Idea"] as const;
export const MAX_PROJECTS = 8;
export const MAX_NOTE_FILES = 5;
export const MAX_NOTE_BYTES = 2_000_000;
export const MAX_PROPOSALS = 60;

const shortText = z.string().check(z.trim(), z.maxLength(120));

/** A project named in the interview; it becomes a project record when the owner confirms it. */
export const projectSeedSchema = z.object({
  name: shortText.check(z.minLength(1)),
  goal: z.string().check(z.trim(), z.maxLength(300)),
  status: z.enum(PROJECT_STATUSES),
});

export const onboardingAnswersSchema = z.object({
  name: shortText.check(z.minLength(1)),
  role: shortText,
  timeZone: shortText.check(z.minLength(1)),
  workStart: z.string().check(z.regex(/^\d{2}:\d{2}$/)),
  workEnd: z.string().check(z.regex(/^\d{2}:\d{2}$/)),
  answerLength: z.enum(ANSWER_LENGTHS),
  tones: z.array(z.enum(TONES)).check(z.maxLength(TONES.length)),
  projects: z.array(projectSeedSchema).check(z.maxLength(MAX_PROJECTS)),
});

export const proposalSchema = z.object({
  content: z.string().check(z.trim(), z.minLength(1), z.maxLength(MAX_MEMORY_LENGTH)),
  memoryType: z.enum(MEMORY_TYPE_VALUES),
  /** Only on interview projects (ADR-017); imported notes never carry one. */
  project: z.optional(projectSeedSchema),
  /** Where the proposal came from: "You" for the interview or a file name for an import. */
  source: z.string().check(z.maxLength(200)),
});

export const proposalListSchema = z.object({
  items: z.array(proposalSchema).check(z.maxLength(MAX_PROPOSALS)),
});

export const finishBodySchema = z.object({
  displayName: shortText.check(z.minLength(1)),
  timeZone: shortText.check(z.minLength(1)),
  memories: z.array(z.omit(proposalSchema, { source: true })).check(z.maxLength(MAX_PROPOSALS)),
});

export type OnboardingAnswers = z.infer<typeof onboardingAnswersSchema>;
export type Proposal = z.infer<typeof proposalSchema>;
export type ProjectSeed = z.infer<typeof projectSeedSchema>;
