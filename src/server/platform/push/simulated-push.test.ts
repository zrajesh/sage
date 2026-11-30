import { describe, expect, it } from "vitest";
import { createSimulatedPush } from "./simulated-push";

const keys = { p256dh: "key", auth: "secret" };

describe("simulated push", () => {
  it("records each message with its endpoint", async () => {
    const push = createSimulatedPush();
    const result = await push.send(
      { endpoint: "https://push.example/a", ...keys },
      { title: "Sage test notification", url: "/notifications" },
    );
    expect(result).toBe("sent");
    expect(push.sent).toEqual([
      {
        endpoint: "https://push.example/a",
        message: { title: "Sage test notification", url: "/notifications" },
      },
    ]);
  });

  it("answers gone for a dropped subscription and records nothing", async () => {
    const push = createSimulatedPush();
    const result = await push.send(
      { endpoint: "https://push.example/gone/b", ...keys },
      { title: "t", url: "/" },
    );
    expect(result).toBe("gone");
    expect(push.sent).toHaveLength(0);
  });

  it("offers one stable P-256 public key a browser can subscribe with", () => {
    const { publicKey } = createSimulatedPush();
    const point = Buffer.from(publicKey, "base64url");
    expect(point).toHaveLength(65);
    expect(point[0]).toBe(4);
    expect(createSimulatedPush().publicKey).toBe(publicKey);
  });
});
