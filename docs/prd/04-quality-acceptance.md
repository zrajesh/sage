# PRD 04: Quality and acceptance

## 1. Non-functional requirements

| Area                                | Target                                                                             | How it is checked                                                                  |
| ----------------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| API latency, warm, excluding models | p99 300 ms or less (the specification's floor is p95 under 500 ms)                 | Load test and request logs                                                         |
| Cold start                          | Measured and reported; skeleton visible at once                                    | Test after idle period                                                             |
| First reply token, warm             | p95 under 3 s when quota is available                                              | Run records                                                                        |
| Availability                        | 99.5% monthly is a goal; free plans give no guarantee                              | Uptime monitor                                                                     |
| Task durability                     | No silent loss of accepted work                                                    | Interruption tests                                                                 |
| Data integrity                      | Multi-step writes are transactional                                                | Failure-injection tests                                                            |
| Security                            | Least privilege; see security document                                             | Security test suite and review                                                     |
| Observability                       | Every run and tool execution traceable                                             | Automated check                                                                    |
| Web performance                     | LCP 2.5 s, INP 200 ms, CLS 0.1; app routes 170 KB or less of first-load JavaScript | Throttled mid-range mobile lab test; field data after deployment                   |
| Accessibility                       | WCAG 2.2 AA for all main flows                                                     | Automated checks and keyboard pass                                                 |
| Browsers                            | Current Chrome, Safari, Firefox, Edge; iOS and Android                             | Playwright matrix and manual spot check                                            |
| Mobile and desktop                  | Equal quality on phones (360 px and up) and desktops (up to 2560 px)               | Screenshot and overflow tests at every target width; real devices after deployment |
| Maintainability                     | Module boundaries enforced by lint                                                 | CI                                                                                 |
| Extensibility                       | A new tool needs no change to the agent loop                                       | Review                                                                             |
| Recovery                            | Restore from backup rehearsed                                                      | Restore test                                                                       |
| Cost                                | Zero within free limits; hard stop before any paid use                             | Quota ledger                                                                       |

## 2. Definition of done for a feature

1. Acceptance checks pass in the running app, driven through a browser.
2. Loading, data, empty, error and refreshing states work.
3. The screen matches its spec in the [design system](../design/04-screens.md) and passes the
   [UI review checklist](../design/00-principles.md#4-ui-review-checklist) in light and dark themes at
   every phone, tablet and desktop width listed in the design system. Mobile quality must equal
   desktop quality.
4. Code meets the [coding standards](../engineering/coding-standards.md) and passes all review gates.
5. Tests are in the same change; permission and mutation paths are fully covered.
6. Authorization is tested with a second user's records.
7. No lint, type, test or secret-scan failure.
8. Documentation and progress file updated.
9. Anything tested only with mocks is listed as such.

## 3. Release checklist and traceability

| Release condition (from the specification) | Requirements                    |
| ------------------------------------------ | ------------------------------- |
| Persistent conversations                   | CHAT-1, CHAT-2, CHAT-4          |
| Structured user profile                    | ACC-4, ONB-1                    |
| Persistent memory                          | MEM-1 to MEM-9                  |
| Context-aware responses                    | AGT-2                           |
| Project and task management                | PRJ, TSK                        |
| Internal tool calling                      | AGT-4, TOOL                     |
| Document ingestion and retrieval           | KB                              |
| GitHub, Gmail, Calendar                    | GH, GML, CAL                    |
| Tool permission management                 | TOOL-3, INT                     |
| Human approval for sensitive actions       | TOOL-4, TOOL-5, CHAT-6          |
| Background execution and tracking          | WF                              |
| Daily briefing and weekly review           | BRF                             |
| Agent tracing and evaluation               | AGT-8, ADV-6, HOME-3            |
| Backup and recovery                        | Reliability document, section 7 |
| Secure credential management               | Security document, section 5    |

Also required: AUT, NTF, PRO, RSH, SHOP, MSG, ACT, ENG, MCP, ADV, HOME, ACC-5, ACC-6, CHAT-9.

## 4. Final report contents

For every requirement ID: **passed live**, **passed with mocks only**, **needs deployment to verify**,
or **failed**. The build is announced as complete only when nothing is failed. The other two
categories are listed plainly.
