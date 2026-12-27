import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Tooltip } from "./tooltip";

describe("Tooltip", () => {
  it("renders only the trigger when off", () => {
    const html = renderToStaticMarkup(
      <Tooltip text="Tasks" isEnabled={false}>
        {(describedBy) => (
          <button type="button" aria-describedby={describedBy}>
            Tasks
          </button>
        )}
      </Tooltip>,
    );
    expect(html).toBe('<button type="button">Tasks</button>');
  });
  it("starts hidden; a repeated name is hidden from assistive technology", () => {
    const html = renderToStaticMarkup(
      <Tooltip text="Tasks" isNameRepeat>
        {(describedBy) => (
          <button type="button" aria-describedby={describedBy}>
            Tasks
          </button>
        )}
      </Tooltip>,
    );
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("hidden");
    expect(html).not.toContain("aria-describedby");
    expect(html).not.toContain('role="tooltip"');
  });
  it("otherwise describes its trigger", () => {
    const html = renderToStaticMarkup(
      <Tooltip text="⌘ Enter">
        {(describedBy) => (
          <button type="button" aria-describedby={describedBy}>
            Send
          </button>
        )}
      </Tooltip>,
    );
    const id = /aria-describedby="([^"]+)"/u.exec(html)?.[1];
    expect(id).toBeDefined();
    expect(html).toContain(`id="${id ?? ""}" role="tooltip"`);
  });
});
