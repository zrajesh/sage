/**
 * Price check workflow (SHOP-6, ADR-078). Responsibility: carry out one run of a price-watch
 * automation. Input is the automation run's id only. The run's watch is read in a short owner
 * transaction, the store pages are read outside any transaction (GET-only, guarded), and the check
 * is recorded in a second transaction that notifies at most once per run. A check that fails for
 * good counts towards the automation's auto-pause (AUT-5).
 * Public: createPriceCheckHandler(deps), runPriceCheckWork.
 */
import * as z from "zod/mini";
import { priceWatchOfRun } from "@/server/modules/automations/service";
import { readWatchedPrice, recordPriceCheck } from "@/server/modules/shopping/service";
import { PermanentWorkflowError, type WorkflowHandler } from "@/server/modules/workflows/service";
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import type { Db } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { log } from "@/server/platform/http/logger";
import type { PageFetcher } from "@/server/platform/net/guarded-fetch";
import { createProviders } from "@/server/platform/providers";
import { reportHandedOff } from "./handed-off";

const inputSchema = z.object({ runId: z.uuid() });

export type PriceCheckDeps = { db: Db; web: PageFetcher; now: () => Date };

export function createPriceCheckHandler(deps: () => PriceCheckDeps): WorkflowHandler {
  return async (job) => {
    const { userId, input } = job;
    const { success, data } = inputSchema.safeParse(input);
    if (!success) {
      throw new PermanentWorkflowError("invalid_input");
    }
    const { runId } = data;
    const { db, web, now } = deps();
    const watch = await withOwner(db, userId, (tx) => priceWatchOfRun(tx, runId));
    if (watch === undefined) {
      log("info", "price_check.ended", { runId, outcome: "missing" });
      return;
    }
    const { automationId, action } = watch;
    await reportHandedOff(db, { ...job, runId }, async () => {
      const reading = await readWatchedPrice(web, action);
      const outcome = await withOwner(db, userId, (tx) =>
        recordPriceCheck(tx, { userId, automationId, runId, action, reading, now: now() }),
      );
      log("info", "price_check.ended", { runId, outcome });
    });
  };
}

let shared: PriceCheckDeps | undefined;

export const runPriceCheckWork: WorkflowHandler = createPriceCheckHandler(() => {
  if (shared === undefined) {
    const { web } = createProviders(getConfig());
    shared = { db: getDb(), web, now: () => new Date() };
  }
  return shared;
});
