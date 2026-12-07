/**
 * Browser contract (ADV-3; architecture 06 section 10; ADR-087). A sandboxed browser opens public
 * pages and submits forms only on hosts the owner allowed (exact match, sandbox/host-policy.ts),
 * every redirect included, with no application secrets and no cookies kept between calls. What it
 * returns is untrusted. The simulated browser (simulated-browser.ts) serves development and tests;
 * the hosted browser is added with the hosted sandbox at deployment. Public: types Browser,
 * BrowserPage, BrowserForm, BrowserFormField, BrowseResult, BROWSER_LIMITS.
 */

export const BROWSER_LIMITS = {
  /** Readable text of one page, in characters. */
  maxTextChars: 20_000,
  maxLinks: 50,
  maxForms: 5,
  maxFieldsPerForm: 20,
  /** One field value, in characters. */
  maxFieldValueChars: 2_000,
} as const;

export type BrowserFormField = {
  name: string;
  /** "text", "email", "textarea", "select", "checkbox" and so on, as the page declares it. */
  type: string;
  /** The visible label, aria-label or placeholder; empty when the page gives none. */
  label: string;
  isRequired: boolean;
  /** The allowed values of a select. */
  options?: string[];
};

export type BrowserForm = {
  /** Position on the page, used to choose the form to submit. */
  index: number;
  /** Absolute address the form sends to. */
  action: string;
  method: "get" | "post";
  /** Fields the agent may fill; hidden fields keep the page's own values and are not listed. */
  fields: BrowserFormField[];
  /** True when the form asks for a password or a file, which the browser never fills. */
  isBlocked: boolean;
};

export type BrowserPage = {
  /** Final address after redirects. */
  url: string;
  title: string;
  text: string;
  isTruncated: boolean;
  links: { text: string; url: string }[];
  forms: BrowserForm[];
};

export type BrowseResult =
  | { status: "ok"; page: BrowserPage }
  /** The address is not allowed (not https, not on the list, private); trying again cannot help. */
  | { status: "refused"; message: string }
  /** The site could not be reached or answered with an error; a retry may work. */
  | { status: "unavailable"; message: string }
  /** The form or the values given for it do not match the page. */
  | { status: "invalid_form"; message: string };

export type OpenPageRequest = {
  url: string;
  allowedHosts: readonly string[];
  signal?: AbortSignal | undefined;
};

export type SubmitFormRequest = OpenPageRequest & {
  formIndex: number;
  fields: Readonly<Record<string, string>>;
};

export type Browser = {
  /** Opens a page in a fresh browser. Never throws for refusals or site failures. */
  open(request: OpenPageRequest): Promise<BrowseResult>;
  /** Opens the page, fills the chosen form and submits it; returns the page that answers. */
  submitForm(request: SubmitFormRequest): Promise<BrowseResult>;
};
