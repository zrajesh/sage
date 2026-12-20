/**
 * Validated configuration. Responsibility: read the environment once, validate it with Zod and
 * decide, per external service, whether to use the real provider or the simulator.
 * Public: loadConfig(env), getConfig(), type Config, type ProviderMode.
 * A provider is "real" only when all of its variables are present; otherwise "simulated", so the
 * app, the tests and the unattended build run without any real key. In production the core
 * secrets are mandatory and loading fails loudly instead of limping along.
 */
import * as z from "zod/mini";

const optionalText = z.pipe(
  z.optional(z.string()),
  z.transform((value) => (value === undefined || value.trim() === "" ? undefined : value.trim())),
);

const envSchema = z.object({
  NODE_ENV: z._default(z.enum(["development", "test", "production"]), "development"),
  APP_URL: z._default(z.url(), "http://localhost:3000"),
  DATABASE_URL: optionalText,
  AUTH_SECRET: optionalText,
  ENCRYPTION_KEY: optionalText,
  /** Version of ENCRYPTION_KEY; raise it by one when rotating (runbook section 2, ADR-153). */
  ENCRYPTION_KEY_VERSION: z._default(z.string().check(z.regex(/^[1-9][0-9]{0,3}$/)), "1"),
  /** The key of the version before the current one, kept until every credential is re-sealed. */
  ENCRYPTION_KEY_PREVIOUS: optionalText,
  BACKUP_KEY: optionalText,
  ALLOWED_GITHUB_ID: optionalText,
  CRON_SECRET: optionalText,
  ENABLE_TEST_SIGN_IN: z._default(z.enum(["true", "false"]), "false"),
  GITHUB_OAUTH_CLIENT_ID: optionalText,
  GITHUB_OAUTH_CLIENT_SECRET: optionalText,
  GITHUB_WEBHOOK_SECRET: optionalText,
  GOOGLE_CLIENT_ID: optionalText,
  GOOGLE_CLIENT_SECRET: optionalText,
  GROQ_API_KEY: optionalText,
  CLOUDFLARE_ACCOUNT_ID: optionalText,
  CLOUDFLARE_AI_TOKEN: optionalText,
  GEMINI_API_KEY: optionalText,
  PAID_LLM_API_KEY: optionalText,
  TAVILY_API_KEY: optionalText,
  RESEND_API_KEY: optionalText,
  VAPID_PUBLIC_KEY: optionalText,
  VAPID_PRIVATE_KEY: optionalText,
  SENTRY_DSN: optionalText,
  BLOB_READ_WRITE_TOKEN: optionalText,
  ENABLE_WEB_FETCH: z._default(z.enum(["true", "false"]), "false"),
  FILE_STORE_DIR: optionalText,
  /** Set by the hosting platform on every deployment (preview and production alike). */
  VERCEL: optionalText,
});

export type ProviderMode = "real" | "simulated";

export const PROVIDERS = [
  "groq",
  "cloudflare",
  "gemini",
  "paidModel",
  "search",
  "email",
  "push",
  "github",
  "google",
  "files",
  "web",
] as const;
export type ProviderName = (typeof PROVIDERS)[number];

export type Config = {
  environment: "development" | "test" | "production";
  appUrl: string;
  databaseUrl: string | undefined;
  authSecret: string | undefined;
  /** Keyring input for sealed credentials (ADR-056, ADR-153): pass it to createKeyring. */
  encryption: {
    secret: string | undefined;
    currentVersion: number;
    previous: Readonly<Record<number, string>>;
  };
  /** Seals the daily backups (ADR-150, ADR-151); without it outside production no backup is taken. */
  backupKey: string | undefined;
  allowedGithubId: string | undefined;
  /** Bearer secret the platform cron sends to `/api/v1/cron/daily`; the route refuses all without it. */
  cronSecret: string | undefined;
  /** Set only when real GitHub sign-in is configured (client ID and secret both present). */
  githubClientId: string | undefined;
  /** Secret GitHub signs webhook deliveries with; without it every delivery is refused. */
  githubWebhookSecret: string | undefined;
  /** Directory of the simulated file store (development and tests only). */
  fileStoreDir: string;
  /** Test-only sign-in. Always false in production, whatever the variable says. */
  isTestSignInEnabled: boolean;
  /**
   * The simulated sandbox runs code in a local process; it is a stand-in, so only a local
   * development or test machine may use it, never any hosted deployment (ADR-086).
   */
  isSimulatedSandboxAllowed: boolean;
  providers: Record<ProviderName, ProviderMode>;
};

export class ConfigError extends Error {
  readonly code = "config_invalid";
}

type Env = z.infer<typeof envSchema>;

function modeOf(...values: (string | undefined)[]): ProviderMode {
  return values.every((value) => value !== undefined) ? "real" : "simulated";
}

function providerModes(env: Env): Record<ProviderName, ProviderMode> {
  const {
    GROQ_API_KEY,
    CLOUDFLARE_ACCOUNT_ID,
    CLOUDFLARE_AI_TOKEN,
    GEMINI_API_KEY,
    PAID_LLM_API_KEY,
    TAVILY_API_KEY,
    RESEND_API_KEY,
    VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY,
    GITHUB_OAUTH_CLIENT_ID,
    GITHUB_OAUTH_CLIENT_SECRET,
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    BLOB_READ_WRITE_TOKEN,
    ENABLE_WEB_FETCH,
    NODE_ENV,
  } = env;
  return {
    groq: modeOf(GROQ_API_KEY),
    cloudflare: modeOf(CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_AI_TOKEN),
    gemini: modeOf(GEMINI_API_KEY),
    paidModel: modeOf(PAID_LLM_API_KEY),
    search: modeOf(TAVILY_API_KEY),
    email: modeOf(RESEND_API_KEY),
    push: modeOf(VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY),
    github: modeOf(GITHUB_OAUTH_CLIENT_ID, GITHUB_OAUTH_CLIENT_SECRET),
    google: modeOf(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET),
    files: modeOf(BLOB_READ_WRITE_TOKEN),
    // Fetching public pages needs no key; it stays simulated in development and tests so no
    // request leaves the machine unless asked for.
    web: NODE_ENV === "production" || ENABLE_WEB_FETCH === "true" ? "real" : "simulated",
  };
}

const MIN_SECRET_LENGTH = 32;

function missingProductionSecrets(env: Env): string[] {
  const { DATABASE_URL, AUTH_SECRET, ENCRYPTION_KEY, ALLOWED_GITHUB_ID, CRON_SECRET } = env;
  const { BACKUP_KEY } = env;
  const required = {
    DATABASE_URL,
    AUTH_SECRET,
    ENCRYPTION_KEY,
    BACKUP_KEY,
    ALLOWED_GITHUB_ID,
    CRON_SECRET,
  };
  const missing = Object.entries(required)
    .filter(([, value]) => value === undefined)
    .map(([name]) => name);
  const { ENCRYPTION_KEY_PREVIOUS } = env;
  const secrets = [AUTH_SECRET, ENCRYPTION_KEY, ENCRYPTION_KEY_PREVIOUS, BACKUP_KEY, CRON_SECRET];
  const weak = secrets.some((secret) => secret !== undefined && secret.length < MIN_SECRET_LENGTH);
  return weak ? [...missing, `secrets shorter than ${MIN_SECRET_LENGTH} characters`] : missing;
}

function encryptionOf(env: Env): Config["encryption"] {
  const { ENCRYPTION_KEY, ENCRYPTION_KEY_VERSION, ENCRYPTION_KEY_PREVIOUS } = env;
  const currentVersion = Number(ENCRYPTION_KEY_VERSION);
  if (ENCRYPTION_KEY_PREVIOUS === undefined) {
    return { secret: ENCRYPTION_KEY, currentVersion, previous: {} };
  }
  if (currentVersion === 1 || ENCRYPTION_KEY_PREVIOUS === ENCRYPTION_KEY) {
    throw new ConfigError(
      "ENCRYPTION_KEY_PREVIOUS needs ENCRYPTION_KEY_VERSION above 1 and a different ENCRYPTION_KEY",
    );
  }
  return {
    secret: ENCRYPTION_KEY,
    currentVersion,
    previous: { [currentVersion - 1]: ENCRYPTION_KEY_PREVIOUS },
  };
}

function parseEnv(source: Record<string, string | undefined>): Env {
  try {
    return envSchema.parse(source);
  } catch (error) {
    if (error instanceof z.core.$ZodError) {
      const names = error.issues.map(({ path }) => path.join(".")).join(", ");
      throw new ConfigError(`Invalid environment variables: ${names}`);
    }
    throw error;
  }
}

/** Parses an environment object. Throws ConfigError naming the variables, never their values. */
export function loadConfig(source: Record<string, string | undefined>): Config {
  const env = parseEnv(source);
  const { NODE_ENV, APP_URL, DATABASE_URL, AUTH_SECRET } = env;
  const { ALLOWED_GITHUB_ID, ENABLE_TEST_SIGN_IN } = env;
  const { GITHUB_OAUTH_CLIENT_ID, GITHUB_OAUTH_CLIENT_SECRET, FILE_STORE_DIR } = env;
  const { CRON_SECRET, GITHUB_WEBHOOK_SECRET, VERCEL, BACKUP_KEY } = env;
  const isProduction = NODE_ENV === "production";
  if (isProduction) {
    if (!APP_URL.startsWith("https://")) {
      throw new ConfigError("Production APP_URL must use https");
    }
    const problems = missingProductionSecrets(env);
    if (problems.length > 0) {
      throw new ConfigError(`Production configuration incomplete: ${problems.join(", ")}`);
    }
  }
  return {
    environment: NODE_ENV,
    appUrl: APP_URL,
    databaseUrl: DATABASE_URL,
    authSecret: AUTH_SECRET,
    encryption: encryptionOf(env),
    backupKey: BACKUP_KEY,
    allowedGithubId: ALLOWED_GITHUB_ID,
    cronSecret: CRON_SECRET,
    githubClientId: GITHUB_OAUTH_CLIENT_SECRET === undefined ? undefined : GITHUB_OAUTH_CLIENT_ID,
    githubWebhookSecret: GITHUB_WEBHOOK_SECRET,
    fileStoreDir: FILE_STORE_DIR ?? ".data/files",
    isTestSignInEnabled: !isProduction && ENABLE_TEST_SIGN_IN === "true",
    isSimulatedSandboxAllowed: !isProduction && VERCEL === undefined,
    providers: providerModes(env),
  };
}

let cached: Config | undefined;

/** The process-wide configuration, loaded on first use. */
export function getConfig(): Config {
  cached ??= loadConfig(process.env);
  return cached;
}
