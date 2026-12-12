import { describe, expect, it } from "vitest";
import { simulatedSummaryReply } from "./simulated-summary";

const system = "You summarize the earlier part of a chat between the owner and Sage.\nMore rules.";

describe("simulatedSummaryReply", () => {
  it("lists the owner's messages after the previous summary", () => {
    const user = [
      "Previous summary:\n<summary>\nThe owner said: plan a trip\n</summary>",
      '<messages>\n<message from="owner">\nBook   the train\n</message>',
      '<message from="sage">\nDone.\n</message>\n</messages>',
    ].join("\n\n");
    const reply = simulatedSummaryReply({
      tier: "light",
      dataClass: "personal",
      maxOutputTokens: 500,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    });
    expect(reply).toBe("The owner said: plan a trip\nThe owner said: Book the train");
  });

  it("answers nothing for other prompts", () => {
    const reply = simulatedSummaryReply({
      tier: "light",
      dataClass: "personal",
      maxOutputTokens: 500,
      messages: [
        { role: "system", content: "You are Sage." },
        { role: "user", content: "Hello" },
      ],
    });
    expect(reply).toBeUndefined();
  });
});
