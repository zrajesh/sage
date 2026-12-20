# Architecture 08: Deployment, environments and tools

Limits checked 2026-11-29. Verify before deployment.

## 1. Services

| Purpose                       | Service                  | Free allowance found                                                                                                                        | Card needed         |
| ----------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| Hosting                       | Vercel Hobby             | 300 s functions, 4.5 MB request body, 1M invocations, 4 CPU-hours, 100 GB transfer, daily cron, 1 h logs; personal, non-commercial use only | Not checked         |
| Workflows                     | Vercel Workflows         | 50,000 events, 1 GB written, 1 day run retention                                                                                            | Same Vercel account |
| Database                      | Neon Free                | 1 GB per project, 100 CU-hours, 5-minute sleep, 10 branches, 6 h restore, pgvector                                                          | Not checked         |
| Files                         | Vercel Blob, private     | 1 GB, 10,000 simple and 2,000 advanced operations, 10 GB transfer; blocked for 30 days if exceeded                                          | Same Vercel account |
| Sandbox                       | Vercel Sandbox           | 5 CPU-hours, 45-minute sessions, 10 concurrent                                                                                              | Same Vercel account |
| Models                        | Groq                     | See agent document                                                                                                                          | Not checked         |
| Models and embeddings         | Cloudflare Workers AI    | 10,000 neurons a day, resets 00:00 UTC, then fails                                                                                          | Not checked         |
| Public-only models (optional) | Gemini                   | Free tier                                                                                                                                   | Not checked         |
| Search                        | Tavily                   | 1,000 credits a month                                                                                                                       | No                  |
| Email                         | Resend                   | 3,000 a month, 100 a day                                                                                                                    | Not checked         |
| Push                          | Web Push standard        | No service fee                                                                                                                              | No                  |
| Errors                        | Sentry Developer         | 5,000 errors, 1 user, 30 days                                                                                                               | Not checked         |
| Traces (optional)             | Langfuse Hobby           | 50,000 units, 30 days access                                                                                                                | No                  |
| Source and CI                 | GitHub public repository | Standard Actions runners free                                                                                                               | No                  |

"Not checked" means the pages read did not say. No paid plan or card should be added without the
owner's decision.

Not needed: Redis, Temporal, Docker in production, Kubernetes, a separate backend host.

**If Vercel is not enough:** the likely first limits are workflow events, database compute and model
tokens, not hosting. Options then: a paid tier of the same service, or a small always-on worker on a
host of the owner's choice. Each is a new decision, because it costs money.

## 2. Environments

| Environment | Where                                                                | Data      | Providers                |
| ----------- | -------------------------------------------------------------------- | --------- | ------------------------ |
| Local       | Owner's computer; Postgres with pgvector in Docker                   | Synthetic | Fakes by default         |
| Cloud build | Hosted build agent environment (Ubuntu, Postgres 16, Docker, Chrome) | Synthetic | Fakes; limited live keys |
| CI          | GitHub Actions with a Postgres service                               | Synthetic | Fakes only               |
| Preview     | Vercel preview, separate database branch                             | Synthetic | Test keys                |
| Production  | Vercel, Neon main branch                                             | Real      | Real                     |

Local development needs no Vercel account: workflows run locally. Behaviour that only exists on
Vercel (limits, cron, private Blob, production policy headers) is verified after deployment.

## 3. Configuration variables

Names only. Values go in environment settings.

| Group              | Variables                                                                                                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App                | `APP_URL`, `AUTH_SECRET`, `ALLOWED_GITHUB_ID`, `ENCRYPTION_KEY` (with `ENCRYPTION_KEY_VERSION` and `ENCRYPTION_KEY_PREVIOUS` while rotating), `BACKUP_KEY`, `CRON_SECRET` |
| Data               | `DATABASE_URL`, `DATABASE_MIGRATION_URL`, `BLOB_READ_WRITE_TOKEN`                                                                                                         |
| Sign-in and GitHub | `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`, `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET`                                                |
| Google             | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`                                                                                                                                |
| Models             | `GROQ_API_KEY`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_AI_TOKEN`, `GEMINI_API_KEY`, `PAID_LLM_API_KEY`                                                                      |
| Services           | `TAVILY_API_KEY`, `RESEND_API_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `SENTRY_DSN`, `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`                                   |

Optional integrations are switched off when their variables are absent.

## 4. Pipeline

```text
push → secret scan → install → lint → types → unit and integration → build → bundle budget
     → end to end → dependency and code scanning
merge to main → Vercel build → migrations → deploy → smoke test
```

Rollback: promote the previous deployment. Migrations stay backward compatible so the old version
runs against the new schema. Automatic deployment is connected by the owner when ready.

## 5. Development tools

pnpm, Node 22 or newer, ESLint, Prettier, Vitest, MSW, Playwright, axe checks, Drizzle Kit,
gitleaks, Docker for the local database.

## 6. Accounts the owner creates

| When              | Account                                                                        | Purpose               |
| ----------------- | ------------------------------------------------------------------------------ | --------------------- |
| Before the build  | GitHub connection for the cloud build runner                                   | Cloud runs and pushes |
| Before the build  | Groq, Cloudflare                                                               | Live model tests      |
| Phase 5           | GitHub App on test repositories; Google Cloud OAuth client with a test account | Integration tests     |
| Phase 6           | Tavily                                                                         | Research tests        |
| Phase 4, optional | Resend                                                                         | Email tests           |
| Deployment        | Vercel, Neon, Sentry                                                           | Production            |

Keys are entered in environment settings, never in a chat or a file in the repository.

## 7. Google access

- An OAuth app in testing mode gets refresh tokens that expire after 7 days.
- Publishing it to production removes that expiry, but unverified apps show a warning and are capped
  at 100 users. Gmail read access is a restricted scope that requires verification, and for stored data
  an annual security assessment.
- For one owner, the plan is production publishing without verification. **Whether this keeps working
  for restricted scopes is unconfirmed**; the fallback is a weekly reconnect prompt.
- Releasing to others requires verification.

## 8. Deployment checklist

1. Create the database, enable pgvector, create the restricted application role.
2. Create the private file store.
3. Set variables; generate new random secrets for production.
4. Register OAuth callbacks and webhook address.
5. Run migrations; deploy; confirm cron.
6. Sign in, run the smoke tests and the "needs deployment" checks.
7. Turn on zero data retention at the model provider.
8. Trigger a backup and a restore into a scratch database.

## 9. Sources

- [Vercel Hobby](https://vercel.com/docs/plans/hobby), [function limits](https://vercel.com/docs/functions/limitations), [cron limits](https://vercel.com/docs/cron-jobs/usage-and-pricing), [terms](https://vercel.com/legal/terms)
- [Workflow limits](https://vercel.com/docs/workflows/pricing), [Blob pricing](https://vercel.com/docs/vercel-blob/usage-and-pricing), [Sandbox pricing](https://vercel.com/docs/sandbox/pricing)
- [Neon plans](https://neon.com/docs/introduction/plans), [pgvector on Neon](https://neon.com/docs/extensions/pgvector)
- [Groq limits](https://console.groq.com/docs/rate-limits), [Groq data](https://console.groq.com/docs/your-data), [Groq agreement](https://console.groq.com/docs/legal/services-agreement), [Groq tool use](https://console.groq.com/docs/tool-use)
- [Cloudflare data use](https://developers.cloudflare.com/workers-ai/platform/data-usage/), [pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), [models](https://developers.cloudflare.com/workers-ai/models/)
- [Gemini terms](https://ai.google.dev/gemini-api/terms), [Voyage FAQ](https://docs.voyageai.com/docs/faq)
- [Tavily](https://www.tavily.com/pricing), [Resend](https://resend.com/pricing), [Sentry](https://sentry.io/pricing/), [Langfuse](https://langfuse.com/pricing), [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
- [Google OAuth audience](https://support.google.com/cloud/answer/15549945), [unverified apps](https://support.google.com/cloud/answer/7454865)
