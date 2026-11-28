/** Web search provider contract. Results are untrusted content, never instructions. */
export type SearchResult = { title: string; url: string; snippet: string };

export type SearchProvider = {
  readonly id: string;
  search(query: string, options?: { maxResults?: number }): Promise<SearchResult[]>;
};
