import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Combobox } from "./combobox";
import { comboboxEntries } from "./combobox-options";

const options = [
  { value: "a", label: "Garden" },
  { value: "b", label: "Garage sale" },
  { value: "c", label: "Taxes" },
];
const createLabel = (query: string) => `Create project "${query}"`;
const noop = () => undefined;

describe("comboboxEntries", () => {
  it("keeps every option, in order, for an empty query and offers no create entry", () => {
    const entries = comboboxEntries({ options, query: "  ", createLabel });
    expect(entries.map(({ label }) => label)).toEqual(["Garden", "Garage sale", "Taxes"]);
  });
  it("matches anywhere in the label, ignoring case, and adds the create entry last", () => {
    const entries = comboboxEntries({ options, query: " GAR ", createLabel });
    expect(entries).toEqual([
      { kind: "option", value: "a", label: "Garden" },
      { kind: "option", value: "b", label: "Garage sale" },
      { kind: "create", value: "GAR", label: 'Create project "GAR"' },
    ]);
  });
  it("offers no create entry when a label equals the query", () => {
    const entries = comboboxEntries({ options, query: "taxes", createLabel });
    expect(entries).toEqual([{ kind: "option", value: "c", label: "Taxes" }]);
  });
  it("offers only the create entry when nothing matches, and nothing without a create label", () => {
    expect(comboboxEntries({ options, query: "Boat", createLabel })).toEqual([
      { kind: "create", value: "Boat", label: 'Create project "Boat"' },
    ]);
    expect(comboboxEntries({ options, query: "Boat" })).toEqual([]);
  });
});

describe("Combobox", () => {
  it("is a collapsed list combobox until it opens", () => {
    const html = renderToStaticMarkup(
      <Combobox id="p" label="Project" options={options} value={null} onSelect={noop} />,
    );
    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-autocomplete="list"');
    expect(html).not.toContain('role="listbox"');
  });
  it("inline, shows the list open with the first entry active and the chosen one selected", () => {
    const html = renderToStaticMarkup(
      <Combobox id="p" label="Project" options={options} value="b" onSelect={noop} isInline />,
    );
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('role="listbox"');
    expect(html.match(/role="option"/g)).toHaveLength(3);
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-activedescendant="[^"]+-0"/);
  });
});
