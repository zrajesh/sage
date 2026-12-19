/**
 * Failure injection against the real database (architecture 07, sections 4 and 8; PRD 04 data
 * integrity): an unreachable or dying database is a retryable 503, and a multi-step write that
 * fails at its last step leaves nothing behind.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { proposeMemory } from "@/server/modules/memory/lifecycle";
import { listMemories } from "@/server/modules/memory/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { toApiError } from "@/server/platform/http/api-error";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const as = <T>(work: Parameters<typeof withOwner<T>>[2]) => withOwner(sql, owner, work);
const TRIGGER = `fail_injection_${owner.replaceAll("-", "")}`;

async function caught(work: () => Promise<unknown>): Promise<unknown> {
  try {
    await work();
  } catch (error) {
    return error;
  }
  throw new Error("expected the work to fail");
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await as(
    (tx) => tx`insert into users (id, github_id, login) values (${owner}, '9701', 'sim-9701')`,
  );
});
afterAll(async () => {
  await sql.unsafe(`drop trigger if exists ${TRIGGER} on memories`);
  await sql.unsafe(`drop function if exists ${TRIGGER}()`);
  await as((tx) => tx`delete from users where id = ${owner}`);
  await sql.end();
});

describe("database unavailable", () => {
  it("a database that refuses connections becomes a retryable 503", async () => {
    const dead = postgres("postgres://sage:sage@127.0.0.1:1/sage_test", {
      max: 1,
      connect_timeout: 2,
    });
    const error = await caught(() => dead`select 1`);
    await dead.end({ timeout: 0 });
    expect(toApiError(error)).toMatchObject({
      status: 503,
      code: "unavailable",
      retryAfterSeconds: 5,
    });
  });

  it("a connection killed inside a transaction is a 503 and its first write is gone", async () => {
    const content = `Killed mid-write ${owner}`;
    const error = await caught(() =>
      as(async (tx) => {
        await proposeMemory(tx, {
          userId: owner,
          memoryType: "semantic",
          trust: "owner_stated",
          content,
        });
        await tx`select pg_terminate_backend(pg_backend_pid())`;
      }),
    );
    expect(toApiError(error)).toMatchObject({ status: 503, code: "unavailable" });
    const kept = await as((tx) => listMemories(tx));
    expect(kept.map((memory) => memory.content)).not.toContain(content);
  });
});

describe("multi-step writes are transactional", () => {
  it("a supersession failing at its last step keeps the old memory and adds nothing", async () => {
    const { outcome, id: berlinId } = await as((tx) =>
      proposeMemory(tx, {
        userId: owner,
        memoryType: "semantic",
        trust: "owner_stated",
        content: "Works from Berlin",
      }),
    );
    expect(outcome).toBe("created");
    // Inject the failure into the final step only: marking the old memory superseded.
    await sql.unsafe(`
      create function ${TRIGGER}() returns trigger language plpgsql as $$
      begin
        if new.user_id = '${owner}' and new.status = 'superseded' then
          raise exception 'injected failure';
        end if;
        return new;
      end $$`);
    await sql.unsafe(
      `create trigger ${TRIGGER} before update on memories for each row execute function ${TRIGGER}()`,
    );
    const error = await caught(() =>
      as((tx) =>
        proposeMemory(tx, {
          userId: owner,
          memoryType: "semantic",
          trust: "owner_stated",
          content: "Works from Lisbon",
          supersedesId: berlinId,
        }),
      ),
    );
    expect(toApiError(error)).toMatchObject({ status: 500, code: "internal" });
    const after = await as((tx) => listMemories(tx));
    const contents = after.map((memory) => memory.content);
    expect(contents).toContain("Works from Berlin");
    expect(contents).not.toContain("Works from Lisbon");
    const [rows] = await as(
      (tx) => tx`select count(*)::int as total from memories where content = 'Works from Lisbon'`,
    );
    expect(rows?.total).toBe(0);
  });
});
