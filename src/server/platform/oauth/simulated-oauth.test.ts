import { describe, expect, it } from "vitest";
import { ProviderError } from "../errors";
import { pkceChallengeOf } from "./pkce";
import { createSimulatedOAuth } from "./simulated-oauth";

const NOW = new Date("2026-12-05T10:00:00Z");
const SCOPES = ["first.read", "second.read"];
const redirectUri = "https://sage.example/api/v1/integrations/google/callback";
const verifier = "a-verifier-of-at-least-forty-three-characters-xyz";
const codeChallenge = pkceChallengeOf(verifier);

async function connected(code = "sim-ok") {
  const oauth = createSimulatedOAuth("google", SCOPES);
  const grant = await oauth.exchangeCode({ code, redirectUri, codeVerifier: "v", now: NOW });
  return { oauth, grant };
}

async function failure(promise: Promise<unknown>): Promise<ProviderError | undefined> {
  const error: unknown = await promise.catch((caught: unknown) => caught);
  return error instanceof ProviderError ? error : undefined;
}

describe("simulated integration OAuth", () => {
  it("sends the browser straight back to the callback with the state and a code", () => {
    const oauth = createSimulatedOAuth("github", SCOPES);
    const url = new URL(
      oauth.authorizationUrl({ state: "s1", redirectUri, scopes: SCOPES, codeChallenge }),
    );
    const { origin, pathname, searchParams } = url;
    expect(origin + pathname).toBe(redirectUri);
    expect(searchParams.get("state")).toBe("s1");
    expect(searchParams.get("code")).toBe(`sim-ok.${codeChallenge}`);
  });

  it("grants all requested scopes, or only the first for a partial consent", async () => {
    expect((await connected()).grant.scopes).toEqual(SCOPES);
    expect((await connected("sim-partial")).grant.scopes).toEqual(["first.read"]);
    const { tokens, account } = (await connected()).grant;
    expect(tokens.expiresAt).toBe("2026-12-05T11:00:00.000Z");
    expect(account.label).toBe("owner@example.test");
  });

  it("refuses an unknown code as denied", async () => {
    const oauth = createSimulatedOAuth("google", SCOPES);
    const error = await failure(
      oauth.exchangeCode({ code: "forged", redirectUri, codeVerifier: verifier, now: NOW }),
    );
    expect(error).toMatchObject({ code: "denied", isRetryable: false });
  });

  it("refreshes until the grant is revoked at the provider", async () => {
    const { oauth, grant } = await connected();
    const { refreshToken = "", accessToken } = grant.tokens;
    const next = await oauth.refresh({ refreshToken, now: NOW });
    expect(next.accessToken).not.toBe(accessToken);
    await expect(oauth.checkAccess(next.accessToken)).resolves.toBeUndefined();
    oauth.revokeAll();
    const { refreshToken: rotated = "" } = next;
    expect(await failure(oauth.refresh({ refreshToken: rotated, now: NOW }))).toMatchObject({
      code: "revoked",
    });
    expect(await failure(oauth.checkAccess(next.accessToken))).toMatchObject({ code: "revoked" });
  });

  it("accepts each refresh token once, like a rotating provider", async () => {
    const { oauth, grant } = await connected();
    const { refreshToken = "" } = grant.tokens;
    await oauth.refresh({ refreshToken, now: NOW });
    expect(await failure(oauth.refresh({ refreshToken, now: NOW }))).toMatchObject({
      code: "revoked",
    });
  });

  it("reports an outage as retryable and records revocations", async () => {
    const { oauth, grant } = await connected();
    oauth.setOutage(true);
    expect(await failure(oauth.checkAccess(grant.tokens.accessToken))).toMatchObject({
      isRetryable: true,
    });
    oauth.setOutage(false);
    await oauth.revoke(grant.tokens.accessToken);
    expect(oauth.revokedTokens).toEqual([grant.tokens.accessToken]);
    expect(await failure(oauth.checkAccess(grant.tokens.accessToken))).toMatchObject({
      code: "revoked",
    });
  });
});

describe("simulated integration OAuth with PKCE", () => {
  it("exchanges an issued code once, and only with the verifier of its challenge", async () => {
    const oauth = createSimulatedOAuth("github", SCOPES);
    const codeOf = () =>
      new URL(
        oauth.authorizationUrl({ state: "s1", redirectUri, scopes: SCOPES, codeChallenge }),
      ).searchParams.get("code") ?? "";
    const exchange = (code: string, codeVerifier: string) =>
      oauth.exchangeCode({ code, redirectUri, codeVerifier, now: NOW });

    const issued = codeOf();
    expect(await failure(exchange(issued, "an-attacker-guess"))).toMatchObject({
      code: "denied",
      isRetryable: false,
    });
    expect(await failure(exchange(issued, verifier))).toMatchObject({ code: "denied" });

    const next = createSimulatedOAuth("github", SCOPES);
    const fresh = new URL(
      next.authorizationUrl({ state: "s2", redirectUri, scopes: SCOPES, codeChallenge }),
    ).searchParams.get("code");
    const grant = await next.exchangeCode({
      code: fresh ?? "",
      redirectUri,
      codeVerifier: verifier,
      now: NOW,
    });
    expect(grant.scopes).toEqual(SCOPES);
    expect(
      await failure(
        next.exchangeCode({ code: fresh ?? "", redirectUri, codeVerifier: verifier, now: NOW }),
      ),
    ).toMatchObject({ code: "denied" });
  });
});
