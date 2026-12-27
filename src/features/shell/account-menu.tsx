"use client";
/**
 * Account menu (design 03 sections 2 and 4). Responsibility: the owner's avatar (initials, no
 * picture is stored) opening a menu with theme, keyboard shortcuts on wide screens, and sign out.
 * The sidebar footer opens it above the avatar; the phone top bar opens it below.
 * Public: AccountMenu, initialsOf.
 */
import { DropdownMenu, type MenuItem } from "@/components/ui/menu";
import { signOut } from "./sign-out";
import { THEME_LABEL, useTheme } from "./use-theme";

const NO_NAME = "?";

const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function firstLetter(word: string | undefined): string {
  if (word === undefined) return "";
  const [first] = GRAPHEMES.segment(word);
  return first?.segment ?? "";
}

/** Up to two initials from the owner's name: first letters of the first and last words. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/u).filter(Boolean);
  const first = words.at(0);
  if (first === undefined) return NO_NAME;
  const last = words.length > 1 ? words.at(-1) : undefined;
  return `${firstLetter(first)}${firstLetter(last)}`.toLocaleUpperCase();
}

type AccountMenuProps = {
  name: string;
  /** Keyboard shortcuts are a desktop feature; phones leave the item out. */
  onShortcuts?: () => void;
  place: "sidebar" | "topbar";
  /** In the collapsed rail only the avatar shows. */
  isCollapsed?: boolean;
};

/**
 * The initials are drawn by CSS, not text, so the trigger's visible text stays the owner's name
 * alone and its accessible name contains it (WCAG 2.5.3, label in name).
 */
function Avatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden="true"
      data-initials={initialsOf(name)}
      className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent-soft-fg before:content-[attr(data-initials)]"
    />
  );
}

function useMenuItems(onShortcuts: (() => void) | undefined): MenuItem[] {
  const { theme, cycle } = useTheme();
  const items: MenuItem[] = [{ label: THEME_LABEL[theme], onSelect: cycle }];
  if (onShortcuts !== undefined) items.push({ label: "Keyboard shortcuts", onSelect: onShortcuts });
  items.push({ label: "Sign out", onSelect: () => void signOut() });
  return items;
}

export function AccountMenu(props: AccountMenuProps) {
  const { name, place, isCollapsed = false, onShortcuts } = props;
  const items = useMenuItems(onShortcuts);
  const isSidebar = place === "sidebar";
  const shown = name === "" ? "Account" : name;
  const trigger = isSidebar
    ? {
        content: (
          <>
            <Avatar name={name} />
            <span className={isCollapsed ? "sr-only" : "min-w-0 truncate"}>{shown}</span>
          </>
        ),
        className:
          "flex h-8 w-full items-center gap-2 rounded-md px-1 text-left text-sm text-text hover:bg-surface-2 coarse:h-tap",
      }
    : {
        content: <Avatar name={name} />,
        className: "inline-flex size-tap items-center justify-center rounded-md hover:bg-surface-2",
      };
  return (
    <DropdownMenu
      label={name === "" ? "Account" : `Account: ${name}`}
      items={items}
      trigger={trigger}
      placement={isSidebar ? "above-start" : "below-end"}
    />
  );
}
