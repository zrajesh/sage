/**
 * Engineering context (ENG, ADR-070). Responsibility: decide which repository files an engineering
 * answer reads, read them within a fixed budget, and record every relevant file it did not read, so
 * the answer can state them (the model is never trusted to say what it read). Public: gatherContext,
 * type EngineeringTask, type RepositoryReader, type EngineeringContext, MAX_FILES, MAX_CONTEXT_CHARS,
 * MAX_CHANGED_FILES, MAX_ISSUES.
 * A documentation draft reads what an analysis reads; an issue ranking reads the open issues,
 * newest first, and lists the ones it left out as "#number".
 * Reads go through `RepositoryReader`, which the caller binds to one chosen repository and token.
 */
import { ProviderError } from "@/server/platform/errors";
import type {
  GithubChangedFile,
  GithubEntry,
  GithubFile,
  GithubIssue,
} from "@/server/platform/github/types";

export const MAX_FILES = 12;
export const MAX_CONTEXT_CHARS = 40_000;
const MAX_FILE_CHARS = 12_000;
const MAX_TREE_ENTRIES = 400;
const MAX_DIRECTORIES = 40;
const MAX_PATCH_CHARS = 4_000;
/** The changed files of a pull request that are considered at all. */
export const MAX_CHANGED_FILES = 100;
/** The open issues an issue ranking reads at most; each body is cut to MAX_ISSUE_CHARS. */
export const MAX_ISSUES = 30;
const MAX_ISSUE_CHARS = 2_000;

export type EngineeringTask =
  | { kind: "analysis" | "issues" | "docs" }
  | { kind: "pr_summary" | "review" | "impact"; number: number };

export type RepositoryReader = {
  listEntries(path: string): Promise<GithubEntry[]>;
  readFile(path: string): Promise<GithubFile>;
  listPullRequestFiles(number: number): Promise<GithubChangedFile[]>;
  listOpenIssues(): Promise<GithubIssue[]>;
};

export type ReadFile = { path: string; lines: string[]; isPartial: boolean };
export type ReadIssue = { number: number; title: string; body: string };

export type EngineeringContext = {
  files: ReadFile[];
  /** Relevant files (or issues, as "#number") not read: over budget, cut short, or unreadable. */
  unread: string[];
  /** Diffs of a pull request's changed files (empty for other tasks). */
  changes: { path: string; status: GithubChangedFile["status"]; patch: string | null }[];
  /** Open issues read for an issue ranking (empty for other tasks). */
  issues: ReadIssue[];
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
  if (kind !== "impact") return { ...own, changes, issues: [] };
  const changedPaths = new Set(changed.map(({ path }) => path));
  const others = analysisOrder(await listTree(reader)).filter((path) => !changedPaths.has(path));
  const pattern = mentionPattern(present.map(stem));
  const { files: scanned, unread: notScanned } = await readInOrder(reader, others, budget);
  const { files: ownFiles, unread: ownUnread } = own;
  const dependents = scanned.filter(({ lines }) => mentionsAny(lines, pattern));
  return {
    ...{ files: [...ownFiles, ...dependents], unread: [...ownUnread, ...notScanned] },
    ...{ changes, issues: [] },
  };
}

/** Open issues, newest first, within the issue cap and the character budget. */
async function issueContext(reader: RepositoryReader, budget: Budget): Promise<EngineeringContext> {
  const open = [...(await reader.listOpenIssues())].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
  const issues: ReadIssue[] = [];
  const unread: string[] = [];
  for (const { number, title, body } of open) {
    const text = body.slice(0, MAX_ISSUE_CHARS);
    const size = title.length + text.length;
    if (issues.length >= MAX_ISSUES || size > budget.chars) {
      unread.push(`#${String(number)}`);
      continue;
    }
    budget.chars -= size;
    issues.push({ number, title, body: text });
    if (body.length > MAX_ISSUE_CHARS) unread.push(`#${String(number)}`);
  }
  return { files: [], unread, changes: [], issues };
}

/**
 * The files an engineering task reads. A pull request task reads the changed files (and, for an
 * impact analysis, the code that refers to them); an analysis or documentation draft reads
 * manifests and code; an issue ranking reads the open issues. Provider
 * failures of the listing calls propagate (the caller turns them into a failed answer).
 */
export async function gatherContext(
  reader: RepositoryReader,
  task: EngineeringTask,
): Promise<EngineeringContext> {
  const budget = { chars: MAX_CONTEXT_CHARS };
  if ("number" in task) return await pullRequestContext(reader, task, budget);
  if (task.kind === "issues") return await issueContext(reader, budget);
  const read = await readInOrder(reader, analysisOrder(await listTree(reader)), budget);
  return { ...read, changes: [], issues: [] };
}
