/** Navigation structure for the shell (design 03, sections 2 and 4). Pure data. */
export type IconName =
  | "home"
  | "chat"
  | "tasks"
  | "projects"
  | "memory"
  | "knowledge"
  | "automations"
  | "activity"
  | "integrations"
  | "settings"
  | "more"
  | "plus"
  | "search"
  | "bell"
  | "check"
  | "sidebar"
  | "sun"
  | "expand"
  | "signout";

/** Which shell count a destination shows as its badge (ADR-182). */
export type NavCount = "tasksDueToday" | "memoriesToReview" | "failedRuns";

export type NavItem = { href: string; label: string; icon: IconName; count?: NavCount };

/** What a badge's number means, read after the destination's name ("Tasks, 3 due today"). */
export const COUNT_WORDS: Readonly<Record<NavCount, string>> = {
  tasksDueToday: "due today",
  memoriesToReview: "to review",
  failedRuns: "failed in the last day",
};

export const PRIMARY_NAV: readonly NavItem[] = [
  { href: "/", label: "Home", icon: "home" },
  { href: "/chat", label: "Chat", icon: "chat" },
  { href: "/tasks", label: "Tasks", icon: "tasks", count: "tasksDueToday" },
  { href: "/projects", label: "Projects", icon: "projects" },
  { href: "/memory", label: "Memory", icon: "memory", count: "memoriesToReview" },
  { href: "/knowledge", label: "Knowledge", icon: "knowledge" },
  { href: "/automations", label: "Automations", icon: "automations" },
  { href: "/activity", label: "Activity", icon: "activity", count: "failedRuns" },
];

export const FOOTER_NAV: readonly NavItem[] = [
  { href: "/integrations", label: "Integrations", icon: "integrations" },
  { href: "/settings", label: "Settings", icon: "settings" },
];

/** Destinations behind the mobile "More" sheet. */
export const MORE_NAV: readonly NavItem[] = [
  ...PRIMARY_NAV.filter(({ href }) => !["/", "/chat", "/tasks"].includes(href)),
  ...FOOTER_NAV,
];

export const BOTTOM_NAV: readonly NavItem[] = PRIMARY_NAV.filter(({ href }) =>
  ["/", "/chat", "/tasks"].includes(href),
);

export const SECTION_TITLES: Readonly<Record<string, string>> = Object.fromEntries(
  [...PRIMARY_NAV, ...FOOTER_NAV].map(({ href, label }) => [href.slice(1), label]),
);

/** Screens reached from the top bar or from Home rather than the navigation. */
const OTHER_TITLES: Readonly<Record<string, string>> = {
  notifications: "Notifications",
  capture: "Quick capture",
  briefing: "Briefing",
  monitoring: "Monitoring",
};

export function titleFor(pathname: string): string {
  const first = pathname.split("/")[1] ?? "";
  return first === "" ? "Home" : (SECTION_TITLES[first] ?? OTHER_TITLES[first] ?? "Sage");
}

export type Crumb = { label: string; href: string };

/** Pages below a section that are not records (design 03 section 3, ADR-186). */
const SUBPAGE_LABELS: Readonly<Record<string, string>> = {
  new: "New",
  review: "Review",
  rules: "Rules",
};

/** Record kinds kept in a folder with no page of its own: `/knowledge/research/<id>`. */
const NESTED_RECORD_LABELS: Readonly<Record<string, string>> = {
  research: "Research report",
  shopping: "Shopping comparison",
  runs: "Run",
};

/** What one record of a section is called; its own name is the page heading. */
const RECORD_LABELS: Readonly<Record<string, string>> = {
  chat: "Conversation",
  tasks: "Task",
  projects: "Project",
  knowledge: "Document",
  automations: "Automation",
};

function innerLabel(section: string, rest: readonly string[]): string {
  const [first = "", second] = rest;
  if (second !== undefined) return NESTED_RECORD_LABELS[first] ?? "Details";
  return SUBPAGE_LABELS[first] ?? RECORD_LABELS[section] ?? "Details";
}

/**
 * The top bar's breadcrumb: the section, then the page below it when there is one. Every crumb
 * but the last links; the last is the current page.
 */
export function crumbsFor(pathname: string): Crumb[] {
  const segments = pathname.split("/").filter(Boolean);
  const [section, ...rest] = segments;
  if (section === undefined) return [{ label: "Home", href: "/" }];
  const top = { label: titleFor(pathname), href: `/${section}` };
  if (rest.length === 0) return [top];
  return [top, { label: innerLabel(section, rest), href: pathname }];
}

export function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

export type ShortcutRow = { keys: string; action: string };

export const SHORTCUTS: readonly ShortcutRow[] = [
  { keys: "⌘ K", action: "Command palette" },
  { keys: "⌘ N", action: "New chat" },
  { keys: "⌘ ⇧ K", action: "Quick capture" },
  { keys: "⌘ \\", action: "Collapse sidebar" },
  { keys: "G then H / C / T / P / M", action: "Go to Home, Chat, Tasks, Projects, Memory" },
  { keys: "?", action: "Keyboard shortcuts" },
  { keys: "Esc", action: "Close overlay" },
];

export const GO_KEYS: Readonly<Record<string, string>> = {
  h: "/",
  c: "/chat",
  t: "/tasks",
  p: "/projects",
  m: "/memory",
};
