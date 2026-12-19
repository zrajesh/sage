/**
 * GitHub contracts shared by the API and the interface (PRD GH-1 to GH-3; ADR-057). "none" means
 * the owner has not chosen the repository, so nothing in it is readable.
 */
import * as z from "zod/mini";

export const REPOSITORY_ACCESS_VALUES = ["none", "read", "write"] as const;
export type RepositoryAccessChoice = (typeof REPOSITORY_ACCESS_VALUES)[number];

export type RepositoryChoice = {
  fullName: string;
  description: string;
  isPrivate: boolean;
  access: RepositoryAccessChoice;
};

export const repositoryNameSchema = z
  .string()
  .check(z.regex(/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/u, "Use owner/name."));

export const repositoryAccessInputSchema = z.object({
  fullName: repositoryNameSchema,
  access: z.enum(REPOSITORY_ACCESS_VALUES),
});

export type GithubEventKind = "pull_request_opened" | "issue_opened" | "check_failed";

export type GithubEventSummary = {
  id: string;
  kind: GithubEventKind;
  repository: string;
  number: number | null;
  title: string;
  receivedAt: string;
};

export const repositoryChoiceSchema = z.object({
  fullName: z.string(),
  description: z.string(),
  isPrivate: z.boolean(),
  access: z.enum(REPOSITORY_ACCESS_VALUES),
}) satisfies z.ZodMiniType<RepositoryChoice>;

export const repositoryListSchema = z.object({ repositories: z.array(repositoryChoiceSchema) });

export const githubEventListSchema = z.object({
  events: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(["pull_request_opened", "issue_opened", "check_failed"]),
      repository: z.string(),
      number: z.nullable(z.number()),
      title: z.string(),
      receivedAt: z.string(),
    }),
  ),
}) satisfies z.ZodMiniType<{ events: GithubEventSummary[] }>;
