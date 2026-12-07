import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { evaluationNoticeOf } from "@/contracts/monitoring";
import { SmokeRunForm, SmokeRunNotice, smokeCostText } from "./smoke-run-form";

const cost = { cases: 12, routes: 3, requests: 54, tokens: null };

describe("Run smoke evaluation", () => {
  it("states the quota it uses, with tokens once they are known", () => {
    expect(smokeCostText(cost)).toBe(
      "Uses about 54 requests of today's quota (12 cases on 3 routes).",
    );
    expect(smokeCostText({ ...cost, routes: 1, tokens: 12_400 })).toBe(
      "Uses about 54 requests and 12.4K tokens of today's quota (12 cases on 1 route).",
    );
  });

  it("is a plain form posting to the evaluations endpoint", () => {
    const html = renderToStaticMarkup(<SmokeRunForm cost={cost} isRunning={false} />);
    expect(html).toContain('method="post"');
    expect(html).toContain('action="/api/v1/monitoring/evaluations"');
    expect(html).toContain('type="submit"');
    expect(html).not.toContain("disabled");
  });

  it("is disabled and says so while an evaluation runs", () => {
    const html = renderToStaticMarkup(<SmokeRunForm cost={cost} isRunning />);
    expect(html).toContain("disabled");
    expect(html).toContain("An evaluation is running now.");
  });

  it("reads only known notices from the address and words each one", () => {
    expect(evaluationNoticeOf("queued")).toBe("queued");
    expect(evaluationNoticeOf(["queued"])).toBeNull();
    expect(evaluationNoticeOf("<script>")).toBeNull();
    expect(evaluationNoticeOf(undefined)).toBeNull();
    expect(renderToStaticMarkup(<SmokeRunNotice notice="queued" />)).toContain('role="status"');
    expect(renderToStaticMarkup(<SmokeRunNotice notice="running" />)).toContain("already running");
    expect(renderToStaticMarkup(<SmokeRunNotice notice="limited" />)).toContain('role="alert"');
  });
});
