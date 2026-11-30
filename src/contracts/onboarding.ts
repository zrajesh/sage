/** Onboarding contracts shared by the API and the interface (ONB-1 to ONB-3). */
import { z } from "zod";
import { MAX_MEMORY_LENGTH, MEMORY_TYPE_VALUES } from "./memory";

export const ANSWER_LENGTHS = ["short", "balanced", "detailed"] as const;
export const TONES = ["Direct", "Warm", "Formal", "Playful"] as const;
export const PROJECT_STATUSES = ["Active", "Paused", "Idea"] as const;
export const MAX_PROJECTS = 8;
export const MAX_NOTE_FILES = 5;
export const MAX_NOTE_BYTES = 2_000_000;
export const MAX_PROPOSALS = 60;

const shortText = z.string().trim().max(120);

/** A project named in the interview; it becomes a project record when the owner confirms it. */
export const projectSeedSchema = z.object({
  name: shortText.min(1),
  goal: z.string().trim().max(300),
  status: z.enum(PROJECT_STATUSES),
});

export const onboardingAnswersSchema = z.object({
  name: shortText.min(1),
  role: shortText,
  timeZone: shortText.min(1),
  workStart: z.string().regex(/^\d{2}:\d{2}$/),
  workEnd: z.string().regex(/^\d{2}:\d{2}$/),
  answerLength: z.enum(ANSWER_LENGTHS),
  tones: z.array(z.enum(TONES)).max(TONES.length),
  projects: z.array(projectSeedSchema).max(MAX_PROJECTS),
});

export const proposalSchema = z.object({
  content: z.string().trim().min(1).max(MAX_MEMORY_LENGTH),
  memoryType: z.enum(MEMORY_TYPE_VALUES),
  /** Only on interview projects (ADR-017); imported notes never carry one. */
  project: projectSeedSchema.optional(),
  /** Where the proposal came from: "You" for the interview or a file name for an import. */
  source: z.string().max(200),
});

export const proposalListSchema = z.object({ items: z.array(proposalSchema).max(MAX_PROPOSALS) });

export const finishBodySchema = z.object({
  displayName: shortText.min(1),
  timeZone: shortText.min(1),
  memories: z.array(proposalSchema.omit({ source: true })).max(MAX_PROPOSALS),
});

export type OnboardingAnswers = z.infer<typeof onboardingAnswersSchema>;
export type Proposal = z.infer<typeof proposalSchema>;
export type ProjectSeed = z.infer<typeof projectSeedSchema>;
