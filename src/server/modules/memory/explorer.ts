/**
 * Memory explorer (MEM-8). Responsibility: what the owner sees and changes in the Memory screen:
 * filtered list, one memory with its version history, correction (a new version, never an
 * overwrite), mark expired, delete. Public: exploreMemories, memoryWithHistory, correctMemory, expireMemory.
 */
import {
  memoryDetailSchema,
  memoryHistorySchema,
  type MemoryDetail,
  type MemoryHistory,
} from "@/contracts/memory";
import type { Tx } from "@/server/platform/db/tx";
import { errors } from "@/server/platform/http/api-error";
import { memoryHistory, proposeMemory } from "./lifecycle";
import * as repository from "./repository";
import { parseOutput } from "@/server/platform/http/output";

const LIST_LIMIT = 200;

export type ExploreFilter = {
  status?: "active" | "expired";
  memoryType?: string;
  trust?: string;
  text?: string;
  /** Only memories linked to this project. */
  projectId?: string;
};

function toDetail(row: repository.FullMemoryRow): MemoryDetail {
  const { id, content, memory_type, trust, created_at, sensitivity, version } = row;
  const { valid_from: validFrom, valid_until: validUntil } = row;
  return parseOutput(memoryDetailSchema, {
    id,
    content,
    memoryType: memory_type,
    trust,
    createdAt: created_at.toISOString(),
    sensitivity,
    version,
    validFrom: validFrom?.toISOString() ?? null,
    validUntil: validUntil?.toISOString() ?? null,
  });
}

export async function exploreMemories(tx: Tx, filter: ExploreFilter): Promise<MemoryDetail[]> {
  const rows = await repository.searchListed(tx, { ...filter, limit: LIST_LIMIT });
  return rows.map(toDetail);
}

export async function memoryWithHistory(tx: Tx, id: string): Promise<MemoryHistory> {
  const chain = await memoryHistory(tx, id);
  const current = chain.findLast(({ status }) => status === "active") ?? chain.at(-1);
  if (current === undefined) {
    throw errors.notFound();
  }
  const sources = await repository.listSources(
    tx,
    chain.map(({ id: versionId }) => versionId),
  );
  return parseOutput(memoryHistorySchema, {
    item: toDetail(current),
    sources: sources.map(repository.toSource),
    versions: chain.map((row) => ({ ...toDetail(row), status: row.status })),
  });
}

/** A correction is a new owner-stated version that supersedes the old one; the old one stays in history. */
export async function correctMemory(
  tx: Tx,
  input: { userId: string; id: string; content: string },
): Promise<string> {
  const { userId, id, content } = input;
  const current = await repository.findFull(tx, id);
  if (current === undefined) {
    throw errors.notFound();
  }
  const { memory_type: memoryType, valid_from, valid_until } = current;
  const outcome = await proposeMemory(tx, {
    userId,
    content,
    memoryType,
    trust: "owner_stated",
    sensitivity: toDetail(current).sensitivity,
    validFrom: valid_from ?? undefined,
    validUntil: valid_until ?? undefined,
    supersedesId: id,
    source: { kind: "correction" },
  });
  const { outcome: kind, id: newId } = outcome;
  if (kind === "duplicate") {
    throw errors.conflict("memory_duplicate", "Another memory already says this.");
  }
  return newId;
}

export async function expireMemory(tx: Tx, id: string): Promise<void> {
  if (!(await repository.setExpiry(tx, id))) {
    throw errors.notFound();
  }
}
