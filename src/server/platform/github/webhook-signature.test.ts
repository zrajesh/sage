import { describe, expect, it } from "vitest";
import { isValidWebhookSignature, signWebhookBody } from "./webhook-signature";

const secret = "synthetic-webhook-secret";
const body = '{"action":"opened"}';

describe("webhook signature", () => {
  it("accepts the body signed with the secret", () => {
    const signature = signWebhookBody(secret, body);
    expect(isValidWebhookSignature({ secret, body, signature })).toBe(true);
  });

  it.each([
    ["missing", null],
    ["without prefix", signWebhookBody(secret, body).slice(7)],
    ["sha1", `sha1=${"a".repeat(40)}`],
    ["not hex", `sha256=${"z".repeat(64)}`],
    ["short", "sha256=abcd"],
    ["other secret", signWebhookBody("other-secret", body)],
    ["other body", signWebhookBody(secret, `${body} `)],
  ])("refuses a %s signature", (_label, signature) => {
    expect(isValidWebhookSignature({ secret, body, signature })).toBe(false);
  });

  it("refuses everything when no secret is configured", () => {
    const signature = signWebhookBody("", body);
    expect(isValidWebhookSignature({ secret: "", body, signature })).toBe(false);
  });
});
