import { expect, test, type Page, type Route } from "@playwright/test";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

const SERVERS = "**/api/v1/integrations/mcp/servers";

function tool(fingerprint: string, effect: "act" | "none") {
  return {
    name: "lookup",
    description: "",
    inputSchema: {},
    fingerprint: fingerprint.repeat(64),
    reviewState: fingerprint === "a" ? "new" : "changed",
    isEnabled: false,
    effect,
  };
}

function server(tools: ReturnType<typeof tool>[]) {
  return {
    id: "srv-1",
    name: "Stub tools",
    url: "https://mcp.example.test/stub",
    hasCredential: false,
    status: "active",
    lastErrorCode: null,
    lastCheckedAt: null,
    tools,
  };
}

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

test("Check again shows a changed tool with its own effect and says what was left out", async ({
  page,
}) => {
  await signIn(page);
  let current = server([tool("a", "act")]);
  await page.route(SERVERS, async (route) => {
    await route.fulfill({ json: { servers: [current] } });
  });
  const gate: { open: () => void } = { open: () => undefined };
  const held = new Promise<undefined>((resolve) => {
    gate.open = () => {
      resolve(undefined);
    };
  });
  await page.route(`${SERVERS}/srv-1/refresh`, async (route: Route) => {
    await held;
    current = server([tool("b", "act")]);
    await route.fulfill({ json: { server: current, skippedTools: 2 } });
  });
  await page.route(`${SERVERS}/srv-1/tools/lookup`, async (route) => {
    await route.fulfill({ status: 409, json: { error: { message: "Check the tool again." } } });
  });

  await page.goto("/integrations");
  const card = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Stub tools", exact: true }) });
  const row = card.getByRole("list", { name: "Tools of Stub tools" }).getByRole("listitem");
  await row.getByRole("radio", { name: "Reads only" }).click();
  await expect(row.getByRole("radio", { name: "Reads only" })).toHaveAttribute(
    "aria-checked",
    "true",
  );

  // Two writes at once: the review answering first must not end the check's progress.
  const check = card.getByRole("button", { name: "Check again" });
  await check.click();
  await expect(check).toHaveAttribute("aria-busy", "true");
  await row.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText("Check the tool again.")).toBeVisible();
  await expect(check).toHaveAttribute("aria-busy", "true");
  gate.open();

  await expect(
    page.getByText("Tools checked. 2 tools were left out: malformed or over the limits."),
  ).toBeVisible();
  await expect(row.getByText("Changed — review needed")).toBeVisible();
  // The changed version starts from the effect it declares, not the earlier choice.
  await expect(row.getByRole("radio", { name: "Acts outside Sage" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
});
