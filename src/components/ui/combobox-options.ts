/**
 * Combobox entries (design 02, section 2). Responsibility: the pure filtering behind the
 * searchable select, kept apart from React so it is tested on its own.
 * Public: ComboboxOption, ComboboxEntry, comboboxEntries.
 */

export type ComboboxOption = { value: string; label: string };

/**
 * A listed choice, or the "Create 'X'" entry offered when nothing matches the query exactly; a
 * create entry's value is the trimmed query.
 */
export type ComboboxEntry = { kind: "option" | "create"; value: string; label: string };

type EntriesInput = {
  options: readonly ComboboxOption[];
  query: string;
  /** Builds the create entry's label, such as `Create project "X"`; absent means no create entry. */
  createLabel?: ((query: string) => string) | undefined;
};

const fold = (text: string) => text.trim().toLocaleLowerCase();

/**
 * Options whose label contains the query (case and surrounding spaces ignored), in their given
 * order, then a create entry when a create label is given and no label equals the query.
 */
export function comboboxEntries({ options, query, createLabel }: EntriesInput): ComboboxEntry[] {
  const needle = fold(query);
  const matches = options
    .filter(({ label }) => fold(label).includes(needle))
    .map(({ value, label }) => ({ kind: "option" as const, value, label }));
  const trimmed = query.trim();
  const hasExact = options.some(({ label }) => fold(label) === needle);
  if (createLabel === undefined || trimmed === "" || hasExact) return matches;
  return [...matches, { kind: "create", value: trimmed, label: createLabel(trimmed) }];
}
