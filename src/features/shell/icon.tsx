/** Line icons for the shell. Decorative: the visible label or aria-label names the control. */
import type { IconName } from "./nav-config";

const PATHS: Readonly<Record<IconName, string>> = {
  home: "M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10",
  chat: "M4 5h16v11H9l-5 4z",
  tasks: "M5 12l4 4 10-10",
  projects: "M3 7h7l2 2h9v10H3z",
  memory: "M12 3a6 6 0 00-3 11v3h6v-3a6 6 0 00-3-11zM9 21h6",
  knowledge: "M5 4h10a4 4 0 014 4v12H9a4 4 0 01-4-4z",
  automations: "M13 3L5 14h6l-1 7 8-11h-6z",
  activity: "M3 12h4l3-8 4 16 3-8h4",
  integrations: "M9 7V3m6 4V3M7 7h10v5a5 5 0 01-10 0zM12 17v4",
  settings: "M12 9a3 3 0 100 6 3 3 0 000-6zM4 12h2m12 0h2M12 4v2m0 12v2",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  plus: "M12 5v14M5 12h14",
  search: "M11 4a7 7 0 100 14 7 7 0 000-14zM21 21l-5-5",
  bell: "M6 17V11a6 6 0 0112 0v6l2 2H4zM10 21h4",
  check: "M5 12l4 4 10-10",
  sidebar: "M4 5h16v14H4zM9 5v14",
  signout: "M10 4H4v16h6M16 8l4 4-4 4M20 12H9",
  sun: "M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v2m0 16v2M2 12h2m16 0h2",
  expand: "M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7",
};

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
