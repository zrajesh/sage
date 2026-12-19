/**
 * Calendar tools (PRD CAL; TOOL; ACT; ADR-059). Reads run automatically once Google is connected
 * and the Calendar source is on; their results are untrusted (invitations carry other people's
 * text) and personal. Creating and changing an event are external writes: approved by default,
 * and the owner may relax them per tool ("configurable" in CAL). Cancelling an event notifies its
 * guests, so it is sensitive: approved every time. Every change acts outside Sage, so it needs the
 * owner's explicit request. Public: createCalendarTools(depsFor), CALENDAR_TOOL_IDS.
 */
import * as z from "zod/mini";
import { defineTool, type Tool } from "@/server/modules/tools/service";
import {
  cancelEvent,
  createEvent,
  listConflicts,
  listEvents,
  listUpcoming,
  updateEvent,
  type CalendarDeps,
} from "./service";

const READ_TIMEOUT_MS = 15_000;
const WRITE_TIMEOUT_MS = 20_000;
const MAX_ATTENDEES = 50;
const MAX_EVENT_HOURS = 24;

type DepsFor = (userId: string) => CalendarDeps;

const id = z.string().check(z.regex(/^[A-Za-z0-9_-]{1,200}$/u, "Not a valid event ID."));
const etag = z.string().check(z.minLength(1), z.maxLength(200));
const dateTime = z.iso.datetime({ offset: true });
const range = z.object({ from: dateTime, to: dateTime });
const response = z.enum(["accepted", "tentative", "declined", "needs_action"]);
const brief = z.object({ id: z.string(), title: z.string(), start: z.string(), end: z.string() });
const event = z.extend(brief, {
  description: z.string(),
  location: z.string(),
  isAllDay: z.boolean(),
  isBusy: z.boolean(),
  status: z.enum(["confirmed", "tentative", "cancelled"]),
  organizer: z.string(),
  attendees: z.array(z.object({ email: z.string(), response })),
  ownResponse: response,
  etag: z.string(),
});

const fields = {
  title: z.string().check(z.trim(), z.minLength(1), z.maxLength(250)),
  description: z.string().check(z.maxLength(8000)),
  location: z.string().check(z.maxLength(500)),
  start: dateTime,
  end: dateTime,
  attendees: z.array(z.email()).check(z.maxLength(MAX_ATTENDEES)),
};

/** An event ends after it starts and lasts at most a day. */
function isSpanValid(value: { start?: string | undefined; end?: string | undefined }): boolean {
  const { start, end } = value;
  if (start === undefined || end === undefined) {
    return true;
  }
  const span = Date.parse(end) - Date.parse(start);
  return span > 0 && span <= MAX_EVENT_HOURS * 3_600_000;
}

const spanRule = { error: "End must be after start, within a day.", path: ["end"] };
const newEvent = z.object(fields).check(z.refine(isSpanValid, spanRule));
const changes = z.partial(z.object(fields)).check(
  z.refine((value) => Object.keys(value).length > 0, { error: "Change at least one field." }),
  z.refine(isSpanValid, spanRule),
);

const readBase = {
  version: 1,
  permission: "calendar:read",
  retry: { attempts: 2 },
  idempotency: "not_needed",
  audit: "outcome",
  risk: "read",
  timeoutMs: READ_TIMEOUT_MS,
  outputTrust: "untrusted",
  hasEgress: false,
  effect: "none",
  source: "calendar",
} as const;

const writeBase = {
  version: 1,
  permission: "calendar:act",
  retry: { attempts: 1 },
  idempotency: "required",
  audit: "action",
  timeoutMs: WRITE_TIMEOUT_MS,
  outputTrust: "trusted",
  hasEgress: true,
  effect: "act",
  source: "calendar",
} as const;

function readTools(depsFor: DepsFor): Tool[] {
  return [
    defineTool({
      ...readBase,
      id: "calendar.list_events",
      description: "List the owner's events between two times (up to 31 days).",
      input: range,
      output: z.array(event),
      execute: (input, { userId }) => listEvents(depsFor(userId), input),
    }),
    defineTool({
      ...readBase,
      id: "calendar.find_conflicts",
      description: "List overlapping events between two times (up to 31 days).",
      input: range,
      output: z.array(z.object({ first: brief, second: brief, overlapMinutes: z.number() })),
      execute: (input, { userId }) => listConflicts(depsFor(userId), input),
    }),
    defineTool({
      ...readBase,
      id: "calendar.upcoming",
      description: "List meetings that start within the next minutes.",
      input: z.object({
        minutes: z.int().check(z.gte(1), z.lte(24 * 60)),
      }),
      output: z.array(brief),
      execute: (input, { userId }) => listUpcoming(depsFor(userId), input.minutes),
    }),
  ];
}

function writeTools(depsFor: DepsFor): Tool[] {
  return [
    defineTool({
      ...writeBase,
      id: "calendar.create_event",
      description: "Create an event and invite its guests. Needs the owner's approval.",
      risk: "external_write",
      input: newEvent,
      output: event,
      execute: (input, { userId }) => createEvent(depsFor(userId), input),
    }),
    defineTool({
      ...writeBase,
      id: "calendar.update_event",
      description: "Change fields of an event read earlier (by its etag). Needs approval.",
      risk: "external_write",
      input: z.object({ id, etag, changes }),
      output: event,
      execute: (input, { userId }) => updateEvent(depsFor(userId), input),
    }),
    defineTool({
      ...writeBase,
      id: "calendar.cancel_event",
      description: "Cancel an event and notify its guests. Always needs the owner's approval.",
      risk: "sensitive",
      input: z.object({ id, etag }),
      output: z.object({ isCancelled: z.literal(true) }),
      execute: async (input, { userId }) => {
        await cancelEvent(depsFor(userId), input);
        return { isCancelled: true as const };
      },
    }),
  ];
}

export function createCalendarTools(depsFor: DepsFor): Tool[] {
  return [...readTools(depsFor), ...writeTools(depsFor)];
}

export const CALENDAR_TOOL_IDS = [
  "calendar.list_events",
  "calendar.find_conflicts",
  "calendar.upcoming",
  "calendar.create_event",
  "calendar.update_event",
  "calendar.cancel_event",
] as const;
