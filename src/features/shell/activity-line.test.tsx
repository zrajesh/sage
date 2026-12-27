import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ActivityLine } from "./activity-line";

describe("ActivityLine", () => {
  it("names how many runs work and opens a popover on wide screens", () => {
    const html = renderToStaticMarkup(<ActivityLine count={2} isWide />);
    expect(html).toContain('aria-label="Running work, 2 working"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('href="/activity"');
  });

  it("leads to Activity on phones, where a popover has no room", () => {
    const html = renderToStaticMarkup(<ActivityLine count={1} isWide={false} />);
    expect(html).toContain('href="/activity"');
    expect(html).toContain('aria-label="Running work, 1 working"');
    expect(html).not.toContain("aria-expanded");
  });

  it("sweeps the line, and holds it still with reduced motion", () => {
    const html = renderToStaticMarkup(<ActivityLine count={1} isWide />);
    expect(html).toContain("animate-activity-sweep");
    expect(html).toContain("motion-reduce:animate-none");
    expect(html).toMatch(/aria-hidden="true"[^>]*data-testid="activity-line"/u);
  });
});
