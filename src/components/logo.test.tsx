import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Logo } from "./logo";

describe("Logo", () => {
  it("is hidden from assistive technology when decorative", () => {
    expect(renderToStaticMarkup(<Logo />)).toContain('aria-hidden="true"');
  });

  it("exposes an image role and label when it stands alone", () => {
    const html = renderToStaticMarkup(<Logo label="Sage" />);
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Sage"');
  });

  it("renders at the requested size", () => {
    expect(renderToStaticMarkup(<Logo size={40} />)).toContain('width="40"');
  });
});
