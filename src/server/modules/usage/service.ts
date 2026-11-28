/**
 * Usage and trace recording. Responsibility: persist one agent step and its usage record in the
 * same transaction, and list recent steps for the activity screen with cursor pagination.
 * Public: recordModelStep, listRunSteps, usageTotals. Takes a transaction from withOwner().
 * Step payloads hold ids and counts only; message content stays in conversation tables.
 */
import { uuidv7 } from "@/server/platform/db/ids";
import type { Tx } from "@/server/platform/db/tx";
import { pageOf, type CursorPosition, type Page } from "@/server/platform/http/pagination";

export type ModelStepRecord = {
  userId: string;
  runId: string;
  sequence: number;
  routeKey: string;
  tier: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
  status: "ok" | "error";
};

export async function recordModelStep(tx: Tx, step: ModelStepRecord): Promise<void> {
  const { userId, runId, sequence, routeKey, tier, inputTokens, outputTokens, latencyMs, status } =
    step;
  await tx`
    insert into agent_steps (id, user_id, run_id, sequence, kind, provider, input_tokens, output_tokens, latency_ms, status)
    values (${uuidv7()}, ${userId}, ${runId}, ${sequence}, 'model', ${routeKey}, ${inputTokens}, ${outputTokens}, ${latencyMs}, ${status})`;
  await tx`
    insert into usage_records (id, user_id, run_id, route_key, tier, input_tokens, output_tokens, latency_ms)
    values (${uuidv7()}, ${userId}, ${runId}, ${routeKey}, ${tier}, ${inputTokens}, ${outputTokens}, ${latencyMs})`;
}

export type StepView = {
  id: string;
  sequence: number;
  kind: string;
  status: string;
  provider: string | null;
  inputTokens: number;
  outputTokens: number;
};

type StepRow = {
  id: string;
  sequence: number;
  kind: string;
  status: string;
  provider: string | null;
  input_tokens: number;
  output_tokens: number;
};

/** Steps of one run in order, a page at a time. The cursor is the last sequence number seen. */
export async function listRunSteps(
  tx: Tx,
  input: { runId: string; limit: number; position: CursorPosition | undefined },
): Promise<Page<StepView>> {
  const { runId, limit, position } = input;
  const after = typeof position?.sequence === "number" ? position.sequence : -1;
  const rows = await tx<StepRow[]>`
    select id, sequence, kind, status, provider, input_tokens, output_tokens from agent_steps
    where run_id = ${runId} and sequence > ${after} order by sequence limit ${limit + 1}`;
  const views = rows.map(
    ({
      id,
      sequence,
      kind,
      status,
      provider,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
    }) => ({
      id,
      sequence,
      kind,
      status,
      provider,
      inputTokens,
      outputTokens,
    }),
  );
  return pageOf(views, limit, ({ sequence }) => ({ sequence }));
}

export type UsageTotals = { requests: number; inputTokens: number; outputTokens: number };

export async function usageTotals(tx: Tx, since: Date): Promise<UsageTotals> {
  const [row = { requests: 0, input: 0, output: 0 }] = await tx<
    { requests: number; input: number; output: number }[]
  >`
    select count(*)::int as requests, coalesce(sum(input_tokens), 0)::int as input, coalesce(sum(output_tokens), 0)::int as output
    from usage_records where created_at >= ${since}`;
  const { requests, input, output } = row;
  return { requests, inputTokens: input, outputTokens: output };
}
