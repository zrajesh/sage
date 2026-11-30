/**
 * Memory lifecycle (MEM-3 to MEM-7): where a proposed memory starts, duplicates, supersession with
 * history, review of candidates, and expiry. Public: proposeMemory, decideCandidate,
 * memoryHistory, listCandidates, expireDueMemories, normalizeContent.
 * Rules: the owner's own words are active at once; observed records are active; inferred or
 * untrusted content only ever becomes a candidate for review; a memory is never silently
 * overwritten and a lower-trust source never replaces a higher-trust one without review.
 */
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";
import * as repository from "./repository";

export type Trust = "owner_stated" | "observed" | "inferred" | "untrusted";
const RANK: Readonly<Record<string, number>> = {
  owner_stated: 3,
  observed: 2,
  inferred: 1,
  untrusted: 0,
};
const HISTORY_LIMIT = 50;

export type Proposal = {
  userId: string;
  content: string;
  memoryType: string;
  trust: Trust;
  sensitivity?: "public" | "personal" | "sensitive";
  validFrom?: Date | undefined;
  validUntil?: Date | undefined;
  supersedesId?: string | undefined;
  /** The owner's project the memory is about; the caller checks that it exists. */
  projectId?: string | undefined;
  /** Where the words came from; kept with the memory and shown to the owner. */
  source?: repository.NewSource | undefined;
};

export type ProposalOutcome =
  | { outcome: "created"; id: string }
  | { outcome: "superseded"; id: string; replacedId: string }
  | { outcome: "needs_review"; id: string }
  | { outcome: "duplicate"; id: string };

export function normalizeContent(content: string): string {
  return content.trim().replace(/\s+/g, " ").toLowerCase();
}

function startsActive(trust: Trust, sensitivity: string): boolean {
  if (trust === "owner_stated") {
    return true;
  }
  return trust === "observed" && sensitivity !== "sensitive";
}

const STALE_TARGET = () =>
  errors.conflict("memory_not_current", "That memory has already been replaced or removed.");

async function supersede(tx: Tx, id: string): Promise<void> {
  const isDone = await repository.setStatus(tx, { id, from: "active", to: "superseded" });
  if (!isDone) throw STALE_TARGET();
}

async function activeTarget(tx: Tx, id: string): Promise<repository.FullMemoryRow> {
  await repository.lockMemory(tx, id);
  const target = await repository.findFull(tx, id);
  if (target === undefined) {
    throw errors.notFound();
  }
  if (target.status !== "active") {
    throw STALE_TARGET();
  }
  return target;
}

export async function proposeMemory(tx: Tx, proposal: Proposal): Promise<ProposalOutcome> {
  const { userId, content, memoryType, trust, supersedesId, validFrom, validUntil } = proposal;
  const { sensitivity = "personal", source, projectId } = proposal;
  // A candidate the owner rejected is not proposed again; the owner's own words still count.
  const duplicate = await repository.findDuplicate(tx, {
    content: normalizeContent(content),
    includeRejected: trust !== "owner_stated",
  });
  if (duplicate !== undefined) {
    return { outcome: "duplicate", id: duplicate.id };
  }
  const target = supersedesId === undefined ? undefined : await activeTarget(tx, supersedesId);
  const { id: targetId, trust: targetTrust, version: targetVersion } = target ?? {};
  const isLowerTrust = targetTrust !== undefined && (RANK[trust] ?? 0) < (RANK[targetTrust] ?? 0);
  const isActive = startsActive(trust, sensitivity) && !isLowerTrust;
  const version = targetVersion === undefined ? 1 : targetVersion + 1;
  const id = await repository.insertFull(tx, {
    userId,
    content,
    memoryType,
    trust,
    sensitivity,
    status: isActive ? "active" : "candidate",
    version,
    supersedesId,
    validFrom,
    validUntil,
    projectId,
  });
  if (source !== undefined) {
    await repository.insertSource(tx, { ...source, userId, memoryId: id });
  }
  if (!isActive) {
    return { outcome: "needs_review", id };
  }
  if (targetId === undefined) {
    return { outcome: "created", id };
  }
  await supersede(tx, targetId);
  return { outcome: "superseded", id, replacedId: targetId };
}

/** Candidates waiting for the owner, newest first. */
export async function listCandidates(tx: Tx): Promise<repository.FullMemoryRow[]> {
  return await repository.listByStatus(tx, { status: "candidate", limit: 100 });
}

/** The owner accepts (optionally with edited words) or rejects a candidate. Accepting is stated trust. */
export async function decideCandidate(
  tx: Tx,
  input: { id: string; decision: "accept" | "reject"; content?: string | undefined },
): Promise<void> {
  const { id, decision, content } = input;
  await repository.lockMemory(tx, id);
  const candidate = await repository.findFull(tx, id);
  if (candidate?.status !== "candidate") {
    throw errors.notFound();
  }
  const { content: storedContent, version: storedVersion } = candidate;
  if (decision === "reject") {
    await repository.setStatus(tx, { id, from: "candidate", to: "rejected" });
    // Candidates are locked above, so the status cannot change between the read and this update.
    return;
  }
  const { supersedes_id: supersedesId } = candidate;
  if (supersedesId !== null) await repository.lockMemory(tx, supersedesId);
  const replaced = supersedesId === null ? undefined : await repository.findFull(tx, supersedesId);
  const { status, version: replacedVersion, id: replacedId } = replaced ?? {};
  const isReplaceable = status === "active" && replacedId !== undefined;
  await repository.promote(tx, {
    id,
    content: content ?? storedContent,
    version: isReplaceable ? (replacedVersion ?? 0) + 1 : storedVersion,
  });
  if (isReplaceable) {
    await supersede(tx, replacedId);
  }
}

/** Every version of a memory, oldest first, so a correction never loses what it replaced. */
export async function memoryHistory(tx: Tx, id: string): Promise<repository.FullMemoryRow[]> {
  const start = await repository.findFull(tx, id);
  if (start === undefined) {
    throw errors.notFound();
  }
  const chain = [start];
  let cursor = start;
  for (let step = 0; step < HISTORY_LIMIT && cursor.supersedes_id !== null; step += 1) {
    const previous = await repository.findFull(tx, cursor.supersedes_id);
    if (previous === undefined) {
      break;
    }
    chain.unshift(previous);
    cursor = previous;
  }
  let tail = start;
  for (let step = 0; step < HISTORY_LIMIT; step += 1) {
    const next = await repository.findSuccessor(tx, tail.id);
    if (next === undefined) {
      break;
    }
    chain.push(next);
    tail = next;
  }
  return chain;
}

export async function expireDueMemories(tx: Tx): Promise<number> {
  return await repository.expireDue(tx);
}
