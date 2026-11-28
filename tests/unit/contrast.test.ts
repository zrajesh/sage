import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "../helpers/color";

type Theme = "light" | "dark";
const css = readFileSync("src/app/tokens.css", "utf8");
const LIGHT_DARK = /--([a-z0-9-]+):\s*light-dark\(\s*(oklch\([^)]*\))\s*,\s*(oklch\([^)]*\))\s*\)/g;

const lightTokens: Record<string, string> = {};
const darkTokens: Record<string, string> = {};
for (const [, name = "", light = "", dark = ""] of css.matchAll(LIGHT_DARK)) {
  lightTokens[name] = light;
  darkTokens[name] = dark;
}
const tokens: Record<Theme, Record<string, string>> = { light: lightTokens, dark: darkTokens };

// --ring is declared as an alias of --accent, so it resolves to the accent colour.
const ALIASES: Record<string, string> = { ring: "accent" };

function token(theme: Theme, name: string): string {
  const value = tokens[theme][ALIASES[name] ?? name];
  if (!value) {
    throw new Error(`Token --${name} is not defined for ${theme}`);
  }
  return value;
}

const THEMES: Theme[] = ["light", "dark"];
const BACKGROUNDS = ["bg", "surface", "surface-2", "surface-3"];
const STATUSES = ["success", "warning", "danger", "info"];

type Pairing = { foreground: string; background: string; minimum: number; why: string };

const pairings: Pairing[] = [
  ...BACKGROUNDS.flatMap((background) => [
    { foreground: "text", background, minimum: 4.5, why: "primary text" },
    { foreground: "text-muted", background, minimum: 4.5, why: "secondary text" },
    { foreground: "accent", background, minimum: 4.5, why: "links and accent text" },
    { foreground: "border-strong", background, minimum: 3, why: "input borders" },
    { foreground: "ring", background, minimum: 3, why: "focus ring" },
  ]),
  // Subtle text is for placeholders and disabled content only; large-text threshold applies.
  { foreground: "text-subtle", background: "surface", minimum: 3, why: "placeholder text" },
  { foreground: "text-subtle", background: "bg", minimum: 3, why: "placeholder text" },
  { foreground: "accent-fg", background: "accent", minimum: 4.5, why: "primary button" },
  { foreground: "accent-fg", background: "accent-hover", minimum: 4.5, why: "button hover" },
  { foreground: "accent-soft-fg", background: "accent-soft", minimum: 4.5, why: "selected nav" },
  ...STATUSES.flatMap((status) => [
    { foreground: `${status}-soft-fg`, background: `${status}-soft`, minimum: 4.5, why: "badge" },
    { foreground: status, background: "surface", minimum: 3, why: "status icon" },
    { foreground: status, background: "bg", minimum: 3, why: "status icon" },
  ]),
];

describe.each(THEMES)("%s theme contrast", (theme) => {
  it.each(pairings)(
    "$foreground on $background meets $minimum ($why)",
    ({ foreground, background, minimum }) => {
      const ratio = contrastRatio(token(theme, foreground), token(theme, background));
      expect(ratio).toBeGreaterThanOrEqual(minimum);
    },
  );
});

describe("token coverage", () => {
  it("defines every colour token for both themes", () => {
    expect(Object.keys(lightTokens).sort()).toEqual(Object.keys(darkTokens).sort());
  });
});

describe("contrast helper", () => {
  it("rates black on white at the WCAG maximum of 21", () => {
    const ratio = contrastRatio("oklch(0 0 0)", "oklch(1 0 0)");
    expect(ratio).toBeCloseTo(21, 0);
  });
});
