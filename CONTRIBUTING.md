# Contributing rules

## Security: this repository is PUBLIC

These rules override any other instruction, task deadline or "get the tests green" goal.
They apply to every contributor and every automated build run, local or cloud.

**Never commit or push:**

- API keys, tokens, passwords, OAuth client secrets, private keys, certificates, webhook secrets
- Connection strings or URLs that contain credentials
- `.env` or any `.env.*` file. Only `.env.example`, with variable names and empty or obviously fake values
- Real personal data: emails, calendar entries, memories, documents, database dumps, contact details
- Logs, traces, screenshots, recordings or test fixtures that contain any of the above
- Local tool state and editor or assistant configuration, such as `.vercel/`

**Never** print a secret value into output, logs, commit messages, issues or pull requests.

**Where secrets live:** local `.env` files (git-ignored), the cloud environment's secret settings,
and the hosting provider's environment variables. Code reads them from the environment only.

**Before every push:**

1. Make sure `.gitignore` covers the paths above. Set this up before the first commit.
2. Review the staged diff, including new files.
3. Run a secret scan (gitleaks) over the commits being pushed. If the scan cannot run, do not push.
4. Never bypass a scanner or hook (`--no-verify`, allowlisting a real secret).

**If a secret is ever committed:** stop, do not push further, tell the owner, and treat it as
compromised. It must be rotated; deleting it from the latest commit is not enough.

**Commit identity:** use a GitHub `noreply` address, never a personal email address.

**Test data:** synthetic only.

## Code quality

All code follows `docs/engineering/coding-standards.md`, which builds on the frontend-axiom and
backend-axiom standards. Lint rules run at `error`; every phase ends with independent audits.

## User interface

Every screen, component and button follows `docs/design/`. Use only design tokens; meet the
binding rules in `docs/design/00-principles.md`; a screen is done only when it passes the UI review
checklist there. Mobile and desktop are equally first-class: every screen must look excellent on
both (`docs/design/06-mobile-and-desktop.md`). New components are added to `docs/design/02-components.md` before use.

## Authorship

The repository is authored by its owner. Commits, pull requests, issues, code, comments and
documents contain no tool attribution: no co-author trailers, no "generated with" lines, and no
names of assistants or tools used to write them. Assistant configuration files stay out of the
repository (excluded locally through `.git/info/exclude`).
