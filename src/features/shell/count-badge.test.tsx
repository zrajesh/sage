import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CountBadge } from "./count-badge";

const render = (count: number) =>
  renderToStaticMarkup(<CountBadge count={count} words="due today" place="row" />);

describe("CountBadge", () => {
  it("shows nothing for zero", () => {
    expect(render(0)).toBe("");
  });
  it("shows the number to the eye and the meaning to screen readers", () => {
    const html = render(3);
    expect(html).toContain('<span aria-hidden="true">3</span>');
    expect(html).toContain('<span class="sr-only">, 3 due today</span>');
    // The first count shown does not pulse: only a rise while shown does.
    expect(html).not.toContain("animate-badge-pulse");
  });
  it("caps the shown number at 99+ but reads the real count", () => {
    const html = render(120);
    expect(html).toContain(">99+</span>");
    expect(html).toContain(", 120 due today");
  });
});
