/**
 * Engineering context (ENG, ADR-070). Responsibility: decide which repository files an engineering
 * answer reads, read them within a fixed budget, and record every relevant file it did not read, so
 * the answer can state them (the model is never trusted to say what it read). Public: gatherContext,
 * type EngineeringTask, type RepositoryReader, type EngineeringContext, MAX_FILES, MAX_CONTEXT_CHARS,
 * MAX_CHANGED_FILES.
 * Reads go through `RepositoryReader`, which the caller binds to one chosen repository and token.
 */
import { ProviderError } from "@/server/platform/errors";
import type { GithubChangedFile, GithubEntry, GithubFile } from "@/server/platform/github/types";

export const MAX_FILES = 12;
export const MAX_CONTEXT_CHARS = 40_000;
const MAX_FILE_CHARS = 12_000;
const MAX_TREE_ENTRIES = 400;
const MAX_DIRECTORIES = 40;
const MAX_PATCH_CHARS = 4_000;
/** The changed files of a pull request that are considered at all. */
export const MAX_CHANGED_FILES = 100;

export type EngineeringTask =
  { kind: "analysis" } | { kind: "pr_summary" | "review" | "impact"; number: number };

export type RepositoryReader = {
  listEntries(path: string): Promise<GithubEntry[]>;
  readFile(path: string): Promise<GithubFile>;
  listPullRequestFiles(number: number): Promise<GithubChangedFile[]>;
};

export type ReadFile = { path: string; lines: string[]; isPartial: boolean };

export type EngineeringContext = {
  files: ReadFile[];
  /** Relevant files that were not read: over budget, too large to send whole, or unreadable. */
  unread: string[];
  /** Diffs of a pull request's changed files (empty for an analysis). */
  changes: { path: string; status: GithubChangedFile["status"]; patch: string | null }[];
};

const CODE = /\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kt|rb|php|cs|swift|c|h|cpp|sql)$/u;
const MANIFEST = /(^|\/)(package\.json|pyproject\.toml|go\.mod|Cargo\.toml|README\.md)$/u;
const SKIPPED = /(^|\/)(node_modules|dist|build|vendor|\.git)(\/|$)|\.lock$|lock\.(json|yaml)$/u;

/** Every file path in the repository, breadth first, within the tree budget. */
async function listTree(reader: RepositoryReader): Promise<string[]> {
  const files: string[] = [];
  const queue = [""];
  let visited = 0;
  while (queue.length > 0 && visited < MAX_DIRECTORIES && files.length < MAX_TREE_ENTRIES) {
    const directory = queue.shift() ?? "";
    visited += 1;
    for (const { path, kind } of await reader.listEntries(directory)) {
      if (SKIPPED.test(path)) continue;
      if (kind === "dir") queue.push(path);
      else files.push(path);
    }
  }
  return files.slice(0, MAX_TREE_ENTRIES);
}

/** Manifests and the README first, then code by depth, so the shape of the project is read first. */
function analysisOrder(paths: readonly string[]): string[] {
  const rank = (path: string) => (MANIFEST.test(path) ? 0 : CODE.test(path) ? 1 : 2);
  const depth = (path: string) => path.split("/").length;
  return [...paths]
    .filter((path) => rank(path) < 2)
    .sort((a, b) => rank(a) - rank(b) || depth(a) - depth(b) || a.localeCompare(b));
}

const stem = (path: string) => (path.split("/").pop() ?? path).replace(/\.[^.]+$/u, "");
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

/** One pattern for every changed module's file stem, built once per task (B3). */
function mentionPattern(stems: readonly string[]): RegExp | undefined {
  if (stems.length === 0) return undefined;
  const names = [...new Set(stems)].map(escaped).join("|");
  return new RegExp(`["'/](?:${names})(\\.[a-z]+)?["']`, "u");
}

/** Code that names a changed module's file stem: likely affected by the change. */
function mentionsAny(lines: readonly string[], pattern: RegExp | undefined): boolean {
  return pattern !== undefined && lines.some((line) => pattern.test(line));
}

type Budget = { chars: number };

/** A file that vanished (or cannot be read as text) is unread; any other failure ends the task. */
function missingOnly(error: unknown): undefined {
  if (error instanceof ProviderError && error.code === "not_found") return undefined;
  throw error;
}

async function readWithin(
  reader: RepositoryReader,
  path: string,
  budget: Budget,
): Promise<ReadFile | undefined> {
  const { content, isTruncated } = await reader.readFile(path);
  const isPartial = isTruncated || content.length > MAX_FILE_CHARS;
  const text = content.slice(0, MAX_FILE_CHARS);
  if (text.length > budget.chars) return undefined;
  budget.chars -= text.length;
  return { path, lines: text.replace(/\n$/u, "").split("\n"), isPartial };
}

/** Reads `paths` in order until the file or character budget runs out; the rest stay unread. */
async function readInOrder(
  reader: RepositoryReader,
  paths: readonly string[],
  budget: Budget,
): Promise<Pick<EngineeringContext, "files" | "unread">> {
  const files: ReadFile[] = [];
  const unread: string[] = [];
  for (const path of paths) {
    // Nothing more is fetched once the file count or the character budget is spent (B3).
    const file =
      files.length < MAX_FILES && budget.chars > 0
        ? await readWithin(reader, path, budget).catch(missingOnly)
        : undefined;
    if (file === undefined) unread.push(path);
    else files.push(file);
    if (file?.isPartial === true) unread.push(path);
  }
  return { files, unread };
}

async function pullRequestContext(
  reader: RepositoryReader,
  { kind, number }: Extract<EngineeringTask, { number: number }>,
  budget: Budget,
): Promise<EngineeringContext> {
  // A pull request's changed files beyond the cap are not read at all (B3, S3).
  const changed = (await reader.listPullRequestFiles(number)).slice(0, MAX_CHANGED_FILES);
  const changes = changed.map(({ path, status, patch }) => ({
    path,
    status,
    patch: patch === null ? null : patch.slice(0, MAX_PATCH_CHARS),
  }));
  budget.chars -= changes.reduce((sum, { patch }) => sum + (patch?.length ?? 0), 0);
  const present = changed.filter(({ status }) => status !== "removed").map(({ path }) => path);
  const own = await readInOrder(reader, present, budget);
  if (kind !== "impact") return { ...own, changes };
  const changedPaths = new Set(changed.map(({ path }) => path));
  const others = analysisOrder(await listTree(reader)).filter((path) => !changedPaths.has(path));
  const pattern = mentionPattern(present.map(stem));
  const { files: scanned, unread: notScanned } = await readInOrder(reader, others, budget);
  const { files: ownFiles, unread: ownUnread } = own;
  const dependents = scanned.filter(({ lines }) => mentionsAny(lines, pattern));
  return { files: [...ownFiles, ...dependents], unread: [...ownUnread, ...notScanned], changes };
}

/**
 * The files an engineering task reads. A pull request task reads the changed files (and, for an
 * impact analysis, the code that refers to them); an analysis reads manifests and code. Provider
 * failures of the listing calls propagate (the caller turns them into a failed answer).
 */
export async function gatherContext(
  reader: RepositoryReader,
  task: EngineeringTask,
): Promise<EngineeringContext> {
  const budget = { chars: MAX_CONTEXT_CHARS };
  if (task.kind !== "analysis") return await pullRequestContext(reader, task, budget);
  const read = await readInOrder(reader, analysisOrder(await listTree(reader)), budget);
  return { ...read, changes: [] };
}
