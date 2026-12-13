/**
 * Back link (design 02, section 5: the one-level breadcrumb). Responsibility: the link from a detail
 * screen to its parent, muted `text-sm`, a full 44 px touch target on touch devices.
 * Public: BackLink.
 */
import Link from "next/link";

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-1 self-start rounded-sm text-sm text-muted hover:text-text hover:underline focus-ring coarse:min-h-tap"
    >
      <span aria-hidden="true">←</span>
      {label}
    </Link>
  );
}
