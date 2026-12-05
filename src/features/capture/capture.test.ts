import { afterEach, describe, expect, it, vi } from "vitest";
import { CAPTURE_KEY, newCapture, parseQueue, readQueue, sharedText, writeQueue } from "./queue";
import { noteFileName, sendCapture } from "./send";

const PROJECT = "7b0c7c3e-6a3f-4a51-9d5e-0b7f6a1d2c3e";
const COLLECTION = "2f1d9a4b-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const OWNER = "0b8e7a52-3c1d-4f6e-9a2b-1c3d5e7f9a0b";
const OTHER = "5d2c1b0a-9e8f-4a7b-8c6d-3e2f1a0b9c8d";

/** A stand-in window with working storage and events. */
function fakeWindow(): Map<string, string> {
  const stored = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    },
    dispatchEvent: () => true,
  });
  return stored;
}

type Call = { url: string; init: RequestInit | undefined };

function fakeFetch(answer: (url: string) => Response | Error): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const result = answer(url);
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  });
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("capture queue", () => {
  it("keeps the owner's valid entries and drops broken ones and ones without an owner", () => {
    const valid = newCapture({
      ownerId: OWNER,
      kind: "task",
      text: "  call the plumber ",
      projectId: null,
    });
    const raw = JSON.stringify([valid, { text: "old note" }, { kind: "task" }, 42, { text: "" }]);
    const items = parseQueue(raw, OWNER);
    expect(items).toEqual([{ ...valid, text: "call the plumber" }]);
  });

  it("never shows one owner's captures to another, and keeps them when the other writes", () => {
    const stored = fakeWindow();
    const mine = newCapture({ ownerId: OWNER, kind: "note", text: "mine", projectId: null });
    const theirs = newCapture({ ownerId: OTHER, kind: "task", text: "theirs", projectId: null });
    expect(writeQueue(OWNER, [mine])).toBe(true);
    expect(writeQueue(OTHER, [theirs])).toBe(true);
    expect(readQueue(OWNER)).toEqual([mine]);
    expect(readQueue(OTHER)).toEqual([theirs]);
    expect(writeQueue(OWNER, [])).toBe(true);
    expect(readQueue(OTHER)).toEqual([theirs]);
    expect(writeQueue(OTHER, [])).toBe(true);
    expect(stored.has(CAPTURE_KEY)).toBe(false);
  });

  it("reads nothing from missing, malformed or non-array storage", () => {
    expect(parseQueue(null, OWNER)).toEqual([]);
    expect(parseQueue("{not json", OWNER)).toEqual([]);
    expect(parseQueue('{"a":1}', OWNER)).toEqual([]);
  });

  it("joins shared title, text and link without repeats", () => {
    expect(sharedText(["Article", "Read this https://x.test/a", "https://x.test/a"])).toBe(
      "Article\nRead this https://x.test/a",
    );
    expect(sharedText([undefined, " hello ", "hello"])).toBe("hello");
    expect(sharedText([undefined, undefined, undefined])).toBe("");
  });
});

describe("note file names", () => {
  it("uses the first line without characters a file name cannot hold", () => {
    expect(noteFileName('Buy: milk / "eggs"\nsecond line')).toBe("Buy milk eggs.txt");
    expect(noteFileName("   ")).toBe("Note.txt");
    expect(noteFileName("x".repeat(200))).toBe(`${"x".repeat(60)}.txt`);
  });
});

describe("sending a capture", () => {
  it("sends a task with its capture id as the Idempotency-Key and links to it", async () => {
    const calls = fakeFetch(() => Response.json({ id: "abc" }, { status: 201 }));
    const item = newCapture({
      ownerId: OWNER,
      kind: "task",
      text: "Title line\nmore detail",
      projectId: PROJECT,
    });
    expect(await sendCapture(item)).toEqual({ kind: "sent", href: "/tasks/abc" });
    const [{ url, init } = { url: "", init: undefined }] = calls;
    const { headers, body } = init ?? {};
    expect(url).toBe("/api/v1/tasks");
    expect(new Headers(headers).get("idempotency-key")).toBe(item.id);
    expect(typeof body === "string" ? JSON.parse(body) : undefined).toEqual({
      title: "Title line",
      description: "Title line\nmore detail",
      projectId: PROJECT,
    });
  });

  it("files a note in the project's collection as a text document", async () => {
    const calls = fakeFetch((url) =>
      url.endsWith("/collection")
        ? Response.json({ id: COLLECTION, name: "P", documentCount: 0, createdAt: "x" })
        : Response.json({ outcome: "duplicate" }, { status: 200 }),
    );
    const item = newCapture({
      ownerId: OWNER,
      kind: "note",
      text: "remember the gate code",
      projectId: PROJECT,
    });
    expect(await sendCapture(item)).toEqual({ kind: "sent", href: "/knowledge" });
    expect(calls.map(({ url }) => url)).toEqual([
      `/api/v1/projects/${PROJECT}/collection`,
      "/api/v1/knowledge/documents",
    ]);
    const form = calls[1]?.init?.body;
    if (!(form instanceof FormData)) throw new Error("expected a form");
    const file = form.get("file");
    if (!(file instanceof File)) throw new Error("expected a file");
    expect(await file.text()).toBe("remember the gate code");
    expect(file.type).toBe("text/plain");
    expect(form.get("collectionId")).toBe(COLLECTION);
  });

  it("asks to retry when offline, signed out, busy or failing, and reports a refusal", async () => {
    const note = newCapture({ ownerId: OWNER, kind: "note", text: "n", projectId: null });
    fakeFetch(() => new TypeError("offline"));
    expect(await sendCapture(note)).toEqual({ kind: "retry" });
    for (const status of [401, 409, 429, 503]) {
      fakeFetch(() => Response.json({}, { status }));
      expect(await sendCapture(note)).toEqual({ kind: "retry" });
    }
    fakeFetch(() =>
      Response.json({ error: { code: "invalid_input", message: "Too long." } }, { status: 400 }),
    );
    expect(await sendCapture(note)).toEqual({ kind: "refused", message: "Too long." });
  });
});
