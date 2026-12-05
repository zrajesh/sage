/**
 * Provider factory. Responsibility: choose the real adapter or the simulator for each external
 * service from validated configuration, so business code never branches on environment.
 * Public: createProviders(config). Real adapters are built with their feature tasks; until then a
 * provider switched to "real" fails fast with ProviderNotConfiguredError instead of silently
 * simulating, so a production misconfiguration cannot go unnoticed.
 */
import type { Config, ProviderMode } from "./config/config";
import { createSimulatedEmail } from "./email/simulated-email";
import type { EmailProvider } from "./email/types";
import { createSimulatedEmbeddings } from "./embeddings/simulated-embeddings";
import type { EmbeddingProvider } from "./embeddings/types";
import { ProviderNotConfiguredError } from "./errors";
import { createSimulatedGithub, createSimulatedGithubApi } from "./github/simulated-github";
import type { GithubApi, GithubProvider } from "./github/types";
import { createSimulatedCalendarApi } from "./calendar/simulated-calendar";
import type { CalendarApi } from "./calendar/types";
import { createSimulatedGmailApi } from "./gmail/simulated-gmail";
import type { GmailApi } from "./gmail/types";
import { createSimulatedGoogle } from "./google/simulated-google";
import type { GoogleProvider } from "./google/types";
import { createSimulatedModel } from "./llm/simulated-model";
import type { ModelProvider } from "./llm/types";
import { createSimulatedFileStore } from "./files/simulated-file-store";
import { createHttpMcp } from "./mcp/http-mcp";
import { createSimulatedMcp } from "./mcp/simulated-mcp";
import type { McpClient } from "./mcp/types";
import type { FileStore } from "./files/types";
import { createGuardedFetcher, type PageFetcher } from "./net/guarded-fetch";
import { createSimulatedWeb } from "./net/simulated-web";
import { createSimulatedPush } from "./push/simulated-push";
import type { PushProvider } from "./push/types";
import { createSimulatedSearch } from "./search/simulated-search";
import type { SearchProvider } from "./search/types";

export type Providers = {
  model: ModelProvider;
  embeddings: EmbeddingProvider;
  search: SearchProvider;
  email: EmailProvider;
  push: PushProvider;
  github: GithubProvider;
  /** The GitHub REST API used by the integration (GH), called with the integration token. */
  githubApi: GithubApi;
  google: GoogleProvider;
  /** The Gmail API used by the Gmail integration (GML), called with the Google integration token. */
  gmailApi: GmailApi;
  /** The Google Calendar API used by the Calendar integration (CAL). */
  calendarApi: CalendarApi;
  files: FileStore;
  web: PageFetcher;
  /** Remote MCP servers the owner added; real whenever outbound web access is (it needs no key). */
  mcp: McpClient;
};

let githubApiSimulator: GithubApi | undefined;
let gmailApiSimulator: GmailApi | undefined;
let calendarApiSimulator: CalendarApi | undefined;
let mcpSimulator: McpClient | undefined;

/** One GitHub simulator per process, so a change made by one request is seen by the next. */
function sharedGithubApi(): GithubApi {
  githubApiSimulator ??= createSimulatedGithubApi();
  return githubApiSimulator;
}

/** One Gmail simulator per process, so mail sent by one request is seen by the next. */
function sharedGmailApi(): GmailApi {
  gmailApiSimulator ??= createSimulatedGmailApi();
  return gmailApiSimulator;
}

/** One Calendar simulator per process, so a change made by one request is seen by the next. */
function sharedCalendarApi(): CalendarApi {
  calendarApiSimulator ??= createSimulatedCalendarApi();
  return calendarApiSimulator;
}

/** One MCP simulator per process, so servers added by one request are seen by the next. */
function sharedMcp(): McpClient {
  mcpSimulator ??= createSimulatedMcp();
  return mcpSimulator;
}

/** Real adapters are not built yet, and production must never silently serve simulated data. */
function pick<T>(
  config: Pick<Config, "environment">,
  target: { mode: ProviderMode; name: string },
  simulated: () => T,
): T {
  const { mode, name } = target;
  if (mode === "real" || config.environment === "production") {
    throw new ProviderNotConfiguredError(name);
  }
  return simulated();
}

export function createProviders(
  config: Pick<Config, "providers" | "environment" | "fileStoreDir">,
): Providers {
  const { providers, fileStoreDir } = config;
  const { groq, cloudflare, search, email, push, github, google, files, web } = providers;
  // The model and embedding routes run on whichever of Groq or Cloudflare is configured.
  const modelMode = groq === "real" || cloudflare === "real" ? "real" : "simulated";
  return {
    model: pick(config, { mode: modelMode, name: "model" }, () => createSimulatedModel()),
    embeddings: pick(config, { mode: cloudflare, name: "embeddings" }, createSimulatedEmbeddings),
    search: pick(config, { mode: search, name: "search" }, () => createSimulatedSearch()),
    email: pick(config, { mode: email, name: "email" }, createSimulatedEmail),
    push: pick(config, { mode: push, name: "push" }, createSimulatedPush),
    github: pick(config, { mode: github, name: "github" }, createSimulatedGithub),
    githubApi: pick(config, { mode: github, name: "github" }, sharedGithubApi),
    google: pick(config, { mode: google, name: "google" }, createSimulatedGoogle),
    gmailApi: pick(config, { mode: google, name: "google" }, sharedGmailApi),
    calendarApi: pick(config, { mode: google, name: "google" }, sharedCalendarApi),
    files: pick(config, { mode: files, name: "files" }, () =>
      createSimulatedFileStore(fileStoreDir),
    ),
    // The guarded fetcher is the real adapter: it needs no key, only the SSRF rules it carries.
    web: web === "real" ? createGuardedFetcher() : createSimulatedWeb(),
    mcp: web === "real" ? createHttpMcp() : sharedMcp(),
  };
}
