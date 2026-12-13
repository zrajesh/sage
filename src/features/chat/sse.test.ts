import { describe, expect, it } from "vitest";
import { parseFrames } from "./sse";

describe("parseFrames", () => {
  it("returns complete events and keeps the unfinished part", () => {
    const text =
      'event: delta\ndata: {"type":"delta","text":"Hi"}\n\nevent: done\ndata: {"type":"do';
    const { events, rest } = parseFrames(text);
    expect(events).toEqual([{ type: "delta", text: "Hi" }]);
    expect(rest).toContain('"type":"do');
  });

  it("skips malformed and unknown frames", () => {
    const { events } = parseFrames(
      'data: not json\n\ndata: {"type":"other"}\n\ndata: {"type":"done","id":"a","citations":[],"tools":[],"usage":null}\n\n',
    );
    expect(events).toEqual([
      { type: "done", id: "a", citations: [], tools: [], plan: null, usage: null },
    ]);
  });
});
