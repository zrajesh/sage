/**
 * GitHub contracts shared by the API and the interface (PRD GH-1 to GH-3; ADR-057). "none" means
 * the owner has not chosen the repository, so nothing in it is readable.
 */
import { z } from "zod";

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
  .regex(/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/u, "Use owner/name.");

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
