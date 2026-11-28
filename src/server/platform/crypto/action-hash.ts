/**
 * Action hash: SHA-256 over tool ID, tool version and canonical input, so an approval is bound to
 * exactly one action (architecture 03, approval_requests). Key order and whitespace cannot change
 * the hash; any change to a value does. Public: canonicalJson(value), actionHash(action).
 */
import { createHash } from "node:crypto";

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value)
      .filter(([, inner]) => inner !== undefined)
      .sort(([first], [second]) => (first < second ? -1 : first > second ? 1 : 0));
    return `{${entries.map(([key, inner]) => `${JSON.stringify(key)}:${canonicalJson(inner)}`).join(",")}}`;
  }
  return value === undefined ? "null" : JSON.stringify(value);
}

export type ActionDescriptor = { toolId: string; toolVersion: number; input: unknown };

export function actionHash({ toolId, toolVersion, input }: ActionDescriptor): Buffer {
  return createHash("sha256")
    .update(canonicalJson([toolId, toolVersion, input]))
    .digest();
}
