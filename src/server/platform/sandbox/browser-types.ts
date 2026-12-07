/**
 * Browser contract (ADV-3; architecture 06 section 10; ADR-087). A sandboxed browser opens public
 * pages and submits forms only on hosts the owner allowed (exact match, sandbox/host-policy.ts),
 * every redirect included, with no application secrets and no cookies kept between calls. What it
 * returns is untrusted. The simulated browser (simulated-browser.ts) serves development and tests;
 * the hosted browser is added with the hosted sandbox at deployment. Public: types Browser,
 * BrowserPage, BrowserForm, BrowserFormField, BrowseResult, ExpectedForm, BROWSER_LIMITS.
 */

export const BROWSER_LIMITS = {
  /** Readable text of one page, in characters. */
  maxTextChars: 20_000,
  maxLinks: 50,
  maxForms: 5,
  maxFieldsPerForm: 20,
  /** One field value, in characters. */
  maxFieldValueChars: 2_000,
  /** One field name, in characters. */
  maxFieldNameChars: 200,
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
  /**
   * The page's own value: pre-filled text, the selected option, or what a check box or radio
   * sends when on. Shown so the agent can keep it; sent only when the request restates it.
   */
  value?: string;
  /** Whether a check box or radio is on when the page loads. */
  isChecked?: boolean;
};

export type BrowserForm = {
  /** Position on the page, used to choose the form to submit. */
  index: number;
  /** Absolute address the form sends to. */
  action: string;
  method: "get" | "post";
  /** Fields the agent may fill; hidden and read-only fields are in fixedValues instead. */
  fields: BrowserFormField[];
  /**
   * Values the page sets itself (hidden and read-only fields), sent as the page set them. A
   * submission restates them with the action and method, so the owner approves exactly what is
   * sent, and is refused when the page no longer matches.
   */
  fixedValues: Record<string, string>;
  /**
   * True when the form asks for a password or a file, which the browser never fills, or sets
   * more fixed data than a submission can restate (BROWSER_LIMITS).
   */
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

/** What the owner approved about the form itself; the page must still match it when sent. */
export type ExpectedForm = {
  action: string;
  method: "get" | "post";
  fixedValues: Readonly<Record<string, string>>;
};

export type SubmitFormRequest = OpenPageRequest & {
  formIndex: number;
  expected: ExpectedForm;
  fields: Readonly<Record<string, string>>;
};

export type Browser = {
  /** Opens a page in a fresh browser. Never throws for refusals or site failures. */
  open(request: OpenPageRequest): Promise<BrowseResult>;
  /** Opens the page, fills the chosen form and submits it; returns the page that answers. */
  submitForm(request: SubmitFormRequest): Promise<BrowseResult>;
};
