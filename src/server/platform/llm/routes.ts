/**
 * Route table: which provider and model serve which tier, for which data classes (architecture 04,
 * sections 2 and 3). Limits and model IDs are configuration, not logic; real values are confirmed
 * with live calls once keys exist (see docs/decisions/spike-results.md).
 * Public: ModelRoute, DEFAULT_ROUTES.
 */
import type { DataClass, Tier } from "./types";
import type { RouteLimits } from "./quota-ledger";

export type ModelRoute = {
  key: string;
  providerId: string;
  model: string;
  tiers: readonly Tier[];
  /** Data classes this provider may receive. "secret" is never allowed anywhere. */
  allowedClasses: readonly DataClass[];
  isToolCapable: boolean;
  maxInputTokens: number;
  limits: RouteLimits;
  /** Lower comes first. */
  order: number;
};

const PERSONAL: readonly DataClass[] = ["public", "personal", "sensitive"];

export const DEFAULT_ROUTES: readonly ModelRoute[] = [
  {
    key: "groq-small",
    providerId: "groq",
    model: "openai/gpt-oss-20b",
    tiers: ["guard", "light"],
    allowedClasses: PERSONAL,
    isToolCapable: true,
    maxInputTokens: 6000,
    limits: { requestsPerDay: 1000, tokensPerDay: 200_000 },
    order: 1,
  },
  {
    key: "groq-large",
    providerId: "groq",
    model: "openai/gpt-oss-120b",
    tiers: ["standard", "deep"],
    allowedClasses: PERSONAL,
    isToolCapable: true,
    maxInputTokens: 6000,
    limits: { requestsPerDay: 1000, tokensPerDay: 200_000 },
    order: 1,
  },
  {
    key: "cloudflare",
    providerId: "cloudflare",
    model: "glm-4.7-flash",
    tiers: ["guard", "light", "standard", "deep"],
    allowedClasses: PERSONAL,
    isToolCapable: true,
    maxInputTokens: 6000,
    limits: { requestsPerDay: 5000, tokensPerDay: 100_000 },
    order: 2,
  },
  {
    key: "gemini-public",
    providerId: "gemini",
    model: "gemini-flash",
    tiers: ["light", "standard"],
    allowedClasses: ["public"],
    isToolCapable: true,
    maxInputTokens: 30_000,
    limits: { requestsPerDay: 500, tokensPerDay: 500_000 },
    order: 3,
  },
];
