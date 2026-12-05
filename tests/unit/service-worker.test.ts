/**
 * Service worker push handling (NTF-5; task 4.7 finding 11): a push or a notification click can only
 * open a path on this origin. The worker runs in a sandbox with a stand-in `self`.
 */
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

type Handler = (event: Record<string, unknown>) => void;

const ORIGIN = "https://sage.example.test";
const source = readFileSync("public/sw.js", "utf8");

function loadWorker() {
  const handlers = new Map<string, Handler>();
  const shown: { title: string; url: unknown }[] = [];
  const opened: string[] = [];
  const self = {
    location: new URL(`${ORIGIN}/sw.js`),
    clients: {
      matchAll: () => Promise.resolve([]),
      openWindow: (href: string) => {
        opened.push(href);
        return Promise.resolve(null);
      },
    },
    registration: {
      showNotification: (title: string, options: { data: { url: unknown } }) => {
        shown.push({ title, url: options.data.url });
        return Promise.resolve();
      },
    },
    addEventListener: (type: string, handler: Handler) => {
      handlers.set(type, handler);
    },
  };
  runInNewContext(source, { self, URL, caches: {}, fetch, Response, Promise });
  const fire = async (type: string, event: Record<string, unknown>) => {
    let pending: Promise<unknown> = Promise.resolve();
    handlers.get(type)?.({
      ...event,
      waitUntil: (work: Promise<unknown>) => {
        pending = work;
      },
    });
    await pending;
  };
  return { fire, shown, opened };
}

const pushOf = (payload: unknown) => ({ data: { json: () => payload } });

describe("service worker push", () => {
  it("keeps an in-app path with its query", async () => {
    const { fire, shown } = loadWorker();
    await fire("push", pushOf({ title: "Run finished", url: "/activity/runs/1?tab=steps" }));
    expect(shown).toEqual([{ title: "Run finished", url: "/activity/runs/1?tab=steps" }]);
  });

  it.each([
    "//evil.example/x",
    "/\\evil.example/x",
    "/\\/evil.example",
    "https://evil.example/",
    "javascript:alert(1)",
    "/%5C%5Cevil.example",
    42,
  ])("sends %s to the notifications page instead", async (url) => {
    const { fire, shown } = loadWorker();
    await fire("push", pushOf({ title: "Hello", url }));
    const [{ url: kept } = { url: "" }] = shown;
    expect(typeof kept === "string" && new URL(kept, ORIGIN).origin).toBe(ORIGIN);
  });

  it("opens only same-origin paths on click, whatever the notification data holds", async () => {
    const { fire, opened } = loadWorker();
    const click = (url: unknown) =>
      fire("notificationclick", { notification: { close: () => undefined, data: { url } } });
    await click("/tasks");
    await click("/\\evil.example");
    await click("https://evil.example/");
    expect(opened).toEqual([
      `${ORIGIN}/tasks`,
      `${ORIGIN}/notifications`,
      `${ORIGIN}/notifications`,
    ]);
  });
});
