/**
 * Chat model wiring. Responsibility: build the model router once from configuration, the route
 * table, the Postgres quota ledger and the measured route order (ADR-092). Public: getChatModel().
 */
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { createPostgresLedger } from "@/server/platform/llm/quota-ledger-postgres";
import { createMeasuredRank } from "@/server/platform/llm/route-measurements";
import { createModelRouter } from "@/server/platform/llm/router";
import { DEFAULT_ROUTES } from "@/server/platform/llm/routes";
import { createProviders } from "@/server/platform/providers";

export type ChatModel = ReturnType<typeof createModelRouter>;

let shared: ChatModel | undefined;

export function getChatModel(): ChatModel {
  if (shared === undefined) {
    const { model } = createProviders(getConfig());
    const providers = new Map(DEFAULT_ROUTES.map(({ providerId }) => [providerId, model]));
    const sql = getDb();
    shared = createModelRouter({
      routes: DEFAULT_ROUTES,
      providers,
      ledger: createPostgresLedger(sql),
      rank: createMeasuredRank({ sql, routes: DEFAULT_ROUTES }),
    });
  }
  return shared;
}
