import { describe, expect, it } from "vitest";
import { createSimulatedEmail } from "./simulated-email";

describe("simulated email", () => {
  it("records sent messages instead of delivering them", async () => {
    const provider = createSimulatedEmail();
    const { messageId } = await provider.send({
      to: "owner@example.test",
      subject: "Hi",
      text: "Body",
    });
    expect(messageId).toBe("sim-1");
    expect(provider.outbox).toEqual([{ to: "owner@example.test", subject: "Hi", text: "Body" }]);
  });
});
