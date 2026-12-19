/**
 * Per-owner write limits from the security review (ADR-139) on real Postgres: conversation writes,
 * approval decisions and account deletion answer 429 once the owner's ten-minute bucket is spent,
 * while another owner's bucket is untouched. Deletion attempts count before the body is checked.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const APP_URL = "http://localhost:3000";
vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);
vi.stubEnv("APP_URL", APP_URL);
vi.stubEnv("AUTH_SECRET", "integration-only-secret-integration-only");
vi.mock("@/workflows/dispatcher", () => ({ kickDispatcher: () => undefined }));

const { uuidv7 } = await import("@/server/platform/db/ids");
const { runMigrations } = await import("@/server/platform/db/migrate");
const { withOwner } = await import("@/server/platform/db/with-owner");
const { route } = await import("@/server/platform/http/handler");
const { signInWithGithub } = await import("@/server/modules/access/service");
const { CONVERSATION_WRITE_LIMIT, createConversationResponse } =
  await import("@/server/modules/conversations/endpoints");
const { APPROVAL_DECISION_LIMIT, decideApprovalResponse } =
  await import("@/server/modules/approvals/endpoints");
const { ACCOUNT_DELETION_LIMIT, deleteAccountResponse } =
  await import("@/server/modules/access/data-endpoints");

const WINDOW_MS = 600_000;
const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const identity = { id: String(Math.floor(Math.random() * 1e9) + 3e9), login: "sim-write-limits" };

async function newOwner(): Promise<string> {
  const owner = uuidv7();
  const githubId = String(Math.floor(Math.random() * 1e9) + 1e9);
  await withOwner(sql, owner, async (tx) => {
    await tx`insert into users (id, github_id, login) values (${owner}, ${githubId}, 'sim')`;
  });
  return owner;
}

/** Spends a bucket in this window and the next, so a window boundary mid-test changes nothing. */
async function spend(bucket: string, limit: number): Promise<void> {
  const start = Math.floor(Date.now() / WINDOW_MS) * WINDOW_MS;
  for (const windowStart of [new Date(start), new Date(start + WINDOW_MS)]) {
    await sql`insert into rate_limit_buckets (bucket, window_start, count)
      values (${bucket}, ${windowStart}, ${limit})
      on conflict (bucket, window_start) do update set count = ${limit}`;
  }
}

function jsonRequest(path: string, body: object, cookie?: string): Request {
  const headers = new Headers({ origin: APP_URL, "content-type": "application/json" });
  if (cookie !== undefined) headers.set("cookie", cookie);
  return new Request(`${APP_URL}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`insert into allowed_identities (id, provider, external_id)
    values (gen_random_uuid(), 'github', ${identity.id}) on conflict do nothing`;
});

afterAll(async () => {
  await sql`delete from allowed_identities where external_id = ${identity.id}`;
  await sql.end();
});

describe("write limits", () => {
  it("refuses conversation writes once the owner's bucket is spent, not another owner's", async () => {
    const [owner, other] = [await newOwner(), await newOwner()];
    const create = (userId: string) =>
      route((request) => createConversationResponse({ request, userId }))(
        jsonRequest("/api/v1/conversations", {}),
      );
    expect((await create(owner)).status).toBe(201);
    await spend(`conversations:write:${owner}`, CONVERSATION_WRITE_LIMIT);
    const { status, headers } = await create(owner);
    expect(status).toBe(429);
    expect(Number(headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await create(other)).status).toBe(201);
  });

  it("refuses approval decisions once the owner's bucket is spent", async () => {
    const owner = await newOwner();
    const decide = () =>
      route((request) => decideApprovalResponse({ request, userId: owner, id: uuidv7() }))(
        jsonRequest(`/api/v1/approvals/x/decision`, { decision: "approved" }),
      );
    expect((await decide()).status).toBe(404);
    await spend(`approvals:decide:${owner}`, APPROVAL_DECISION_LIMIT);
    expect((await decide()).status).toBe(429);
  });

  it("counts account deletion attempts before the confirmation is checked", async () => {
    const { token } = await signInWithGithub(sql, { identity, userAgent: null, now: new Date() });
    const attempt = () =>
      route((request) => deleteAccountResponse(request))(
        jsonRequest("/api/v1/data/delete-account", { confirm: "no" }, `sage_session=${token}`),
      );
    for (let count = 0; count < ACCOUNT_DELETION_LIMIT; count += 1) {
      expect((await attempt()).status).toBe(400);
    }
    expect((await attempt()).status).toBe(429);
  });
});
