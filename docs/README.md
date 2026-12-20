# Sage documentation

Sage is a personal AI system that keeps context, plans, acts through controlled tools, and tells its
owner what needs attention.

**Status:** planning. Nothing is built yet. Documents are version 0.1, dated 2026-11-29.

## Product requirements

| Document                                                 | Contents                                                               |
| -------------------------------------------------------- | ---------------------------------------------------------------------- |
| [PRD overview](prd/00-overview.md)                       | Goals, users, scope, constraints, success measures                     |
| [Core features](prd/01-core-features.md)                 | Access, chat, agent, memory, knowledge, onboarding                     |
| [Work features](prd/02-work-features.md)                 | Projects, tasks, workflows, automations, notifications, briefings      |
| [Agents and integrations](prd/03-agents-integrations.md) | Tools, approvals, GitHub, Google, MCP, research, engineering, advanced |
| [Quality and acceptance](prd/04-quality-acceptance.md)   | Non-functional requirements, release checklist, traceability           |

## Architecture

| Document                                                    | Contents                                                            |
| ----------------------------------------------------------- | ------------------------------------------------------------------- |
| [System overview](architecture/01-system-overview.md)       | Components, request flows, repository layout                        |
| [Backend](architecture/02-backend.md)                       | Modules, layers, API contracts, errors, idempotency                 |
| [Data model](architecture/03-data-model.md)                 | Tables, constraints, indexes, retention                             |
| [Agent and models](architecture/04-agent-and-models.md)     | Model routing, providers, agent loop, memory, retrieval, evaluation |
| [Frontend](architecture/05-frontend.md)                     | Routes, state, streaming, performance, accessibility                |
| [Security](architecture/06-security.md)                     | Threat model, prompt injection, secrets, authorization              |
| [Reliability](architecture/07-reliability.md)               | Workflows, failure handling, quotas, observability, backups         |
| [Deployment and tools](architecture/08-deployment-tools.md) | Services, free limits, environments, CI/CD, accounts to create      |

## Engineering

| Document                                            | Contents                                          |
| --------------------------------------------------- | ------------------------------------------------- |
| [Coding standards](engineering/coding-standards.md) | Binding code quality rules, sources, review gates |

## UI design

| Document                          | Contents                                                                                  |
| --------------------------------- | ----------------------------------------------------------------------------------------- |
| [Design system](design/README.md) | Visual direction, binding UI rules, tokens, components, app shell, every screen, patterns |

## Decisions and delivery

| Document                             | Contents                                         |
| ------------------------------------ | ------------------------------------------------ |
| [Decision records](decisions/ADR.md) | What was chosen, why, and what was rejected      |
| [Build plan](delivery/build-plan.md) | Phases, tasks, testing, unattended build         |
| [Runbooks](delivery/runbooks.md)     | Backup, restore and recovery steps for the owner |

The original specification, `docs/intro.md`, is kept out of the repository until decision 4 below is
carried out. Where these documents differ from it, the decision records say why.

## Decisions approved by the owner (2026-11-29)

| #   | Question                                                                                     | Approved answer                           |
| --- | -------------------------------------------------------------------------------------------- | ----------------------------------------- |
| 1   | TypeScript instead of Python and FastAPI? ([ADR-001](decisions/ADR.md#adr-001))              | Yes                                       |
| 2   | Free model providers by default, paid models optional? ([ADR-002](decisions/ADR.md#adr-002)) | Yes, as the zero-cost constraint requires |
| 3   | May personal data go to Groq and Cloudflare, and never to training-enabled free tiers?       | Yes                                       |
| 4   | Publish `intro.md`, which names personal projects, in the public repository?                 | Remove the names first                    |
| 5   | How should Sage notify its owner?                                                            | Browser push and email                    |
