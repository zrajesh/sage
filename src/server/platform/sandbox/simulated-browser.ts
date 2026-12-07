/**
 * Simulated browser for development and tests (ADV-3; ADR-087): reads the simulated web through
 * the real guarded fetcher, so the HTTPS, private-address and redirect rules run as in production,
 * and adds the owner's allowed list on every hop (name lookups and requests alike, so a redirect or
 * an address literal cannot leave the list). Form submissions are answered by the simulated web
 * and recorded, never sent anywhere. Each call starts fresh: no cookies or state are kept.
 * Public: createSimulatedBrowser(), formProblem, matchesExpected.
 */
import {
  checkedUrl,
  createGuardedFetcher,
  FetchRefusedError,
  publicAddressOf,
  type PageFetcher,
  type Resolver,
} from "@/server/platform/net/guarded-fetch";
import {
  SIMULATED_FORM_REPLIES,
  simulatedResolve,
  simulatedTransport,
} from "@/server/platform/net/simulated-web";
import {
  BROWSER_LIMITS,
  type Browser,
  type BrowseResult,
  type BrowserForm,
  type ExpectedForm,
  type OpenPageRequest,
  type SubmitFormRequest,
} from "./browser-types";
import { isAllowedHost } from "./host-policy";
import { readPage } from "./page-reader";

const NOT_LISTED = "That site is not on your allowed list.";
const { maxTextChars, maxFieldValueChars } = BROWSER_LIMITS;

/** Read through a function so a check after an await is not narrowed away. */
function isStopped(signal: AbortSignal | undefined): boolean {
  return signal?.aborted ?? false;
}

export type SimulatedSubmission = {
  action: string;
  method: "get" | "post";
  fields: Record<string, string>;
};

type Loaded = { result: BrowseResult; forms: BrowserForm[] };

/** The simulator keeps only the latest submissions, for tests and the development console. */
const MAX_RECORDED = 100;

function listedResolver(allowedHosts: readonly string[]): Resolver {
  return async (hostname) => {
    if (!isAllowedHost(hostname, allowedHosts)) throw new FetchRefusedError(NOT_LISTED);
    return await simulatedResolve(hostname);
  };
}

function fetcherFor(allowedHosts: readonly string[]): PageFetcher {
  return createGuardedFetcher({
    resolve: listedResolver(allowedHosts),
    // Address literals skip the lookup, so the request itself is checked too.
    transport: async (hop) => {
      if (!isAllowedHost(hop.url.hostname, allowedHosts)) throw new FetchRefusedError(NOT_LISTED);
      return await simulatedTransport(hop);
    },
  });
}

function failure(error: unknown): BrowseResult {
  if (error instanceof FetchRefusedError) {
    const { kind, message } = error;
    return { status: kind, message };
  }
  return { status: "unavailable", message: "That page could not be opened." };
}

function pageOf(html: string, url: string, mediaType: string): Loaded {
  if (mediaType === "text/html") {
    const page = readPage(html, url);
    return { result: { status: "ok", page }, forms: page.forms };
  }
  const isTruncated = html.length > maxTextChars;
  const text = html.slice(0, maxTextChars);
  const page = { url, title: "", text, isTruncated, links: [], forms: [] };
  return { result: { status: "ok", page }, forms: [] };
}

async function load(
  url: string,
  allowedHosts: readonly string[],
  signal?: AbortSignal,
): Promise<Loaded> {
  try {
    const fetcher = fetcherFor(allowedHosts);
    const { bytes, url: finalUrl, mediaType } = await fetcher.fetch(url, { signal });
    return pageOf(new TextDecoder().decode(bytes), finalUrl, mediaType);
  } catch (error) {
    return { result: failure(error), forms: [] };
  }
}

/** Why the values do not fit the form, or undefined when they do. */
export function formProblem(
  form: BrowserForm,
  fields: Readonly<Record<string, string>>,
): string | undefined {
  const { isBlocked, fields: formFields, fixedValues } = form;
  if (isBlocked) {
    return "This form asks for a password or a file, or sets more data than Sage can show you.";
  }
  for (const [name, value] of Object.entries(fields)) {
    if (Object.hasOwn(fixedValues, name)) return "A field the page sets itself cannot be filled.";
    const options = formFields.find((candidate) => candidate.name === name)?.options;
    if (!formFields.some((candidate) => candidate.name === name)) {
      return `The form has no field named "${name}".`;
    }
    if (value.length > maxFieldValueChars) return `"${name}" is too long.`;
    if (options !== undefined && !options.includes(value)) {
      return `"${name}" must be one of: ${options.join(", ")}.`;
    }
  }
  const missing = formFields.find(
    ({ name, isRequired }) => isRequired && !(Object.hasOwn(fields, name) && fields[name]?.trim()),
  );
  return missing === undefined ? undefined : `"${missing.name}" is required.`;
}

const CHANGED =
  "The form on the page is not the one you approved (its address, method or fixed values " +
  "changed). Open the page again.";

/** True when the page's form is exactly what was approved: action, method and fixed values. */
export function matchesExpected(form: BrowserForm, expected: ExpectedForm): boolean {
  const { action, method, fixedValues } = form;
  const { action: approvedAction, method: approvedMethod, fixedValues: approved } = expected;
  const sameAction = action === approvedAction && method === approvedMethod;
  const expectedEntries = Object.entries(approved);
  return (
    sameAction &&
    expectedEntries.length === Object.keys(fixedValues).length &&
    expectedEntries.every(
      ([name, value]) => Object.hasOwn(fixedValues, name) && fixedValues[name] === value,
    )
  );
}

async function send(input: {
  form: BrowserForm;
  values: Record<string, string>;
  allowedHosts: readonly string[];
  record: (submission: SimulatedSubmission) => void;
  signal: AbortSignal | undefined;
}): Promise<BrowseResult> {
  const { form, values, allowedHosts, record, signal } = input;
  const { action, method } = form;
  try {
    const target = checkedUrl(action);
    // An address literal skips the lookup, so the action's host is checked against the list here.
    if (!isAllowedHost(target.hostname, allowedHosts)) throw new FetchRefusedError(NOT_LISTED);
    await publicAddressOf(target, listedResolver(allowedHosts));
    if (method === "get") {
      target.search = new URLSearchParams(values).toString();
      const { result } = await load(target.toString(), allowedHosts, signal);
      if (result.status === "ok") record({ action, method, fields: values });
      return result;
    }
    const reply = SIMULATED_FORM_REPLIES[target.toString()];
    if (reply === undefined)
      return { status: "unavailable", message: "The site did not accept the form." };
    record({ action, method, fields: values });
    return pageOf(reply, target.toString(), "text/html").result;
  } catch (error) {
    return failure(error);
  }
}

export function createSimulatedBrowser(): Browser & { submissions(): SimulatedSubmission[] } {
  const submitted: SimulatedSubmission[] = [];
  const cancelled: BrowseResult = { status: "unavailable", message: "The browser was stopped." };

  return {
    async open({ url, allowedHosts, signal }: OpenPageRequest) {
      if (isStopped(signal)) return cancelled;
      return (await load(url, allowedHosts, signal)).result;
    },
    async submitForm(request: SubmitFormRequest) {
      const { url, allowedHosts, signal, formIndex, expected, fields } = request;
      if (isStopped(signal)) return cancelled;
      const { result, forms } = await load(url, allowedHosts, signal);
      if (result.status !== "ok") return result;
      const form = forms[formIndex];
      if (form === undefined)
        return { status: "invalid_form", message: "There is no such form on the page." };
      if (!matchesExpected(form, expected)) return { status: "invalid_form", message: CHANGED };
      const problem = formProblem(form, fields);
      if (problem !== undefined) return { status: "invalid_form", message: problem };
      if (isStopped(signal)) return cancelled;
      const values = { ...form.fixedValues, ...fields };
      const record = (submission: SimulatedSubmission) => {
        submitted.push(submission);
        if (submitted.length > MAX_RECORDED) submitted.shift();
      };
      return await send({ form, values, allowedHosts, record, signal });
    },
    submissions: () => submitted.map((submission) => ({ ...submission })),
  };
}
