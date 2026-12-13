/**
 * GitHub webhooks (PRD GH-3; architecture 02, 06 and 07; ADR-057). Responsibility: accept only
 * deliveries signed with the webhook secret, keep the three events Sage acts on (a pull request or
 * issue opened, a check that failed) for owners who chose the repository, and record each delivery
 * once per owner. Everything else is acknowledged and dropped. Titles are untrusted provider text
 * and are stored as data only, cut to 300 characters; they never reach automations, which learn only
 * that something arrived. Public: receiveGithubWebhook.
 */
import { z } from "zod";
import type { Db } from "@/server/platform/db/tx";
import { withOwner } from "@/server/platform/db/with-owner";
import { isValidWebhookSignature } from "@/server/platform/github/webhook-signature";
import { errors } from "@/server/platform/http/api-error";
import { queueArrivalRuns } from "@/server/modules/automations/arrivals";
import { insertWebhookEvent, ownersOfRepository, type WebhookEventKind } from "./repository";

const TITLE_LIMIT = 300;
const FAILED_CONCLUSIONS = new Set(["failure", "timed_out"]);

const repositorySchema = z.object({ full_name: z.string().min(1).max(201) });
const numbered = z.object({ number: z.number().int().positive(), title: z.string() });

const pullRequestEvent = z.object({
  action: z.literal("opened"),
  repository: repositorySchema,
  pull_request: numbered,
});
const issueEvent = z.object({
  action: z.literal("opened"),
  repository: repositorySchema,
  issue: numbered,
});
const checkRunEvent = z.object({
  action: z.literal("completed"),
  repository: repositorySchema,
  check_run: z.object({ name: z.string(), conclusion: z.string().nullable() }),
});

type Relevant = {
  kind: WebhookEventKind;
  repository: string;
  number: number | null;
  title: string;
};

function pullRequestOpened(payload: unknown): Relevant | undefined {
  const { success, data } = pullRequestEvent.safeParse(payload);
  if (!success) {
    return undefined;
  }
  const { repository, pull_request: pull } = data;
  const { number, title } = pull;
  return { kind: "pull_request_opened", repository: repository.full_name, number, title };
}

function issueOpened(payload: unknown): Relevant | undefined {
  const { success, data } = issueEvent.safeParse(payload);
  if (!success) {
    return undefined;
  }
  const { repository, issue } = data;
  const { number, title } = issue;
  return { kind: "issue_opened", repository: repository.full_name, number, title };
}

function checkFailed(payload: unknown): Relevant | undefined {
  const { success, data } = checkRunEvent.safeParse(payload);
  if (!success) {
    return undefined;
  }
  const { repository, check_run: check } = data;
  const { name, conclusion } = check;
  if (conclusion === null || !FAILED_CONCLUSIONS.has(conclusion)) {
    return undefined;
  }
  return { kind: "check_failed", repository: repository.full_name, number: null, title: name };
}

/** GitHub event header to the reader of the one kind Sage keeps from it. */
const READERS: Record<string, (payload: unknown) => Relevant | undefined> = {
  pull_request: pullRequestOpened,
  issues: issueOpened,
  check_run: checkFailed,
};

/** The event Sage keeps from this delivery, or undefined when it is not one of the three. */
function relevantEvent(event: string, payload: unknown): Relevant | undefined {
  return Object.hasOwn(READERS, event) ? READERS[event]?.(payload) : undefined;
}

function parseJson(body: string): unknown {
  try {
    return JSON.parse(body) as unknown;
  } catch {
    throw errors.invalidInput("The delivery is not JSON.");
  }
}

export type WebhookResult = { status: "recorded" | "duplicate" | "ignored" };

export async function receiveGithubWebhook(input: {
  db: Db;
  secret: string | undefined;
  body: string;
  signature: string | null;
  event: string | null;
  deliveryId: string | null;
  now: Date;
}): Promise<WebhookResult> {
  const { db, secret = "", body, signature, event, deliveryId, now } = input;
  if (!isValidWebhookSignature({ secret, body, signature })) {
    throw errors.unauthenticated();
  }
  if (deliveryId === null || deliveryId.length === 0 || deliveryId.length > 100) {
    throw errors.invalidInput("Missing delivery ID.");
  }
  const relevant = relevantEvent(event ?? "", parseJson(body));
  if (relevant === undefined) {
    return { status: "ignored" };
  }
  const { repository, title } = relevant;
  const owners = await ownersOfRepository(db, repository);
  if (owners.length === 0) {
    return { status: "ignored" };
  }
  let isRecorded = false;
  for (const userId of owners) {
    const row = {
      ...relevant,
      userId,
      deliveryId,
      title: title.slice(0, TITLE_LIMIT),
      receivedAt: now,
    };
    // A new event starts the owner's GitHub automations in the same transaction (AUT-1, ADR-116).
    const isNew = await withOwner(db, userId, async (tx) => {
      if (!(await insertWebhookEvent(tx, row))) return false;
      await queueArrivalRuns(tx, { userId, event: "github_activity", at: now });
      return true;
    });
    isRecorded = isNew || isRecorded;
  }
  return { status: isRecorded ? "recorded" : "duplicate" };
}
