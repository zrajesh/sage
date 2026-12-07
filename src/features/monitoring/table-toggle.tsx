/**
 * "Show as table" disclosure shared by the monitoring charts (design 05: every chart has a table
 * alternative). A native details element, so it needs no script; a full touch target on coarse
 * pointers. Public: TableToggle.
 */
export function TableToggle({ children }: { children: React.ReactNode }) {
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer text-accent underline [@media(pointer:coarse)]:flex [@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:items-center">
        Show as table
      </summary>
      <div className="max-w-full overflow-x-auto">{children}</div>
    </details>
  );
}
