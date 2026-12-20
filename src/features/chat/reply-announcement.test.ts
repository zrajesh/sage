import { describe, expect, it } from "vitest";
import { replyAnnouncement } from "./reply-announcement";

describe("replyAnnouncement", () => {
  it("says when Sage starts and finishes a reply", () => {
    expect(replyAnnouncement("idle", "streaming")).toBe("Sage is replying");
    expect(replyAnnouncement("streaming", "idle")).toBe("Reply complete");
    expect(replyAnnouncement("stopped", "streaming")).toBe("Sage is replying");
  });

  it("never repeats itself while the same phase continues", () => {
    expect(replyAnnouncement("streaming", "streaming")).toBeNull();
    expect(replyAnnouncement("idle", "idle")).toBeNull();
  });

  it("reports a dropped stream and its recovery", () => {
    expect(replyAnnouncement("streaming", "reconnecting")).toBe("Reconnecting");
    expect(replyAnnouncement("reconnecting", "idle")).toBe("Reply complete");
    expect(replyAnnouncement("reconnecting", "streaming")).toBeNull();
  });

  it("reports a stop and leaves failures to their alerts", () => {
    expect(replyAnnouncement("streaming", "stopped")).toBe("Reply stopped");
    expect(replyAnnouncement("streaming", "failed")).toBe("");
    expect(replyAnnouncement("streaming", "quota")).toBe("");
  });

  it("stays quiet when the chat settles without a reply in progress", () => {
    expect(replyAnnouncement("failed", "idle")).toBeNull();
    expect(replyAnnouncement("stopped", "idle")).toBeNull();
  });
});
