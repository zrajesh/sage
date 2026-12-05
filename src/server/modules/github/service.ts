/**
 * GitHub integration (PRD GH-1 to GH-5; ADR-057). Responsibility: the repositories the owner chose
 * and every read or write against them. Nothing outside a chosen repository is reachable (GH-1);
 * writes need the repository's write grant (GH-4) and, through the tool executor, the owner's
 * approval of the exact action (GH-5). Provider calls run outside transactions with the
 * integration's access token. Public: GithubDeps, listRepositoryChoices, setRepositoryAccess,
 * readChosen, writeChosen.
 */
import type { RepositoryAccessChoice, RepositoryChoice } from "@/contracts/github";
import type { AccessResult } from "@/server/modules/integrations/service";
import type { Db } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { ProviderError } from "@/server/platform/errors";
import type { GithubApi } from "@/server/platform/github/types";
import { errors } from "@/server/platform/http/api-error";
import { deleteGrant, findGrant, listGrants, recordAudit, saveGrant } from "./repository";

export type GithubDeps = {
  db: Db;
  userId: string;
  api: GithubApi;
  /** The integration's current access token (refreshed when needed), or why there is none. */
  accessToken: () => Promise<AccessResult>;
};

async function tokenOf(deps: GithubDeps): Promise<string> {
  const { status, accessToken, reason } = await deps.accessToken();
  if (status === "ok") {
    return accessToken;
  }
  if (reason === "provider_unavailable") {
    throw errors.unavailable();
  }
  throw errors.conflict("integration_unavailable", "Connect GitHub again to use it.");
}

/** Maps provider failures to API errors that are safe to show; never echoes provider text. */
async function provider<T>(call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (error) {
    if (!(error instanceof ProviderError)) {
      throw error;
    }
    if (error.code === "not_found") {
      throw errors.notFound();
    }
    if (error.code === "conflict") {
      throw errors.conflict("github_conflict", "GitHub refused this change in its current state.");
    }
    if (error.code === "revoked") {
      throw errors.conflict("integration_unavailable", "Connect GitHub again to use it.");
    }
    throw errors.unavailable();
  }
}

/** Every repository the account can see, with what the owner allowed for each. */
export async function listRepositoryChoices(deps: GithubDeps): Promise<RepositoryChoice[]> {
  const { db, userId, api } = deps;
  const token = await tokenOf(deps);
  const visible = await provider(api.listRepositories(token));
  const grants = await withOwner(db, userId, (tx) => listGrants(tx));
  return visible.map(({ fullName, description, isPrivate }) => ({
    fullName,
    description,
    isPrivate,
    access: grants.find((grant) => grant.fullName === fullName)?.access ?? "none",
  }));
}

/** Chooses a repository (read or write) or removes it ("none"). Only visible repositories count. */
export async function setRepositoryAccess(
  deps: GithubDeps,
  input: { fullName: string; access: RepositoryAccessChoice },
): Promise<RepositoryChoice> {
  const { db, userId } = deps;
  const { fullName, access } = input;
  const choice = (await listRepositoryChoices(deps)).find((item) => item.fullName === fullName);
  if (choice === undefined) {
    throw errors.notFound();
  }
  await withOwner(db, userId, async (tx) => {
    if (access === "none") {
      await deleteGrant(tx, fullName);
    } else {
      await saveGrant(tx, { userId, fullName, access });
    }
    const details = { access };
    await recordAudit(tx, {
      userId,
      action: "github.repository_access",
      target: fullName,
      details,
    });
  });
  return { ...choice, access };
}

async function chosen(deps: GithubDeps, repository: string, isWrite: boolean): Promise<string> {
  const { db, userId } = deps;
  const grant = await withOwner(db, userId, (tx) => findGrant(tx, repository));
  if (grant === undefined) {
    throw errors.notFound();
  }
  if (isWrite && grant.access !== "write") {
    throw errors.forbidden();
  }
  return await tokenOf(deps);
}

/** Runs a read against a chosen repository (GH-1, GH-2); others answer not found. */
export async function readChosen<T>(
  deps: GithubDeps,
  repository: string,
  call: (token: string) => Promise<T>,
): Promise<T> {
  const token = await chosen(deps, repository, false);
  return await provider(call(token));
}

/** Runs a write against a repository with the write grant (GH-4); others are refused. */
export async function writeChosen<T>(
  deps: GithubDeps,
  repository: string,
  call: (token: string) => Promise<T>,
): Promise<T> {
  const token = await chosen(deps, repository, true);
  return await provider(call(token));
}
