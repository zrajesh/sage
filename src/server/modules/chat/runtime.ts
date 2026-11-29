/**
 * Chat runtime wiring. Responsibility: build the model router once from configuration, the route
 * table and the Postgres quota ledger. Public: getChatModel().
 */
import { getConfig } from "@/server/platform/config/config";
import { getDb } from "@/server/platform/db/client";
import { createPostgresLedger } from "@/server/platform/llm/quota-ledger-postgres";
import { createModelRouter } from "@/server/platform/llm/router";
import { DEFAULT_ROUTES } from "@/server/platform/llm/routes";
import { createProviders } from "@/server/platform/providers";

export type ChatModel = ReturnType<typeof createModelRouter>;

let shared: ChatModel | undefined;

export function getChatModel(): ChatModel {
  if (shared === undefined) {
    const { model } = createProviders(getConfig());
    const providers = new Map(DEFAULT_ROUTES.map(({ providerId }) => [providerId, model]));
    shared = createModelRouter({
      routes: DEFAULT_ROUTES,
      providers,
      ledger: createPostgresLedger(getDb()),
    });
  }
  return shared;
}
