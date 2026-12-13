/**
 * Outside writes by idempotency key (architecture 07, "Unknown outcome"; ADR-063). Responsibility:
 * a tool that acts outside Sage (effect "act") runs at most once per idempotency key. Before the
 * provider is called the key is claimed; afterwards the result is settled as succeeded (kept, so a
 * repeated call returns it without acting again), failed (the provider refused, nothing happened,
 * a retry may run) or unknown (timeout, outage, network: the write may have happened). A call
 * whose key is started or unknown is never run again; the owner is asked to check instead.
 * Public: types WriteLedger, WriteKey, PriorWrite, WriteResult; priorOutcome(ledger, key),
 * runOutsideWrite(input), memoryWriteLedger() (for tests and recorded evaluations).
 */
import { ProviderError } from "@/server/platform/errors";
import { ApiError, rateLimitSecondsOf } from "@/server/platform/http/api-error";

export type WriteKey = {
  userId: string;
  runId: string;
  toolId: string;
  idempotencyKey: string;
  /** Action hash of the input: the same key with another input is never run. */
  inputHash: Buffer;
};

export type PriorWrite =
  | { state: "none" }
  | { state: "succeeded"; output: unknown }
  /** Started or unknown, or the key was used for another input. */
  | { state: "in_doubt" };

export type WriteResult =
  { status: "succeeded"; output: unknown } | { status: "failed" } | { status: "unknown" };

export type WriteLedger = {
  find(key: WriteKey): Promise<PriorWrite>;
  /** Records that the write starts; false when the key is already held (or succeeded). */
  claim(key: WriteKey): Promise<boolean>;
  settle(key: WriteKey, result: WriteResult): Promise<void>;
};

/**
 * What an earlier call with the key did. A ledger that cannot be read counts as in doubt:
 * no outside action starts that cannot be recorded (architecture 07, database unavailable).
 */
export async function priorOutcome(ledger: WriteLedger, key: WriteKey): Promise<PriorWrite> {
  try {
    return await ledger.find(key);
  } catch {
    return { state: "in_doubt" };
  }
}

/** Provider answers that mean the write was refused before anything happened. */
const REFUSAL_CODES = new Set([
  "not_found",
  "conflict",
  "revoked",
  "rate_limited",
  "not_configured",
]);

/**
 * A refusal the provider answered with a client error (not found, conflict, rate limited,
 * reconnect needed) means nothing happened. A timeout, an outage (5xx) or any other failure
 * leaves the outcome unknown.
 */
function isDefiniteRefusal(error: unknown): boolean {
  if (error instanceof ApiError) {
    const { status } = error;
    return status < 500;
  }
  if (error instanceof ProviderError) {
    const { code } = error;
    return REFUSAL_CODES.has(code);
  }
  return false;
}

type OutsideWriteInput = {
  ledger: WriteLedger;
  key: WriteKey;
  run: () => Promise<unknown>;
  /** Called when the result could not be recorded; the result is still returned. */
  onSettleFailure: () => void;
};

/**
 * ran: the write happened; not_started: the ledger could not record it, so it did not run;
 * refused: the provider refused and nothing happened (with the seconds until its rate limit resets
 * when that was the reason); in_doubt: it may have happened.
 */
export type OutsideWriteResult =
  | { status: "ran"; raw: unknown }
  | { status: "not_started" }
  | { status: "refused"; retryAfterSeconds?: number | undefined }
  | { status: "in_doubt" };

/** Claims the key, runs the write and records its result. Never throws. */
export async function runOutsideWrite(input: OutsideWriteInput): Promise<OutsideWriteResult> {
  const { ledger, key, run, onSettleFailure } = input;
  let isClaimed: boolean;
  try {
    isClaimed = await ledger.claim(key);
  } catch {
    return { status: "not_started" };
  }
  if (!isClaimed) {
    return { status: "in_doubt" };
  }
  const settle = (result: WriteResult) => ledger.settle(key, result).catch(onSettleFailure);
  try {
    const raw = await run();
    await settle({ status: "succeeded", output: raw });
    return { status: "ran", raw };
  } catch (error) {
    if (isDefiniteRefusal(error)) {
      await settle({ status: "failed" });
      return { status: "refused", retryAfterSeconds: rateLimitSecondsOf(error) };
    }
    await settle({ status: "unknown" });
    return { status: "in_doubt" };
  }
}

function outputOf(result: WriteResult): unknown {
  const { status } = result;
  return status === "succeeded" ? result.output : null;
}

type MemoryRow = { status: "started" | WriteResult["status"]; inputHash: string; output: unknown };

/** A ledger held in memory, for unit tests and recorded evaluations; same rules as Postgres. */
export function memoryWriteLedger(): WriteLedger {
  const rows = new Map<string, MemoryRow>();
  const id = ({ userId, toolId, idempotencyKey }: WriteKey) =>
    JSON.stringify([userId, toolId, idempotencyKey]);
  return {
    find: (key) => {
      const row = rows.get(id(key));
      if (row === undefined) {
        return Promise.resolve({ state: "none" });
      }
      const { status, inputHash, output } = row;
      if (status === "failed") {
        return Promise.resolve({ state: "none" });
      }
      const isSameInput = inputHash === key.inputHash.toString("hex");
      return Promise.resolve(
        status === "succeeded" && isSameInput
          ? { state: "succeeded", output }
          : { state: "in_doubt" },
      );
    },
    claim: (key) => {
      const row = rows.get(id(key));
      const inputHash = key.inputHash.toString("hex");
      const { status, inputHash: heldHash } = row ?? { status: "failed", inputHash };
      if (status !== "failed" || heldHash !== inputHash) {
        return Promise.resolve(false);
      }
      rows.set(id(key), { status: "started", inputHash, output: null });
      return Promise.resolve(true);
    },
    settle: (key, result) => {
      const row = rows.get(id(key));
      if (row !== undefined) {
        rows.set(id(key), { ...row, status: result.status, output: outputOf(result) });
      }
      return Promise.resolve();
    },
  };
}
