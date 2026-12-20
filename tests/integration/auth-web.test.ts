import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSimulatedGithub } from "@/server/platform/github/simulated-github";
import {
  beginGithubSignIn,
  finishGithubSignIn,
  requireSession,
  returnCookies,
  returnPathOf,
  signOut,
  testSignIn,
} from "@/server/modules/access/web";
import { runMigrations } from "@/server/platform/db/migrate";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const github = createSimulatedGithub();
const now = new Date("2026-03-10T08:00:00Z");
const config = {
  appUrl: "http://localhost:3000",
  authSecret: "s".repeat(40),
  allowedGithubId: "1001",
  environment: "test" as const,
  isTestSignInEnabled: true,
  isSimulatedSandboxAllowed: true,
};

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await sql`truncate allowed_identities`;
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql`truncate allowed_identities`;
  await sql.end();
});

function cookiePair(setCookie: string): string {
  const [pair = ""] = setCookie.split(";");
  return pair;
}

function callbackRequest(
  code: string,
  stateInQuery: string,
  stateInCookie: string | null,
): Request {
  const url = new URL("http://localhost:3000/api/v1/auth/github/callback");
  url.searchParams.set("code", code);
  url.searchParams.set("state", stateInQuery);
  const headers = new Headers();
  if (stateInCookie !== null) {
    headers.set("cookie", `sage_oauth_state=${stateInCookie}`);
  }
  return new Request(url, { headers });
}

describe("real GitHub start", () => {
  it("redirects to GitHub with the client ID and the signed state, and no simulated code", () => {
    const { location } = beginGithubSignIn(
      { ...config, githubClientId: "placeholder-client" },
      now,
    );
    const { origin, searchParams } = new URL(location);
    expect(origin).toBe("https://github.com");
    expect(searchParams.get("client_id")).toBe("placeholder-client");
    expect(searchParams.get("state")).not.toBeNull();
    expect(searchParams.get("code")).toBeNull();
  });
});

describe("web sign-in flow", () => {
  it("signs in the allowlisted owner end to end and then signs out", async () => {
    const { location, cookie } = beginGithubSignIn(config, now);
    const state = new URL(location).searchParams.get("state") ?? "";
    expect(cookie).toContain("HttpOnly");
    const { cookies } = await finishGithubSignIn({
      sql,
      config,
      github,
      request: callbackRequest("code-sim-owner", state, state),
      now,
    });
    const sessionCookie = cookies[0] ?? "";
    expect(sessionCookie).toContain("sage_session=");
    expect(sessionCookie).toContain("HttpOnly");
    const authed = new Request("http://localhost:3000/", {
      headers: { cookie: cookiePair(sessionCookie) },
    });
    const session = await requireSession({ sql, config, request: authed, now });
    expect(session.userId).toBeTruthy();
    await signOut({ sql, config, request: authed, now });
    await expect(requireSession({ sql, config, request: authed, now })).rejects.toMatchObject({
      status: 401,
    });
    // Signing out again (or after the account is gone) still clears the cookie instead of a 401.
    const again = await signOut({ sql, config, request: authed, now });
    expect(again.cookies[0]).toContain("sage_session=;");
    const bare = await signOut({
      sql,
      config,
      request: new Request("http://localhost:3000/"),
      now,
    });
    expect(bare.cookies).toHaveLength(1);
  });

  it("refuses a missing, mismatched or foreign state before touching GitHub", async () => {
    const { location } = beginGithubSignIn(config, now);
    const state = new URL(location).searchParams.get("state") ?? "";
    for (const request of [
      callbackRequest("code-sim-owner", state, null),
      callbackRequest("code-sim-owner", state, "other"),
    ]) {
      await expect(finishGithubSignIn({ sql, config, github, request, now })).rejects.toMatchObject(
        {
          status: 403,
        },
      );
    }
  });

  it("refuses a GitHub account that is not the allowlisted owner", async () => {
    const { location } = beginGithubSignIn(config, now);
    const state = new URL(location).searchParams.get("state") ?? "";
    await expect(
      finishGithubSignIn({
        sql,
        config,
        github,
        request: callbackRequest("code-sim-stranger", state, state),
        now,
      }),
    ).rejects.toMatchObject({ status: 403 });
    const rows = await sql`select 1 from users where github_id = '1002'`;
    expect(rows).toHaveLength(0);
  });

  it("rejects a request without a valid session cookie", async () => {
    const request = new Request("http://localhost:3000/", {
      headers: { cookie: "sage_session=nope" },
    });
    await expect(requireSession({ sql, config, request, now })).rejects.toMatchObject({
      status: 401,
    });
  });

  it("hides test sign-in unless enabled", async () => {
    const request = new Request("http://localhost:3000/", { method: "POST" });
    await expect(
      testSignIn({ sql, config: { ...config, isTestSignInEnabled: false }, request, now }),
    ).rejects.toMatchObject({ status: 404 });
    const { cookies } = await testSignIn({ sql, config, request, now });
    expect(cookies[0]).toContain("sage_session=");
  });
});

describe("concurrent first sign-in", () => {
  it("creates the owner once when two sign-ins race", async () => {
    await sql`truncate users cascade`;
    const request = new Request("http://localhost:3000/", { method: "POST" });
    const results = await Promise.all([
      testSignIn({ sql, config, request, now }),
      testSignIn({ sql, config, request, now }),
      testSignIn({ sql, config, request, now }),
    ]);
    const owners = await Promise.all(
      results.map(({ cookies: [cookie = ""] }) =>
        requireSession({
          sql,
          config,
          request: new Request("http://localhost:3000/", {
            headers: { cookie: cookiePair(cookie) },
          }),
          now,
        }),
      ),
    );
    expect(new Set(owners.map(({ userId }) => userId)).size).toBe(1);
  });
});

describe("returning after sign-in", () => {
  const start = (query: string) =>
    new Request(`http://localhost:3000/api/v1/auth/github/start${query}`);
  const back = (cookie: string | undefined) =>
    new Request("http://localhost:3000/api/v1/auth/github/callback", {
      headers: cookie === undefined ? {} : { cookie },
    });

  it("returns to Settings → Data only for the allowlisted target", () => {
    const [cookie] = returnCookies(config, start("?return=settings-data"));
    expect(cookie).toMatch(/^sage_return=settings-data;.*HttpOnly/u);
    const { path, cookies } = returnPathOf(config, back(cookiePair(cookie ?? "")));
    expect(path).toBe("/settings#data");
    expect(cookies[0]).toMatch(/^sage_return=;/u);
  });

  it("ignores unknown targets, so the value cannot become an open redirect", () => {
    expect(returnCookies(config, start("?return=https://evil.example"))).toEqual([]);
    expect(returnCookies(config, start(""))).toEqual([]);
    expect(returnPathOf(config, back("sage_return=//evil.example")).path).toBe("/");
    expect(returnPathOf(config, back("sage_return=constructor")).path).toBe("/");
    expect(returnPathOf(config, back(undefined))).toEqual({ path: "/", cookies: [] });
  });
});
