import { describe, expect, it } from "vitest";
import { ProviderError, ProviderTimeoutError, RateLimitError } from "../errors";
import { createSimulatedModel } from "./simulated-model";
import type { ModelRequest, ModelStreamEvent } from "./types";

const request: ModelRequest = {
  tier: "standard",
  dataClass: "personal",
  messages: [{ role: "user", content: "plan my week" }],
  maxOutputTokens: 100,
};

async function collect(source: AsyncIterable<ModelStreamEvent>): Promise<ModelStreamEvent[]> {
  const events: ModelStreamEvent[] = [];
  for await (const event of source) {
    events.push(event);
  }
  return events;
}

describe("simulated model", () => {
  it("echoes the last user message when no script is set", async () => {
    const { text, finishReason } = await createSimulatedModel().generate(request);
    expect(text).toBe("Simulated reply to: plan my week");
    expect(finishReason).toBe("stop");
  });

  it("plays scripted steps in order and then falls back to the echo", async () => {
    const model = createSimulatedModel({ script: [{ kind: "text", text: "first" }] });
    expect((await model.generate(request)).text).toBe("first");
    expect((await model.generate(request)).text).toContain("Simulated reply");
  });

  it("returns scripted tool calls with the tool_calls finish reason", async () => {
    const call = { id: "c1", name: "tasks.create", arguments: { title: "Write" } };
    const model = createSimulatedModel({ script: [{ kind: "tool_calls", calls: [call] }] });
    const { toolCalls, finishReason } = await model.generate(request);
    expect(toolCalls).toEqual([call]);
    expect(finishReason).toBe("tool_calls");
  });

  it("injects a rate limit with a retry-after", async () => {
    const model = createSimulatedModel({ script: [{ kind: "rate_limit", retryAfterSeconds: 42 }] });
    await expect(model.generate(request)).rejects.toMatchObject({
      code: "rate_limited",
      retryAfterSeconds: 42,
    });
    await expect(
      createSimulatedModel({ script: [{ kind: "rate_limit", retryAfterSeconds: 1 }] }).generate(
        request,
      ),
    ).rejects.toBeInstanceOf(RateLimitError);
  });

  it("injects timeouts and permanent errors with the right classification", async () => {
    const timeout = createSimulatedModel({ script: [{ kind: "timeout" }] });
    await expect(timeout.generate(request)).rejects.toBeInstanceOf(ProviderTimeoutError);
    const broken = createSimulatedModel({ script: [{ kind: "error", message: "boom" }] });
    await expect(broken.generate(request)).rejects.toMatchObject({ isRetryable: false });
  });

  it("never accepts secret data", async () => {
    const attempt = createSimulatedModel().generate({ ...request, dataClass: "secret" });
    await expect(attempt).rejects.toBeInstanceOf(ProviderError);
    await expect(attempt).rejects.toMatchObject({ code: "secret_rejected" });
  });

  it("truncates output past the token limit and reports length", async () => {
    const model = createSimulatedModel({ script: [{ kind: "text", text: "x".repeat(1000) }] });
    const { finishReason, text } = await model.generate({ ...request, maxOutputTokens: 10 });
    expect(finishReason).toBe("length");
    expect(text).toHaveLength(40);
  });

  it("streams text in chunks that rejoin to the full reply, then a done event", async () => {
    const model = createSimulatedModel({
      script: [{ kind: "text", text: "one two three four five" }],
    });
    const events = await collect(model.stream(request));
    const text = events
      .flatMap((event) => {
        const { type } = event;
        return type === "text" ? [event.delta] : [];
      })
      .join("");
    expect(text).toBe("one two three four five");
    expect(events.at(-1)?.type).toBe("done");
  });

  it("raises injected failures from the stream", async () => {
    const model = createSimulatedModel({ script: [{ kind: "timeout" }] });
    await expect(collect(model.stream(request))).rejects.toBeInstanceOf(ProviderTimeoutError);
  });
});

describe("simulated model with document passages", () => {
  it("quotes and cites the first supplied passage", async () => {
    const withPassage: ModelRequest = {
      ...request,
      messages: [
        {
          role: "system",
          content:
            '<knowledge>\n<passage id="S1" document="Notes">\n## Basil\n\nBasil likes sun.\nmore\n</passage>',
        },
        ...request.messages,
      ],
    };
    const { text } = await createSimulatedModel().generate(withPassage);
    expect(text).toBe(
      "Simulated reply to: plan my week\n\nFrom your documents: Basil likes sun. [S1]",
    );
  });
});
