# Deployment guide (task 9.9)

How to take Sage from this repository to a private production deployment on the services chosen in
architecture 08 (Vercel Hobby, Neon Free, Vercel Blob, the free model tiers). It adds the concrete
steps to the checklist in architecture 08 section 8. Nothing here costs money; stop and decide before
any step asks for a card or a paid plan.

Values in angle brackets are placeholders. Secrets go into the hosting platform's environment
settings only, never into a file in the repository, an issue or a chat.

## 1. Read first: what is not built yet

Production refuses to start while any external provider would run on its simulator
(`src/server/platform/providers.ts`): a simulator never serves real data silently. Every feature is
built and tested against simulators because no real keys existed during the build, so the real
adapters below still have to be written, each against the provider's own documentation, and checked
with real keys. Until then a production start fails with "provider not configured", by design.

| Provider                     | Variables                                                                  | Real adapter                                                                                                             |
| ---------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Models (Groq, Cloudflare)    | `GROQ_API_KEY`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_AI_TOKEN`             | Not built. Spikes 1 and 2 (rate limits, tool support, model IDs, embedding size) run first                               |
| Embeddings (Cloudflare)      | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_AI_TOKEN`                             | Not built. A new embedding model re-indexes by itself (KB-8)                                                             |
| Sign-in and GitHub           | `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`                     | Authorise redirect built; code exchange, REST calls and token revocation not built                                       |
| GitHub webhooks              | `GITHUB_WEBHOOK_SECRET`                                                    | Built (signature check, limits, dedupe); without the secret every delivery is refused                                    |
| Google (Gmail, Calendar)     | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`                                 | Not built. Rate-limit parsing for 429 and 403 is built (`rateLimitFrom`)                                                 |
| Search (Tavily)              | `TAVILY_API_KEY`                                                           | Not built                                                                                                                |
| Email (Resend)               | `RESEND_API_KEY`                                                           | Not built                                                                                                                |
| Push (Web Push)              | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`                                    | Not built                                                                                                                |
| Private files (Vercel Blob)  | `BLOB_READ_WRITE_TOKEN`                                                    | Not built (local development keeps files in `FILE_STORE_DIR`)                                                            |
| Sandbox and browser          | The deployment's sandbox credentials                                       | Not built; hosted deployments refuse the simulated sandbox. A real browser must resolve and pin addresses before fetches |
| Public pages and MCP servers | none                                                                       | Built: the guarded fetcher and the MCP client are real in production                                                     |
| Optional: Gemini, paid model | `GEMINI_API_KEY`, `PAID_LLM_API_KEY`                                       | Not built; off when absent                                                                                               |
| Optional: errors, traces     | `SENTRY_DSN` (read, not yet sent anywhere); Langfuse keys are not read yet | Not wired                                                                                                                |

Recommended order, one provider per run with its keys in the cloud environment's secret settings:
models and embeddings, sign-in, files, GitHub, Google, search, email, push, sandbox. For each: write
the adapter behind the existing contract in `src/server/platform/<provider>/types.ts`, keep the
simulator for tests, add a contract test that replays recorded real answers, run the live check
the final report lists for it, and only then mark its requirements live.

## 2. Accounts

Create these yourself (architecture 08 section 6), on free plans:

1. Vercel (Hobby): the project, Workflows, a private Blob store, Sandbox.
2. Neon (Free): one project; the `main` branch is production, other branches are previews.
3. A GitHub OAuth app for sign-in, and a GitHub App or repository webhook on the repositories Sage may
   read.
4. A Google Cloud OAuth client (Gmail and Calendar scopes); read architecture 08 section 7 about
   testing mode and restricted scopes first.
5. Groq and Cloudflare (models), Tavily (search), Resend (email, optional), Sentry (optional).

## 3. Database

Sage uses two database roles: an **owner role** that owns the schema and runs migrations and
restores, and an **application role** the app connects as. The application role cannot change the
schema, and row-level security applies to every owner's table for it (forced, ADR-011, task 1.1).
Never let the app connect as a superuser: a superuser bypasses row-level security.

On Neon, the role that created the project is the owner role. Create the application role in the
Neon console (Roles). Then enable pgvector as the owner role and apply the migrations, which create
the schema and the `drizzle` migration record:

```sql
create extension if not exists vector;
```

```sh
DATABASE_URL='<owner role connection string, direct>' pnpm db:migrate
```

Then, still as the owner role, give the application role access to the data only. Read access to
the migration record lets backups record the schema version (runbooks section 1):

```sql
grant connect on database <database> to <app_role>;
grant usage on schema public to <app_role>;
grant select, insert, update, delete on all tables in schema public to <app_role>;
grant usage, select on all sequences in schema public to <app_role>;
grant usage on schema drizzle to <app_role>;
grant select on drizzle.__drizzle_migrations to <app_role>;
-- tables and sequences that later migrations create
alter default privileges for role <owner_role> in schema public
  grant select, insert, update, delete on tables to <app_role>;
alter default privileges for role <owner_role> in schema public
  grant usage, select on sequences to <app_role>;
```

The app never changes the schema at run time, so it needs nothing more.

These statements were checked on Postgres 16 with pgvector 0.8.0 on 2026-12-20: migrations applied as
a non-superuser owner, the application role read no rows without an owner set, and
`pnpm backup:create` ran as the application role.

Use the pooled connection string for `DATABASE_URL` (the app keeps short statement timeouts,
architecture 02) and the direct one for `DATABASE_MIGRATION_URL`. Both need `sslmode=require`.

## 4. Variables

Production refuses to start without these, or with any of the secrets shorter than 32 characters
(`src/server/platform/config/config.ts`):

| Variable            | Value                                                                               |
| ------------------- | ----------------------------------------------------------------------------------- |
| `APP_URL`           | The production address, `https://` only                                             |
| `DATABASE_URL`      | Application role, pooled                                                            |
| `AUTH_SECRET`       | New random value: `openssl rand -base64 48`                                         |
| `ENCRYPTION_KEY`    | New random value; seals stored credentials. Set `ENCRYPTION_KEY_VERSION=1`          |
| `BACKUP_KEY`        | New random value; keep a copy outside the hosting account (runbooks section 1)      |
| `CRON_SECRET`       | New random value; the platform sends it to the daily job                            |
| `ALLOWED_GITHUB_ID` | Your numeric GitHub user ID (`https://api.github.com/users/<login>`, field `id`)    |
| Provider variables  | Every provider of section 1 that production uses; each switches its real adapter on |

Also set `DATABASE_MIGRATION_URL` (owner role, direct) for migrations and restores, and
`GITHUB_WEBHOOK_SECRET` when webhooks are wanted. Never set `ENABLE_TEST_SIGN_IN` in production;
the app ignores it there anyway. Generate new secrets for production; never reuse development or
preview values. Rotation is in runbooks section 3.

## 5. Callbacks and webhook

Register these addresses with the providers, with `<APP_URL>` replaced:

| Provider            | Address                                                                                                                          |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| GitHub OAuth app    | `<APP_URL>/api/v1/auth/github/callback`                                                                                          |
| GitHub (connecting) | `<APP_URL>/api/v1/integrations/github/callback`                                                                                  |
| Google OAuth client | `<APP_URL>/api/v1/integrations/google/callback`                                                                                  |
| GitHub webhook      | `<APP_URL>/api/v1/webhooks/github` (JSON, the same secret as `GITHUB_WEBHOOK_SECRET`; events: pull requests, issues, check runs) |

## 6. Deploy

1. Import the repository in Vercel (framework Next.js, install `pnpm install --frozen-lockfile`,
   build `pnpm build`, Node 22 or newer). Leave automatic deployments off until the first manual one
   passes the checks below (architecture 08 section 4).
2. Migrate first, then deploy: `DATABASE_URL='<owner role, direct>' pnpm db:migrate` from a
   checkout of the commit being deployed. Migrations stay backward compatible, so the running
   version keeps working against the new schema.
3. Deploy. `vercel.json` registers the daily job (`/api/v1/cron/daily` at 04:00 UTC); confirm it is
   listed under the project's cron jobs.
4. Open `<APP_URL>/api/v1/health`; it answers 200 with `{"status":"ok"}` when the app runs (it
   does not touch the database; signing in in the next section does).

## 7. After the first deployment

1. Sign in with GitHub; any other account is refused (ACC-2).
2. Run onboarding, send a chat message, add a memory, upload a small document and ask about it.
3. Connect GitHub and Google with the narrowest scopes; check Integrations shows them healthy.
4. Turn on zero data retention at each model provider that offers it.
5. Take a backup and restore it into a scratch Neon branch (runbooks section 1), then delete the
   branch.
6. Work through the "needs deployment" list in `docs/delivery/final-report.md` section 3 and record
   each result there.

## 8. Rollback

Promote the previous deployment in Vercel. The schema stays as it is (migrations are backward
compatible); a broken migration is fixed by a new migration, never by editing an applied one. If
data was damaged, restore the newest good backup into a new branch and point `DATABASE_URL` and
`DATABASE_MIGRATION_URL` at it (runbooks section 1).

## 9. Preview deployments

Use a separate Neon branch, separate secrets and test keys for every provider (architecture 08
section 2). Never point a preview at the production database or reuse production secrets.
