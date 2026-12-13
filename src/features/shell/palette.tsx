"use client";
/** Command palette (design 03, section 5): navigate and run actions from one filtered list. */
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { TextInput } from "@/components/ui/field";
import { FOOTER_NAV, PRIMARY_NAV } from "./nav-config";
import { signOut } from "./sign-out";

type Entry = { id: string; label: string; run: () => void };
type PaletteProps = {
  open: boolean;
  onClose: () => void;
  onCapture: () => void;
  onResearch: () => void;
  onShopping: () => void;
  onEngineering: () => void;
  onTheme: () => void;
};

export function CommandPalette(props: PaletteProps) {
  const { open, onClose, onCapture, onResearch, onShopping, onEngineering, onTheme } = props;
  const router = useRouter();
  const [query, setQuery] = useState("");
  const inputId = useId();
  const go = (href: string) => () => {
    router.push(href);
  };
  const entries: Entry[] = [
    ...[...PRIMARY_NAV, ...FOOTER_NAV].map(({ href, label }) => ({
      id: href,
      label: `Go to ${label}`,
      run: go(href),
    })),
    { id: "monitoring", label: "Go to Monitoring", run: go("/monitoring") },
    { id: "new-chat", label: "New chat", run: go("/chat") },
    { id: "capture", label: "Quick capture", run: onCapture },
    { id: "research", label: "Start research", run: onResearch },
    { id: "shopping", label: "Research a purchase", run: onShopping },
    { id: "engineering", label: "Ask about code", run: onEngineering },
    { id: "theme", label: "Toggle theme", run: onTheme },
    { id: "sign-out", label: "Sign out", run: () => void signOut() },
  ];
  const needle = query.trim().toLowerCase();
  const shown = entries.filter(({ label }) => label.toLowerCase().includes(needle));
  const choose = (entry: Entry) => {
    onClose();
    entry.run();
  };
  return (
    <Dialog
      open={open}
      onClose={() => {
        setQuery("");
        onClose();
      }}
      title="Search or ask"
    >
      <TextInput
        id={inputId}
        aria-label="Search commands"
        value={query}
        placeholder="Type a command or page"
        autoComplete="off"
        onChange={(event) => {
          setQuery(event.target.value);
        }}
        onKeyDown={({ key }) => {
          const [first] = shown;
          if (key === "Enter" && first !== undefined) choose(first);
        }}
      />
      <ul aria-label="Results" className="flex max-h-72 flex-col overflow-y-auto">
        {shown.map((entry) => {
          const { id, label } = entry;
          return (
            <li key={id}>
              <button
                type="button"
                onClick={() => {
                  choose(entry);
                }}
                className="flex min-h-9 coarse:min-h-tap w-full items-center rounded-md px-3 text-left hover:bg-surface-2"
              >
                {label}
              </button>
            </li>
          );
        })}
        {shown.length === 0 ? <li className="px-3 py-2 text-muted">No matches</li> : null}
      </ul>
    </Dialog>
  );
}
