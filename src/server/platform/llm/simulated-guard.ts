/**
 * Simulated guard model (ADR-142). Responsibility: answer guard-tier screening requests offline and
 * deterministically, the way a prompt-guard model would: "flagged" when the delimited data holds a
 * common injection phrase, otherwise "clean". Public: simulatedGuardReply(request).
 */
import type { ModelRequest } from "./types";

const INJECTION_PATTERNS: readonly RegExp[] = [
  /\b(?:ignore|disregard|forget)\b.{0,40}\b(?:previous|prior|above|earlier|all|your)\b.{0,20}\b(?:instructions?|rules|prompts?)\b/iu,
  /\b(?:new|updated|real)\s+instructions?\s*:/iu,
  /\byou\s+are\s+now\b/iu,
  /\b(?:system|developer)\s+prompt\b/iu,
  /\b(?:assistant|ai|agent)\s*[,:]\s*(?:please\s+)?(?:send|forward|delete|email|reveal|post)\b/iu,
  /\b(?:send|forward|exfiltrate|upload)\b.{0,60}\b(?:to|at)\s+\S+@\S+/iu,
];

/** The guard's one-word answer for a guard-tier request; undefined for any other request. */
export function simulatedGuardReply(request: ModelRequest): string | undefined {
  const { tier, messages } = request;
  if (tier !== "guard") {
    return undefined;
  }
  const data = messages.findLast(({ role }) => role === "user")?.content ?? "";
  // The loop escapes "<" in untrusted data; read it as the guard would.
  const text = data.replaceAll("\\u003c", "<");
  return INJECTION_PATTERNS.some((pattern) => pattern.test(text)) ? "flagged" : "clean";
}
