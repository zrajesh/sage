/**
 * Sandbox contract (ADV-4; architecture 06 section 10; ADR-086). A sandbox runs code the agent wrote
 * with no application secrets, network denied unless the host is on the run's allowed list, time
 * and output limits, and nothing kept after the run; what comes back is untrusted. The simulated
 * provider (simulated-sandbox.ts) serves development and tests; the hosted provider is added with
 * its keys at deployment. Public: types Sandbox, RunCodeRequest, RunCodeResult, SandboxLanguage,
 * SANDBOX_LIMITS.
 */

export const SANDBOX_LANGUAGES = ["javascript"] as const;
export type SandboxLanguage = (typeof SANDBOX_LANGUAGES)[number];

export const SANDBOX_LIMITS = {
  maxCodeBytes: 32 * 1024,
  defaultTimeoutMs: 10_000,
  maxTimeoutMs: 30_000,
  /** Stdout and stderr together; the process is stopped once it writes more. */
  maxOutputBytes: 64 * 1024,
  maxAllowedHosts: 10,
  /** JavaScript heap. */
  memoryMb: 128,
  /** Everything the process holds, buffers included. */
  maxResidentMb: 256,
} as const;

export type RunCodeRequest = {
  language: SandboxLanguage;
  code: string;
  /** Host names the code may connect to (exact match, checked by sandbox/host-policy.ts). */
  allowedHosts: readonly string[];
  timeoutMs: number;
  signal?: AbortSignal | undefined;
};

export type RunCodeStatus =
  /** The code ran to the end and exited with code 0. */
  | "ok"
  /** The code threw or exited with another code. */
  | "error"
  /** Stopped at the time limit. */
  | "timeout"
  /** Stopped because it wrote more than the output limit. */
  | "output_limit"
  /** Stopped because it used more memory than allowed. */
  | "memory_limit"
  /** Stopped because the caller cancelled. */
  | "cancelled";

export type RunCodeResult = {
  status: RunCodeStatus;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  isTruncated: boolean;
  durationMs: number;
};

export type Sandbox = {
  /** Runs the code in a fresh sandbox that is destroyed afterwards. Never throws for code failures. */
  runCode(request: RunCodeRequest): Promise<RunCodeResult>;
};
