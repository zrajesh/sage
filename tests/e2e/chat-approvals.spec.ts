import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

/*
 * The server side (request, decision, follow-up reply) runs against Postgres in
 * tests/integration/chat-approvals.test.ts. Every e2e spec shares one signed-in owner, so switching
 * the task tool to ask first here would change the other chat specs running at the same time; this
 * spec serves the chat's saved history with a waiting call instead.
 */

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

const APPROVAL_ID = "0190a000-0000-7000-8000-00000000a001";
const TASK_ID = "0190a000-0000-7000-8000-00000000a002";

const block = (approval: { state: string } | null, status = "needs_approval") => ({
  toolId: "tasks.create",
  status,
  target: "Book the vet",
  summary:
    status === "succeeded"
      ? "Task created in the inbox, no date."
      : "Waiting for your approval before creating the task.",
  durationMs: 12,
  isExternal: false,
  link: status === "succeeded" ? { kind: "task", id: TASK_ID } : null,
  approval:
    approval === null
      ? null
      : {
          id: APPROVAL_ID,
          state: approval.state,
          risk: "medium",
          input: JSON.stringify({ title: "Book the vet", project: null }, null, 2),
          expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
        },
});

function detail(id: string, state: string, decision: "approved" | "rejected" | null) {
  const at = new Date().toISOString();
  const message = (n: number, text: { role: string; content: string }, tools: unknown[]) => ({
    id: `0190a000-0000-7000-8000-00000000b00${String(n)}`,
    ...text,
    citations: [],
    tools,
    usage: null,
    createdAt: at,
  });
  const followUp =
    decision === "approved"
      ? [
          message(
            3,
            { role: "assistant", content: 'Added the task: "Book the vet". No date is set.' },
            [block(null, "succeeded")],
          ),
        ]
      : decision === "rejected"
        ? [
            message(
              3,
              {
                role: "assistant",
                content: 'Not done: you rejected creating the task "Book the vet".',
              },
              [],
            ),
          ]
        : [];
  return {
    id,
    title: "Vet",
    isArchived: false,
    isPinned: false,
    project: null,
    document: null,
    backgroundRun: null,
    messages: [
      message(1, { role: "user", content: "Add a task to book the vet" }, []),
      message(
        2,
        { role: "assistant", content: "Waiting for your approval before creating the task." },
        [block({ state })],
      ),
      ...followUp,
    ],
  };
}

async function openWaitingChat(page: Page, decisionFor: "approved" | "rejected") {
  await signIn(page);
  await page.goto("/chat");
  await page.getByRole("button", { name: "New chat" }).first().click();
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  const id = new URL(page.url()).pathname.split("/").at(-1) ?? "";
  let decided: "approved" | "rejected" | null = null;
  const decisions: unknown[] = [];
  await page.route(`**/api/v1/approvals/${APPROVAL_ID}/decision`, async (route) => {
    decisions.push(route.request().postDataJSON());
    decided = decisionFor;
    await route.fulfill({ status: 200, json: { status: decisionFor } });
  });
  await page.route(`**/api/v1/conversations/${id}`, async (route) => {
    if (route.request().method() !== "GET") {
      await route.fallback();
      return;
    }
    const state = decided ?? "pending";
    await route.fulfill({ status: 200, json: detail(id, state, decided) });
  });
  await page.reload();
  return decisions;
}

test("a call waiting for approval shows its card in the chat, and Approve brings the follow-up", async ({
  page,
}) => {
  const decisions = await openWaitingChat(page, "approved");
  const messages = page.getByRole("list", { name: "Messages" });
  const card = messages.getByRole("region", {
    name: "Approval needed: Create the task “Book the vet”",
  });
  await expect(card).toBeVisible();
  await expect(card.getByText('"title": "Book the vet"')).toBeVisible();
  await expect(card.getByText("medium risk")).toBeVisible();
  await expect(card.getByRole("button", { name: "Approve" })).not.toBeFocused();
  await expect(page).toHaveTitle(/\S/);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations).toEqual([]);

  await card.getByRole("button", { name: "Approve" }).click();
  await expect.poll(() => decisions).toEqual([{ decision: "approved" }]);
  await expect(messages.getByText('Added the task: "Book the vet". No date is set.')).toBeVisible();
  await expect(card).toHaveCount(0);
  const blocks = messages.getByRole("button", { name: /tasks\.create/ });
  await expect(blocks.first()).toContainText("Approved");
  await expect(blocks.first()).not.toContainText("Waiting for approval");
  await expect(blocks.last()).toContainText("Completed");
});

test("Reject in the chat card brings the not-done reply and leaves no card", async ({ page }) => {
  const decisions = await openWaitingChat(page, "rejected");
  const messages = page.getByRole("list", { name: "Messages" });
  const card = messages.getByRole("region", { name: /^Approval needed/ });
  await card.getByRole("button", { name: "Reject" }).click();
  await expect.poll(() => decisions).toEqual([{ decision: "rejected" }]);
  await expect(
    messages.getByText('Not done: you rejected creating the task "Book the vet".'),
  ).toBeVisible();
  await expect(card).toHaveCount(0);
  await expect(messages.getByRole("button", { name: /tasks\.create/ })).toContainText("Rejected");
});
