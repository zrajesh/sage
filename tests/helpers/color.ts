/** OKLCH parsing and WCAG contrast math for the design token tests. */

export type Rgb = [number, number, number];

const OKLCH_PATTERN = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+))?\s*\)$/;

export function parseOklch(value: string): { l: number; c: number; h: number; alpha: number } {
  const match = OKLCH_PATTERN.exec(value.trim());
  if (!match) {
    throw new Error(`Not an oklch colour: ${value}`);
  }
  const [, l = "0", c = "0", h = "0", alpha = "1"] = match;
  return { l: Number(l), c: Number(c), h: Number(h), alpha: Number(alpha) };
}

function clampToGamut(channel: number): number {
  return Math.min(1, Math.max(0, channel));
}

/** Linear-light sRGB (not gamma encoded), channels clamped to the gamut. */
export function oklchToLinearRgb(value: string): Rgb {
  const { l, c, h } = parseOklch(value);
  const radians = (h * Math.PI) / 180;
  const a = c * Math.cos(radians);
  const b = c * Math.sin(radians);
  const lPrime = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mPrime = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const sPrime = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const red = 4.0767416621 * lPrime - 3.3077115913 * mPrime + 0.2309699292 * sPrime;
  const green = -1.2684380046 * lPrime + 2.6097574011 * mPrime - 0.3413193965 * sPrime;
  const blue = -0.0041960863 * lPrime - 0.7034186147 * mPrime + 1.707614701 * sPrime;
  return [clampToGamut(red), clampToGamut(green), clampToGamut(blue)];
}

function luminance(value: string): number {
  const [red, green, blue] = oklchToLinearRgb(value);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** WCAG 2.x contrast ratio between two opaque oklch colours. */
export function contrastRatio(foreground: string, background: string): number {
  const first = luminance(foreground);
  const second = luminance(background);
  const [light, dark] = first > second ? [first, second] : [second, first];
  return (light + 0.05) / (dark + 0.05);
}
