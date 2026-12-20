/**
 * Research runs on real Postgres (task 6.1, ADR-065): start queues the work in the same
 * transaction, a slice runs the pipeline to a checked report, a quota wait resumes where it stopped,
 * cancelling ends a waiting run at once, a stale worker writes nothing, and owners are isolated.
 * A finished report is filed in Knowledge ("Research reports") and the owner is notified once.
 * The model, search and pages are simulated at their ports.
 */
import postgres from "postgres";
import { parsePage } from "@/server/platform/http/pagination";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { removeResearchReport, saveResearchReport } from "@/server/modules/knowledge/service";
import {
  cancelResearch,
  failUnfinishedResearch,
  getResearch,
  listResearch,
  reopenFailedResearch,
  runResearchSlice,
  startResearch,
  type SaveReport,
} from "@/server/modules/research/service";
import type { WorkflowJob } from "@/server/modules/workflows/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import type { RouteOutcome } from "@/server/platform/llm/router";
import { RESEARCH_SCRIPT, researchDeps } from "../helpers/research-sim";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const other = uuidv7();
const as = <T>(user: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, user, work);

function jobFor(userId: string, reportId: string) {
  const waits: Date[] = [];
  const job: WorkflowJob = {
    userId,
    input: { reportId },
    renewLease: () => Promise.resolve(true),
    resumeAt: (at) => waits.push(at),
  };
  return { job, waits };
}

const saveReport: SaveReport = async (userId, input) =>
  (await saveResearchReport(userId, input)).document.id;

const slice = (outcomes: RouteOutcome[], reportId: string, user = owner) =>
  runResearchSlice(
    { db: sql, saveReport, removeReport: removeResearchReport, ...researchDeps(outcomes) },
    jobFor(user, reportId).job,
    reportId,
  );

const start = (topic = "When do we release?") =>
  as(owner, (tx) =>
    startResearch(tx, { userId: owner, input: { topic, depth: "quick", monitorWeekly: false } }),
  );

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, gid] of [
    [owner, "9701"],
    [other, "9702"],
  ] as const) {
    await as(
      id,
      (tx) => tx`insert into users (id, github_id, login) values (${id}, ${gid}, 'sim')`,
    );
  }
});

afterAll(async () => {
  await sql.end();
});

describe("research runs", () => {
  it("queues the run with its work and finishes with a cited report", async () => {
    const id = await start();
    const work = await as(
      owner,
      (tx) => tx<{ kind: string }[]>`select kind from workflow_records where subject_id = ${id}`,
    );
    expect(work).toEqual([{ kind: "research_run" }]);
    expect(await slice([...RESEARCH_SCRIPT], id)).toBe("done");
    const { status, sourcesFound, report, finishedAt } = await as(owner, (tx) =>
      getResearch(tx, id),
    );
    expect({ status, sourcesFound }).toEqual({ status: "done", sourcesFound: 2 });
    expect(finishedAt).not.toBeNull();
    expect(report).toMatchObject({
      findings: [{ text: "A says Thursday", factIds: ["F1"] }],
      sources: [{ id: "R1", publishedAt: "2026-03-02" }, { id: "R2" }],
    });
  });

  it("waits for the quota reset, then resumes at the step it stopped on", async () => {
    const id = await start();
    const resetAt = new Date(Date.now() + 3_600_000);
    const [plan, ...rest] = RESEARCH_SCRIPT;
    const quota: RouteOutcome = { status: "quota_exhausted", resetAt };
    const first = [...(plan === undefined ? [] : [plan]), quota];
    expect(await slice(first, id)).toBe("waiting");
    const waiting = await as(owner, (tx) => getResearch(tx, id));
    const { status, step, resumeAt } = waiting;
    expect({ status, step, resumeAt }).toEqual({
      status: "awaiting_quota",
      step: "read",
      resumeAt: resetAt.toISOString(),
    });
    // The plan is not asked again: the remaining script is exactly enough to finish.
    expect(await slice([...rest], id)).toBe("done");
  });

  it("cancels a waiting run at once and refuses cancelling it twice", async () => {
    const id = await start();
    await as(owner, (tx) => cancelResearch(tx, id));
    expect((await as(owner, (tx) => getResearch(tx, id))).status).toBe("cancelled");
    expect(await slice([...RESEARCH_SCRIPT], id)).toBe("not_running");
    await expect(as(owner, (tx) => cancelResearch(tx, id))).rejects.toMatchObject({ status: 409 });
  });

  it("stops a worker whose run was cancelled under it without writing", async () => {
    const id = await start();
    const outcomes = [...RESEARCH_SCRIPT];
    const deps = researchDeps(outcomes);
    const { generate } = deps.model;
    deps.model = {
      generate: async (...args) => {
        await sql.begin(async (tx) => {
          await tx`select set_config('app.user_id', ${owner}, true)`;
          await tx`update research_reports set status = 'cancelled', checkpoint_seq = checkpoint_seq + 1
            where id = ${id}`;
        });
        return await generate(...args);
      },
    };
    const result = await runResearchSlice(
      { db: sql, saveReport, removeReport: removeResearchReport, ...deps },
      jobFor(owner, id).job,
      id,
    );
    expect(result).toBe("lease_lost");
    const { status, step } = await as(owner, (tx) => getResearch(tx, id));
    expect({ status, step }).toEqual({ status: "cancelled", step: "plan" });
  });

  it("keeps each owner's research to themselves", async () => {
    const id = await start("A private topic");
    const { items } = await as(other, (tx) => listResearch(tx, { limit: 25, position: undefined }));
    expect(items.map(({ id: seen }) => seen)).not.toContain(id);
    await expect(as(other, (tx) => getResearch(tx, id))).rejects.toMatchObject({ status: 404 });
    expect(await slice([...RESEARCH_SCRIPT], id, other)).toBe("not_running");
  });
});

describe("finished research", () => {
  it("files the report in Research reports and notifies the owner once", async () => {
    const id = await start("Which day do releases go out?");
    expect(await slice([...RESEARCH_SCRIPT], id)).toBe("done");
    const { documentId } = await as(owner, (tx) => getResearch(tx, id));
    expect(documentId).not.toBeNull();
    const [document] = await as(
      owner,
      (tx) => tx<{ title: string; collection: string }[]>`
        select d.title, k.name as collection from documents d
        join knowledge_collections k on k.id = d.collection_id where d.id = ${documentId}`,
    );
    expect(document).toEqual({
      title: "Research: Which day do releases go out?",
      collection: "Research reports",
    });
    const [text] = await as(
      owner,
      (tx) => tx<{ content: string }[]>`
        select string_agg(p.content, ' ' order by p.position) as content
        from document_versions v join document_chunks p on p.version_id = v.id
        where v.document_id = ${documentId}`,
    );
    expect(text?.content).toContain("Sources");
    expect(text?.content).toContain("published 2026-03-02");
    const notes = await as(
      owner,
      (tx) => tx<{ type: string; link: string }[]>`
        select type, link from notifications where dedupe_key = ${`research_done:${id}`}`,
    );
    expect(notes).toEqual([{ type: "research_done", link: `/knowledge/${documentId}` }]);
  });
});

describe("the collection chosen at start", () => {
  it("files the report in the collection chosen at start", async () => {
    const chosen = uuidv7();
    await as(
      owner,
      (tx) =>
        tx`insert into knowledge_collections (id, user_id, name) values (${chosen}, ${owner}, 'Releases')`,
    );
    const id = await as(owner, (tx) =>
      startResearch(tx, {
        userId: owner,
        input: {
          topic: "Which weekday are releases shipped?",
          depth: "quick",
          monitorWeekly: false,
          collectionId: chosen,
        },
      }),
    );
    expect(await slice([...RESEARCH_SCRIPT], id)).toBe("done");
    const { documentId } = await as(owner, (tx) => getResearch(tx, id));
    const [document] = await as(
      owner,
      (tx) => tx<{ collectionId: string }[]>`
        select collection_id as "collectionId" from documents where id = ${documentId}`,
    );
    expect(document).toEqual({ collectionId: chosen });
  });

  it("refuses another owner's collection", async () => {
    const theirs = uuidv7();
    await as(
      other,
      (tx) =>
        tx`insert into knowledge_collections (id, user_id, name) values (${theirs}, ${other}, 'Theirs')`,
    );
    await expect(
      as(owner, (tx) =>
        startResearch(tx, {
          userId: owner,
          input: {
            topic: "A private topic",
            depth: "quick",
            monitorWeekly: false,
            collectionId: theirs,
          },
        }),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("a research run cancelled while it files its report", () => {
  it("removes the report again when the run is cancelled while it is filed", async () => {
    const id = await start("Who files a cancelled report?");
    let filed = "";
    const cancelWhileFiling: SaveReport = async (userId, input) => {
      filed = await saveReport(userId, input);
      await as(owner, (tx) => cancelResearch(tx, id));
      return filed;
    };
    const result = await runResearchSlice(
      {
        db: sql,
        saveReport: cancelWhileFiling,
        removeReport: removeResearchReport,
        ...researchDeps([...RESEARCH_SCRIPT]),
      },
      jobFor(owner, id).job,
      id,
    );
    expect(result).toBe("lease_lost");
    expect(filed).not.toBe("");
    const { status, documentId } = await as(owner, (tx) => getResearch(tx, id));
    expect({ status, documentId }).toEqual({ status: "cancelled", documentId: null });
    const left = await as(owner, (tx) => tx`select id from documents where id = ${filed}`);
    expect(left).toHaveLength(0);
  });
});

describe("research list", () => {
  it("lists runs a page at a time, newest first, without their reports (B6)", async () => {
    const ids = [await start("Paging topic one"), await start("Paging topic two")];
    const third = await start("Paging topic three");
    const { items, nextCursor } = await as(owner, (tx) =>
      listResearch(tx, { limit: 2, position: undefined }),
    );
    expect(items.map(({ id }) => id)).toEqual([third, ids[1]]);
    expect(items[0]).not.toHaveProperty("report");
    expect(nextCursor).not.toBeNull();
    const next = parsePage(new URLSearchParams({ limit: "2", cursor: nextCursor ?? "" }));
    const second = await as(owner, (tx) => listResearch(tx, next));
    expect(second.items[0]?.id).toBe(ids[0]);
    await expect(
      as(owner, (tx) => listResearch(tx, { limit: 2, position: { at: "soon", id: "x" } })),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("retrying research runs", () => {
  it("reopens a run its work gave up on, which then resumes at its step (B2)", async () => {
    const id = await start();
    const [plan, ...rest] = RESEARCH_SCRIPT;
    const quota: RouteOutcome = { status: "quota_exhausted", resetAt: new Date() };
    expect(await slice([...(plan === undefined ? [] : [plan]), quota], id)).toBe("waiting");
    await as(owner, (tx) => failUnfinishedResearch(tx, id));
    expect(await as(owner, (tx) => reopenFailedResearch(tx, id))).toBe(true);
    const { status, finishedAt } = await as(owner, (tx) => getResearch(tx, id));
    expect({ status, finishedAt }).toEqual({
      status: "queued",
      finishedAt: null,
    });
    expect(await slice([...rest], id)).toBe("done");
    // A run that finished, or ended any other way, is not reopened.
    expect(await as(owner, (tx) => reopenFailedResearch(tx, id))).toBe(false);
  });
});
