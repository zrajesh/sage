/**
 * Phase 0 spike (docs/decisions/spike-results.md): proves sleep, hook, cancel and step retry work
 * with the local workflow engine. Not used by the product; removed when the real agent workflow lands.
 */
import { createHook, sleep } from "workflow";

export async function spikeWorkflow(label: string): Promise<{ label: string; decision: string }> {
  "use workflow";

  await recordStep(label);
  using hook = createHook<{ decision: string }>({ token: `spike:${label}` });
  const { decision } = await hook;
  await sleep("1h");
  await recordStep(decision);
  return { label, decision };
}

async function recordStep(value: string): Promise<string> {
  "use step";
  return await Promise.resolve(value);
}
