/**
 * Shopping runs on real Postgres (task 6.4, ADR-076): start queues the work in the same transaction,
 * a slice runs the pipeline on the simulated stores to a comparison filed in Knowledge with one
 * notification, a request without a category ends with Sage's question, a quota wait resumes where
 * it stopped, cancelling ends a waiting run at once, and owners are isolated. The model, search and
 * pages are the development simulators.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { removeResearchReport, saveResearchReport } from "@/server/modules/knowledge/service";
import type { SaveReport } from "@/server/modules/research/service";
import type { ShoppingDeps } from "@/server/modules/shopping/pipeline";
import {
  cancelShopping,
  failUnfinishedShopping,
  getShopping,
  listShopping,
  reopenFailedShopping,
  runShoppingSlice,
  startShopping,
} from "@/server/modules/shopping/service";
import type { WorkflowJob } from "@/server/modules/workflows/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import type { RouteOutcome } from "@/server/platform/llm/router";
import { createSimulatedModel } from "@/server/platform/llm/simulated-model";
import { createSimulatedWeb } from "@/server/platform/net/simulated-web";
import { createSimulatedSearch } from "@/server/platform/search/simulated-search";
import { BLOCKED_STORE_URL } from "@/server/platform/search/simulated-shops";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const other = uuidv7();
const as = <T>(user: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, user, work);

function jobFor(userId: string, runId: string) {
  const waits: Date[] = [];
  const job: WorkflowJob = {
    userId,
    input: { runId },
    renewLease: () => Promise.resolve(true),
    resumeAt: (at) => waits.push(at),
  };
  return { job, waits };
}

const saveReport: SaveReport = async (userId, input) =>
  (await saveResearchReport(userId, input)).document.id;

/** The simulated model, with chosen calls answered by `override` instead (by call number). */
function model(override: (call: number) => RouteOutcome | undefined = () => undefined) {
  const provider = createSimulatedModel();
  let calls = 0;
  const generate: ShoppingDeps["model"]["generate"] = async (request) => {
    calls += 1;
    const forced = override(calls);
    if (forced !== undefined) return forced;
    return { status: "ok", routeKey: "simulated", result: await provider.generate(request) };
  };
  return { generate };
}

type SliceOptions = { user?: string; generate?: ShoppingDeps["model"]; save?: SaveReport };

const slice = (id: string, options: SliceOptions = {}) => {
  const { user = owner, generate = model(), save = saveReport } = options;
  return runShoppingSlice(
    {
      ...{ db: sql, saveReport: save, removeReport: removeResearchReport, model: generate },
      ...{ search: createSimulatedSearch(), web: createSimulatedWeb() },
      now: () => new Date("2026-12-06T09:00:00Z"),
    },
    jobFor(user, id).job,
    id,
  );
};

const start = (request = "noise cancelling earbuds under ₹10,000 with long battery") =>
  as(owner, (tx) =>
    startShopping(tx, { userId: owner, input: { request, mustHaves: [], stores: [] } }),
  );

const notesOf = (id: string) =>
  as(
    owner,
    (tx) => tx<{ type: string; link: string; title: string }[]>`
      select type, link, title from notifications where dedupe_key = ${`shopping_done:${id}`}`,
  );

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  // Unique GitHub ids, so a rerun on the same database never meets an earlier run's users.
  const base = Date.now() % 1_000_000_000;
  for (const [id, gid] of [
    [owner, `sh${String(base)}`],
    [other, `sh${String(base + 1)}`],
  ] as const) {
    await as(
      id,
      (tx) => tx`insert into users (id, github_id, login) values (${id}, ${gid}, 'sim')`,
    );
  }
});

afterAll(async () => {
  for (const id of [owner, other]) await as(id, (tx) => tx`delete from users where id = ${id}`);
  await sql.end();
});

describe("shopping runs", () => {
  it("queues the run with its work and files a cited comparison in Knowledge", async () => {
    const id = await start();
    const work = await as(
      owner,
      (tx) => tx<{ kind: string }[]>`select kind from workflow_records where subject_id = ${id}`,
    );
    expect(work).toEqual([{ kind: "shopping_run" }]);
    expect(await slice(id)).toBe("done");
    const view = await as(owner, (tx) => getShopping(tx, id));
    const { status, step, documentId, report, pagesFound, pagesRead, finishedAt } = view;
    expect({ status, step }).toEqual({ status: "done", step: "done" });
    expect(finishedAt).not.toBeNull();
    expect(pagesRead).toBe(pagesFound);
    const { skipped = [], products = [], recommendation = null } = report ?? {};
    expect(skipped).toContainEqual({ url: BLOCKED_STORE_URL, reason: "blocked" });
    const recommended = products.find(({ key }) => key === recommendation?.key);
    expect(recommended?.name).toBe("Aurel Quiet Buds 2");
    const [document] = await as(
      owner,
      (tx) => tx<{ collection: string }[]>`
        select k.name as collection from documents d
        join knowledge_collections k on k.id = d.collection_id where d.id = ${documentId}`,
    );
    expect(document).toEqual({ collection: "Research reports" });
    const [text] = await as(
      owner,
      (tx) => tx<{ content: string }[]>`
        select string_agg(p.content, ' ' order by p.position) as content
        from document_versions v join document_chunks p on p.version_id = v.id
        where v.document_id = ${documentId}`,
    );
    expect(text?.content).toContain("Sage compares and never buys");
    expect(await notesOf(id)).toEqual([
      {
        type: "shopping_done",
        link: `/knowledge/${documentId}`,
        title: "Shopping comparison ready",
      },
    ]);
  });
});

describe("shopping runs that stop early", () => {
  it("ends with Sage's one question when the request names no product", async () => {
    const id = await start("something nice under ₹5,000");
    const noCategory = model((call) =>
      call === 1
        ? {
            status: "ok",
            routeKey: "test",
            result: {
              text: `{"category": null}`,
              toolCalls: [],
              usage: { inputTokens: 1, outputTokens: 1 },
              finishReason: "stop",
            },
          }
        : undefined,
    );
    expect(await slice(id, { generate: noCategory })).toBe("needs_input");
    const { status, question, report } = await as(owner, (tx) => getShopping(tx, id));
    expect({ status, question, report }).toEqual({
      status: "needs_input",
      question: "What kind of product are you looking for?",
      report: null,
    });
    expect((await notesOf(id)).map(({ link }) => link)).toEqual([`/knowledge/shopping/${id}`]);
  });

  it("waits for the quota reset, then resumes at the step it stopped on", async () => {
    const id = await start();
    const resetAt = new Date(Date.now() + 3_600_000);
    // The criteria answer is kept; the first page read meets the day's limit.
    const limited = model((call) =>
      call === 2 ? { status: "quota_exhausted", resetAt } : undefined,
    );
    expect(await slice(id, { generate: limited })).toBe("waiting");
    const waiting = await as(owner, (tx) => getShopping(tx, id));
    const { status, step, resumeAt } = waiting;
    expect({ status, step, resumeAt }).toEqual({
      status: "awaiting_quota",
      step: "read",
      resumeAt: resetAt.toISOString(),
    });
    let calls = 0;
    const counting = model(() => {
      calls += 1;
      return undefined;
    });
    expect(await slice(id, { generate: counting })).toBe("done");
    // Criteria are not asked again: only page reads follow.
    expect(calls).toBeGreaterThan(0);
    expect(calls).toBeLessThan(waiting.pagesFound + 1);
  });
});

describe("ending and isolating shopping runs", () => {
  it("reopens a run its work gave up on, so a dead-letter retry finishes it (B2)", async () => {
    const id = await start();
    await as(owner, (tx) => failUnfinishedShopping(tx, id));
    expect(await slice(id)).toBe("not_running");
    expect(await as(owner, (tx) => reopenFailedShopping(tx, id))).toBe(true);
    expect((await as(owner, (tx) => getShopping(tx, id))).status).toBe("queued");
    expect(await slice(id)).toBe("done");
    expect(await as(owner, (tx) => reopenFailedShopping(tx, id))).toBe(false);
  });

  it("cancels a waiting run at once and refuses cancelling it twice", async () => {
    const id = await start();
    await as(owner, (tx) => cancelShopping(tx, id));
    expect((await as(owner, (tx) => getShopping(tx, id))).status).toBe("cancelled");
    expect(await slice(id)).toBe("not_running");
    await expect(as(owner, (tx) => cancelShopping(tx, id))).rejects.toMatchObject({ status: 409 });
  });

  it("keeps each owner's shopping research to themselves", async () => {
    const id = await start("a private purchase of earbuds");
    const { items } = await as(other, (tx) => listShopping(tx, { limit: 25, position: undefined }));
    expect(items.map(({ id: seen }) => seen)).not.toContain(id);
    await expect(as(other, (tx) => getShopping(tx, id))).rejects.toMatchObject({ status: 404 });
    await expect(as(other, (tx) => cancelShopping(tx, id))).rejects.toMatchObject({ status: 404 });
    expect(await slice(id, { user: other })).toBe("not_running");
    const rows = await as(other, (tx) => tx`select id from shopping_runs where id = ${id}`);
    expect(rows).toHaveLength(0);
  });
  it("removes the comparison again when the run is cancelled while it is filed", async () => {
    const id = await start("quiet kettle for a small kitchen");
    let filed = "";
    const save: SaveReport = async (userId, input) => {
      filed = await saveReport(userId, input);
      await as(owner, (tx) => cancelShopping(tx, id));
      return filed;
    };
    expect(await slice(id, { save })).toBe("lease_lost");
    expect(filed).not.toBe("");
    const { status, documentId } = await as(owner, (tx) => getShopping(tx, id));
    expect({ status, documentId }).toEqual({ status: "cancelled", documentId: null });
    const left = await as(owner, (tx) => tx`select id from documents where id = ${filed}`);
    expect(left).toHaveLength(0);
    expect(await notesOf(id)).toEqual([]);
  });
});
