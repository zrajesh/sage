/**
 * Which repositories the GitHub card shows (ADR-127). Responsibility: keep the list short for
 * accounts that see many repositories: matches of the find text, in the order given, a page at a time.
 * Public: REPOSITORY_PAGE, repositoryWindow.
 */

/** Rows shown at first and added by each "Show more". */
export const REPOSITORY_PAGE = 20;

export type RepositoryWindow<T> = { shown: T[]; matches: number; hidden: number };

/** The repositories whose name contains `query` (any case), the first `limit` of them shown. */
export function repositoryWindow<T extends { fullName: string }>(
  repositories: readonly T[],
  query: string,
  limit: number,
): RepositoryWindow<T> {
  const needle = query.trim().toLowerCase();
  const matching =
    needle === ""
      ? repositories
      : repositories.filter(({ fullName }) => fullName.toLowerCase().includes(needle));
  const shown = matching.slice(0, Math.max(limit, 0));
  return { shown, matches: matching.length, hidden: matching.length - shown.length };
}
