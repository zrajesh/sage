import { describe, expect, it } from "vitest";
import { classifyIntent, INTENTS, offersChatTools, type Intent } from "./intent";

const intentOf = (text: string, isDocumentChat = false): Intent =>
  classifyIntent(text, { isDocumentChat }).intent;

describe("intent classification (AGT-1)", () => {
  it.each<[string, Intent]>([
    ["What is the capital of Portugal?", "question"],
    ["Tell me a joke", "question"],
    ["Research the best practices for home composting", "research"],
    ["Compare Postgres and SQLite for a small app", "research"],
    ["Fix the failing tests in the sage repository", "engineering"],
    ["Why does this Python function return None?", "engineering"],
    ["Set up a project for the kitchen renovation", "project"],
    ["What are the milestones left?", "project"],
    ["Add a task to book the vet", "task"],
    ["Remind me to call the bank next Friday", "task"],
    ["Review the onboarding flow this weekend", "task"],
    ["Plan my week please", "planning"],
    ["Break this down into steps", "planning"],
    ["Send Maya the meeting notes", "external_action"],
    ["Book a table for two on Saturday", "external_action"],
    ["What do my notes say about the lease?", "knowledge"],
  ])("%s → %s", (text, intent) => {
    expect(intentOf(text)).toBe(intent);
  });

  it("puts an explicit task first, even when it mentions code or research", () => {
    expect(intentOf("Add a task to research flights to Lisbon")).toBe("task");
    expect(intentOf("Remind me to fix the bug tomorrow")).toBe("task");
  });

  it("treats a question ending in a timeframe as a question, not a task", () => {
    expect(intentOf("What is on today?")).toBe("question");
    expect(intentOf("Is it going to rain tomorrow")).toBe("question");
  });

  it("reads plain messages in a document chat as knowledge questions", () => {
    expect(intentOf("Summarize it", true)).toBe("knowledge");
    expect(intentOf("Add a task to sign it", true)).toBe("task");
  });

  it("always returns one of the eight intents, also for empty or odd input", () => {
    for (const text of ["", "   ", "?!", "🙂", "x".repeat(8000)]) {
      expect(INTENTS).toContain(intentOf(text));
    }
  });

  it("marks multi-step requests as complex and short ones as simple (AGT-3)", () => {
    const complex = classifyIntent(
      "Plan the move to the new flat: first book movers, then change the address everywhere",
    );
    expect(complex).toEqual({ intent: "planning", isComplex: true });
    expect(classifyIntent("Plan my week please").isComplex).toBe(false);
    expect(classifyIntent("What is the capital of Portugal?").isComplex).toBe(false);
    expect(classifyIntent("Add a task to book the vet").isComplex).toBe(false);
  });

  it("offers the chat tools except where another path answers", () => {
    const without = INTENTS.filter((intent) => !offersChatTools(intent));
    expect(without).toEqual(["research", "engineering", "knowledge"]);
  });
});
