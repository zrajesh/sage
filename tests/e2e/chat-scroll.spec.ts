import { expect, test, type Page } from "@playwright/test";

const BASE = "http://localhost:3201";
test.use({ baseURL: BASE });

async function signIn(page: Page) {
  const response = await page.request.post("/api/v1/auth/test-sign-in", {
    headers: { origin: BASE },
  });
  expect(response.status()).toBe(200);
}

async function startChat(page: Page) {
  await signIn(page);
  await page.goto("/chat");
  await page.getByRole("button", { name: "New chat" }).first().click();
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
}

async function send(page: Page, text: string) {
  await page.getByLabel("Message", { exact: true }).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
}

/** Hands this page's reply streams to the app one frame at a time, so a reply takes a few seconds. */
async function slowReplyStreams(page: Page) {
  await page.evaluate(() => {
    const original = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const response = await original(input, init);
      const url = input instanceof Request ? input.url : String(input);
      if (init?.method !== "POST" || !url.endsWith("/messages")) return response;
      const frames = (await response.text()).split("\n\n").filter((frame) => frame !== "");
      const encoder = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          await new Promise((resolve) => setTimeout(resolve, 120));
          const frame = frames.shift();
          if (frame === undefined) controller.close();
          else controller.enqueue(encoder.encode(`${frame}\n\n`));
        },
      });
      const { status, headers } = response;
      return new Response(body, { status, headers });
    };
  });
}

const distanceFromEnd = (page: Page) =>
  page.evaluate(
    () => document.documentElement.scrollHeight - (window.scrollY + window.innerHeight),
  );

test("a chat opens at its newest message and a reply never pulls a reader back down", async ({
  page,
}) => {
  const tag = `scroll-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const long = Array.from({ length: 40 }, (_, line) => `${tag} line ${line + 1}`).join("\n");
  await startChat(page);
  await send(page, long);
  const messages = page.getByRole("list", { name: "Messages" });
  const region = page.getByTestId("reply-announcer");
  await expect(region).toHaveText("Reply complete");
  await page.reload();
  await expect(messages.getByText(`${tag} line 40`).last()).toBeVisible();
  await expect.poll(() => distanceFromEnd(page)).toBeLessThanOrEqual(96);
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

  await slowReplyStreams(page);
  await send(page, long.replaceAll(tag, `${tag}-again`));
  await expect(region).toHaveText("Sage is replying");
  await expect(messages.getByText("Working…")).toHaveCount(0);
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  await expect(region).toHaveText("Reply complete", { timeout: 20_000 });
  expect(await page.evaluate(() => window.scrollY)).toBeLessThan(48);
});
