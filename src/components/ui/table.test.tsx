import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  Cell,
  HeaderCell,
  LoadingRows,
  nextSortDirection,
  Row,
  SortableHeader,
  Table,
} from "./table";

describe("Table", () => {
  it("is a labelled, focusable region with a caption", () => {
    const html = renderToStaticMarkup(
      <Table caption="Runs" head={<HeaderCell>Run</HeaderCell>}>
        <Row>
          <Cell>One</Cell>
        </Row>
      </Table>,
    );
    expect(html).toContain('role="region" aria-label="Runs" tabindex="0"');
    expect(html).toContain('<caption class="sr-only">Runs</caption>');
    expect(html).toContain('scope="col"');
    expect(html).not.toContain("sticky");
  });
  it("keeps the header on top only when the body scrolls", () => {
    const html = renderToStaticMarkup(
      <Table caption="Runs" maxHeightClass="max-h-96" head={<HeaderCell label="Actions" />}>
        <LoadingRows columns={2} rows={1} />
      </Table>,
    );
    expect(html).toContain("max-h-96");
    expect(html).toContain("sticky");
    expect(html).toContain('<span class="sr-only">Actions</span>');
    expect(html.match(/<td /g)).toHaveLength(2);
    expect(html).toContain('aria-hidden="true"');
  });
  it("right-aligns numbers with tabular figures", () => {
    const html = renderToStaticMarkup(<Cell align="end">12</Cell>);
    expect(html).toContain("text-right tabular-nums");
  });
});

describe("SortableHeader", () => {
  it("states its order and shows an arrow", () => {
    const html = renderToStaticMarkup(
      <SortableHeader direction="descending" onSort={() => undefined}>
        Tokens
      </SortableHeader>,
    );
    expect(html).toContain('aria-sort="descending"');
    expect(html).toContain("<button");
    expect(html).toContain("↓");
  });
  it("moves from none to ascending and then toggles", () => {
    expect(nextSortDirection("none")).toBe("ascending");
    expect(nextSortDirection("ascending")).toBe("descending");
    expect(nextSortDirection("descending")).toBe("ascending");
  });
});
