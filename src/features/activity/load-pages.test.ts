import { describe, expect, it } from "vitest";
import type { LoadResult } from "@/features/shell/load-result";
import { loadPagesUpTo } from "./load-pages";

type Page = { items: number[]; nextCursor: string | null };

/** Pages of two numbers over 1..total; the cursor is the next start. */
function pager(total: number, failAt?: string) {
  const asked: (string | null)[] = [];
  const load = async (cursor: string | null): Promise<LoadResult<Page>> => {
    asked.push(cursor);
    if (cursor !== null && cursor === failAt) {
      return await Promise.resolve({ kind: "failed", requestId: "req-1", status: 500 });
    }
    const start = cursor === null ? 1 : Number(cursor);
    const items = [start, start + 1].filter((n) => n <= total);
    const next = start + 2;
    return await Promise.resolve({
      kind: "loaded",
      value: { items, nextCursor: next <= total ? String(next) : null },
    });
  };
  return { load, asked };
}

describe("loadPagesUpTo", () => {
  it("loads only the first page when nothing more was shown", async () => {
    const { load, asked } = pager(6);
    const result = await loadPagesUpTo(load, 0);
    expect(result).toEqual({ kind: "loaded", value: { items: [1, 2], nextCursor: "3" } });
    expect(asked).toEqual([null]);
  });

  it("brings back every page the owner had opened", async () => {
    const { load } = pager(7);
    const result = await loadPagesUpTo(load, 4);
    expect(result).toEqual({ kind: "loaded", value: { items: [1, 2, 3, 4], nextCursor: "5" } });
  });

  it("includes items added since, when the shown pages were the whole list", async () => {
    const { load } = pager(5);
    const result = await loadPagesUpTo(load, 4);
    expect(result).toEqual({ kind: "loaded", value: { items: [1, 2, 3, 4], nextCursor: "5" } });
    const all = await loadPagesUpTo(load, 5);
    expect(all).toEqual({ kind: "loaded", value: { items: [1, 2, 3, 4, 5], nextCursor: null } });
  });

  it("fails the whole reload when a later page fails", async () => {
    const { load } = pager(6, "3");
    const result = await loadPagesUpTo(load, 4);
    expect(result).toEqual({ kind: "failed", requestId: "req-1", status: 500 });
  });

  it("stops after a bounded number of pages", async () => {
    const { load, asked } = pager(1000);
    const result = await loadPagesUpTo(load, 1000);
    expect(result.kind).toBe("loaded");
    expect(asked).toHaveLength(20);
  });
});
