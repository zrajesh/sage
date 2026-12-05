import { describe, expect, it } from "vitest";
import { ProviderError } from "../errors";
import { createSimulatedGmailApi, HOSTILE_THREAD_ID } from "./simulated-gmail";

const NOW = new Date("2026-03-10T08:00:00Z");
const token = "sim-google-access-1-1";

describe("simulated Gmail", () => {
  it("refuses tokens it did not issue", async () => {
    const api = createSimulatedGmailApi(NOW);
    await expect(api.getProfile({ token: "other" })).rejects.toBeInstanceOf(ProviderError);
  });

  it("searches by sender, label and age, newest first", async () => {
    const api = createSimulatedGmailApi(NOW);
    const unread = await api.searchMessages({ token, query: "is:unread in:inbox", limit: 10 });
    expect(unread.map(({ threadId }) => threadId)).toEqual([HOSTILE_THREAD_ID, "thread-kickoff"]);
    const recent = await api.searchMessages({ token, query: "newer_than:14d", limit: 50 });
    expect(recent.some(({ threadId }) => threadId === "thread-old")).toBe(false);
    const fromLee = await api.searchMessages({ token, query: "from:lee invoice", limit: 10 });
    expect(fromLee).toHaveLength(1);
  });

  it("adds sent mail to the thread it answers and refuses unknown threads", async () => {
    const api = createSimulatedGmailApi(NOW);
    const mail = { to: ["dana@example.test"], subject: "Re: Kickoff", body: "Yes." };
    const sent = await api.sendMessage({ token, mail: { ...mail, threadId: "thread-kickoff" } });
    expect(sent.threadId).toBe("thread-kickoff");
    const thread = await api.getThread({ token, id: "thread-kickoff" });
    expect(thread.messages.at(-1)?.body).toBe("Yes.");
    await expect(
      api.sendMessage({ token, mail: { ...mail, threadId: "thread-missing" } }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
