/**
 * Provider factory. Responsibility: choose the real adapter or the simulator for each external
 * service from validated configuration, so business code never branches on environment.
 * Public: createProviders(config). Real adapters are built with their feature tasks; until then a
 * provider switched to "real" fails fast with ProviderNotConfiguredError instead of silently
 * simulating, so a production misconfiguration cannot go unnoticed.
 */
import type { Config } from "./config/config";
import { createSimulatedEmail } from "./email/simulated-email";
import type { EmailProvider } from "./email/types";
import { createSimulatedEmbeddings } from "./embeddings/simulated-embeddings";
import type { EmbeddingProvider } from "./embeddings/types";
import { ProviderNotConfiguredError } from "./errors";
import { createSimulatedGithub } from "./github/simulated-github";
import type { GithubProvider } from "./github/types";
import { createSimulatedGoogle } from "./google/simulated-google";
import type { GoogleProvider } from "./google/types";
import { createSimulatedModel } from "./llm/simulated-model";
import type { ModelProvider } from "./llm/types";
import { createSimulatedSearch } from "./search/simulated-search";
import type { SearchProvider } from "./search/types";

export type Providers = {
  model: ModelProvider;
  embeddings: EmbeddingProvider;
  search: SearchProvider;
  email: EmailProvider;
  github: GithubProvider;
  google: GoogleProvider;
};

function unlessReal<T>(mode: "real" | "simulated", name: string, simulated: () => T): T {
  if (mode === "real") {
    throw new ProviderNotConfiguredError(name);
  }
  return simulated();
}

export function createProviders({ providers }: Pick<Config, "providers">): Providers {
  const { groq, cloudflare, search, email, github, google } = providers;
  // The model and embedding routes run on whichever of Groq or Cloudflare is configured.
  const modelMode = groq === "real" || cloudflare === "real" ? "real" : "simulated";
  return {
    model: unlessReal(modelMode, "model", () => createSimulatedModel()),
    embeddings: unlessReal(cloudflare, "embeddings", createSimulatedEmbeddings),
    search: unlessReal(search, "search", () => createSimulatedSearch()),
    email: unlessReal(email, "email", createSimulatedEmail),
    github: unlessReal(github, "github", createSimulatedGithub),
    google: unlessReal(google, "google", createSimulatedGoogle),
  };
}
