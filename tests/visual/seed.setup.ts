/**
 * Visual comparison seed. Responsibility: after global setup empties the test database, create the
 * same synthetic project, task, memory and automation every run, so lists and detail screens look
 * the same each time and can be compared with the approved images.
 */
import { writeFileSync } from "node:fs";
import { expect, test as setup } from "@playwright/test";
import * as z from "zod/mini";
import { BASE } from "../helpers/screens";
import { VISUAL_SEED_FILE, VISUAL_SESSION_FILE } from "./seed-file";

const created = z.object({ id: z.string() });

setup("seed the screens with fixed synthetic rows", async ({ request }) => {
  const signIn = await request.post(`${BASE}/api/v1/auth/test-sign-in`, {
    headers: { origin: BASE },
  });
  expect(signIn.status()).toBe(200);
  const headers = () => ({ origin: BASE, "idempotency-key": crypto.randomUUID() });
  const project = await request.post(`${BASE}/api/v1/projects`, {
    headers: headers(),
    data: { name: "Garden plan with a long name that has to wrap cleanly on phones" },
  });
  const task = await request.post(`${BASE}/api/v1/tasks`, {
    headers: headers(),
    data: { title: "Order seeds with a deliberately long title to test wrapping on phones" },
  });
  const memory = await request.post(`${BASE}/api/v1/memories`, {
    headers: { origin: BASE },
    data: { content: "Prefers short morning summaries", memoryType: "profile" },
  });
  const automation = await request.post(`${BASE}/api/v1/automations`, {
    headers: headers(),
    data: {
      name: "Weekday planning",
      trigger: { type: "schedule", schedule: { frequency: "weekdays", time: "08:00" } },
      action: { type: "create_task", title: "Plan the day" },
      permissions: ["create_tasks"],
    },
  });
  expect(project.status()).toBe(201);
  expect(task.status()).toBe(201);
  expect(memory.ok()).toBe(true);
  expect(automation.status()).toBe(201);
  const detailScreens = {
    project: `/projects/${created.parse(await project.json()).id}`,
    task: `/tasks/${created.parse(await task.json()).id}`,
    automation: `/automations/${created.parse(await automation.json()).id}`,
  };
  writeFileSync(VISUAL_SEED_FILE, JSON.stringify(detailScreens));
  await request.storageState({ path: VISUAL_SESSION_FILE });
});
