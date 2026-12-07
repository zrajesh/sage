/**
 * Simulated sandbox for development and tests (ADR-086). Each run gets a fresh child Node process
 * started with the permission model (files only inside a new temporary folder, no child
 * processes, workers or add-ons), an empty environment so no application secret can be read, a
 * heap cap and a resident-memory watch, the guard from bootstrap.ts, a time limit and an output
 * limit; the folder is deleted afterwards. It is a stand-in with the same contract as the hosted
 * sandbox, not a security boundary for hostile code, so a hosted deployment never uses it
 * (get-sandbox.ts).
 * Public: createSimulatedSandbox(options).
 */
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { log } from "@/server/platform/http/logger";
import { SANDBOX_BOOTSTRAP } from "./bootstrap";
import { normalizeHost } from "./host-policy";
import {
  SANDBOX_LIMITS,
  type RunCodeRequest,
  type RunCodeResult,
  type RunCodeStatus,
  type Sandbox,
} from "./types";

type Options = { now?: () => number };

type Collected = { stdout: string; stderr: string; isTruncated: boolean };

function clampTimeout(timeoutMs: number): number {
  const { maxTimeoutMs } = SANDBOX_LIMITS;
  return Math.max(1, Math.min(timeoutMs, maxTimeoutMs));
}

function childArguments(folder: string): string[] {
  const { memoryMb } = SANDBOX_LIMITS;
  return [
    "--permission",
    `--allow-fs-read=${folder}`,
    `--allow-fs-write=${folder}`,
    `--max-old-space-size=${memoryMb}`,
    "-e",
    SANDBOX_BOOTSTRAP,
  ];
}

type ChildEnd = { exitCode: number | null; stopReason: RunCodeStatus | undefined };

const MEMORY_CHECK_MS = 50;

/** Resident memory of a process in MB, or undefined where /proc is not available. */
async function residentMb(pid: number): Promise<number | undefined> {
  try {
    const status = await readFile(`/proc/${String(pid)}/status`, "utf8");
    const [, kilobytes] = /VmRSS:\s+(\d+) kB/u.exec(status) ?? [];
    return kilobytes === undefined ? undefined : Number(kilobytes) / 1024;
  } catch {
    // The process has ended (or there is no /proc): nothing to watch.
    return undefined;
  }
}

/**
 * The heap cap does not cover buffers or WebAssembly memory, so resident memory is watched and the
 * child stopped above the limit. Returns a function that ends the watch.
 */
function watchMemory(pid: number | undefined, onExceeded: () => void): () => void {
  if (pid === undefined) return () => undefined;
  const { maxResidentMb } = SANDBOX_LIMITS;
  const timer = setInterval(() => {
    void residentMb(pid).then((used) => {
      if (used !== undefined && used > maxResidentMb) onExceeded();
    });
  }, MEMORY_CHECK_MS);
  return () => {
    clearInterval(timer);
  };
}

/** Collects stdout and stderr up to the output limit; `onOverflow` is called once it is passed. */
function outputCollector(onOverflow: () => void) {
  const { maxOutputBytes } = SANDBOX_LIMITS;
  const collected: Collected = { stdout: "", stderr: "", isTruncated: false };
  // A decoder per stream keeps a character split across chunks whole; one cut at the limit is
  // dropped rather than shown as a replacement character.
  const decoders = { stdout: new StringDecoder("utf8"), stderr: new StringDecoder("utf8") };
  let written = 0;
  const collect = (stream: "stdout" | "stderr") => (chunk: Buffer) => {
    const room = Math.max(0, maxOutputBytes - written);
    written += chunk.length;
    collected[stream] += decoders[stream].write(chunk.subarray(0, room));
    if (written > maxOutputBytes) {
      collected.isTruncated = true;
      onOverflow();
    }
  };
  const finish = () => {
    if (collected.isTruncated) return;
    const { stdout, stderr } = decoders;
    collected.stdout += stdout.end();
    collected.stderr += stderr.end();
  };
  return { collected, collect, finish };
}

/** Runs one child to its end; resolves with what it wrote and why it stopped. */
async function runChild(folder: string, request: RunCodeRequest) {
  const { code, allowedHosts, timeoutMs, signal } = request;
  const hosts = allowedHosts.flatMap((host) => normalizeHost(host) ?? []);
  const child = spawn(process.execPath, childArguments(folder), {
    cwd: folder,
    // Nothing from the application's environment reaches the code (ADV-4); NODE_ENV is a fixed
    // value, not a secret, and the process types require it.
    env: { NODE_ENV: "production" },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const { stdin, stdout, stderr } = child;
  let stopReason: RunCodeStatus | undefined;
  const stop = (reason: RunCodeStatus) => {
    stopReason ??= reason;
    child.kill("SIGKILL");
  };
  const { collected, collect, finish } = outputCollector(() => {
    stop("output_limit");
  });
  const endMemoryWatch = watchMemory(child.pid, () => {
    stop("memory_limit");
  });
  stdout.on("data", collect("stdout"));
  stderr.on("data", collect("stderr"));
  const timer = setTimeout(() => {
    stop("timeout");
  }, clampTimeout(timeoutMs));
  const onAbort = () => {
    stop("cancelled");
  };
  signal?.addEventListener("abort", onAbort, { once: true });
  if (signal?.aborted === true) onAbort();
  // The child may be gone before it reads its input (killed early); that is not an error here.
  stdin.on("error", () => undefined);
  stdin.end(JSON.stringify({ code, allowedHosts: hosts }));
  const end = await new Promise<ChildEnd>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (exitCode: number | null) => {
      clearTimeout(timer);
      endMemoryWatch();
      finish();
      signal?.removeEventListener("abort", onAbort);
      resolve({ exitCode, stopReason });
    });
  });
  return { ...end, collected };
}

export function createSimulatedSandbox(options: Options = {}): Sandbox {
  const { now = Date.now } = options;
  return {
    async runCode(request): Promise<RunCodeResult> {
      const startedAt = now();
      const folder = await mkdtemp(join(tmpdir(), "sage-sandbox-"));
      try {
        const { exitCode, stopReason, collected } = await runChild(folder, request);
        const { stdout, stderr, isTruncated } = collected;
        const status = stopReason ?? (exitCode === 0 ? "ok" : "error");
        return { status, exitCode, stdout, stderr, isTruncated, durationMs: now() - startedAt };
      } finally {
        // Destroyed after use: nothing the code wrote outlives the run. A failed removal is
        // logged, not thrown, so the run's result still reaches the agent.
        await rm(folder, { recursive: true, force: true }).catch((error: unknown) => {
          log("warn", "sandbox.cleanup_failed", { folder, error: String(error) });
        });
      }
    },
  };
}
