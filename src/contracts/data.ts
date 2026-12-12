/** Data export and deletion in Settings (ACC-5, ACC-6; design 04 section 21, Data; ADR-097). */
import { z } from "zod";

/** Error code when export or deletion needs a fresh sign-in (security 6). */
export const REAUTH_REQUIRED = "reauth_required";

/** Sign-in start that comes back to Settings → Data afterwards. */
export const REAUTH_URL = "/api/v1/auth/github/start?return=settings-data";

export const EXPORT_URL = "/api/v1/data/export";

/** Categories the owner can delete one at a time (ACC-6). Deleting one never touches the others. */
export const DATA_CATEGORIES = [
  {
    value: "conversations",
    label: "Conversations",
    description: "Every conversation and its messages.",
  },
  { value: "memories", label: "Memories", description: "Everything Sage remembers about you." },
  {
    value: "knowledge",
    label: "Knowledge",
    description: "Uploaded documents, saved pages, collections and their stored files.",
  },
  {
    value: "projects",
    label: "Projects",
    description: "Projects with their milestones, decisions and risks. Linked tasks are kept.",
  },
  { value: "tasks", label: "Tasks", description: "Every task with its comments and history." },
  {
    value: "automations",
    label: "Automations",
    description: "Automations and their run history.",
  },
  {
    value: "reports",
    label: "Reports",
    description: "Research reports, briefings and shopping research.",
  },
  {
    value: "activity",
    label: "Activity",
    description: "Agent runs, their steps and approvals, and usage records.",
  },
] as const;

export type DataCategory = (typeof DATA_CATEGORIES)[number]["value"];
export const DATA_CATEGORY_VALUES = DATA_CATEGORIES.map(({ value }) => value);

export const deletedCountSchema = z.object({ deleted: z.number().int().min(0) });

/** The words typed to confirm deleting the account (design 04 section 21). */
export const DELETE_ACCOUNT_PHRASE = "delete my account";
export const deleteAccountBodySchema = z.object({ confirm: z.literal(DELETE_ACCOUNT_PHRASE) });

export const CATEGORIES_URL = "/api/v1/data/categories";
export const DELETE_ACCOUNT_URL = "/api/v1/data/delete-account";
