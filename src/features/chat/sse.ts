/**
 * Server-sent event parsing for the chat stream. Public: readChatEvents(response).
 * Every frame is validated; unknown or malformed frames are skipped, never trusted.
 */
import { chatEventSchema, type ChatStreamEvent } from "@/contracts/chat";

function eventOf(frame: string): ChatStreamEvent | undefined {
  const dataLine = frame.split("\n").find((line) => line.startsWith("data: "));
  if (dataLine === undefined) {
    return undefined;
  }
  try {
    const { success, data } = chatEventSchema.safeParse(JSON.parse(dataLine.slice(6)));
    return success ? data : undefined;
  } catch {
    return undefined;
  }
}

/** Splits a text buffer into complete frames and the unfinished remainder. */
export function splitFrames(buffer: string): { frames: string[]; rest: string } {
  const parts = buffer.split("\n\n");
  const rest = parts.pop() ?? "";
  return { frames: parts, rest };
}

export function parseFrames(buffer: string): { events: ChatStreamEvent[]; rest: string } {
  const { frames, rest } = splitFrames(buffer);
  const events = frames.flatMap((frame) => {
    const event = eventOf(frame);
    return event === undefined ? [] : [event];
  });
  return { events, rest };
}

export async function* readChatEvents(response: Response): AsyncGenerator<ChatStreamEvent, void> {
  const { body } = response;
  if (body === null) {
    return;
  }
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      return;
    }
    buffer += value;
    const { events, rest } = parseFrames(buffer);
    buffer = rest;
    yield* events;
  }
}
