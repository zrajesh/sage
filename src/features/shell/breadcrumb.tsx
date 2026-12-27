"use client";
/** Top bar breadcrumb (design 03 section 3, ADR-186). Public: Breadcrumb. */
import Link from "next/link";
import { crumbsFor } from "./nav-config";

const FOCUS = "focus-ring";

/**
 * Where the owner is (design 03 section 3): the section links back, the current page is last.
 * The section keeps its width and the current page truncates, so the bar never widens.
 */
export function Breadcrumb({ pathname }: { pathname: string }) {
  const crumbs = crumbsFor(pathname);
  const lastIndex = crumbs.length - 1;
  return (
    <nav aria-label="Breadcrumb" className="hidden max-w-[35%] min-w-0 shrink sm:flex">
      <ol className="flex min-w-0 items-center gap-1.5 text-sm">
        {crumbs.map(({ label, href }, index) => {
          const isLast = index === lastIndex;
          return (
            <li
              key={href}
              className={`flex items-center gap-1.5 ${isLast ? "min-w-0" : "shrink-0"}`}
            >
              {isLast ? (
                <span aria-current="page" className="truncate font-medium text-text">
                  {label}
                </span>
              ) : (
                <>
                  <Link
                    href={href}
                    className={`inline-flex h-8 items-center justify-center rounded-sm text-muted hover:text-text coarse:min-h-tap coarse:min-w-tap ${FOCUS}`}
                  >
                    {label}
                  </Link>
                  <span aria-hidden="true" className="text-subtle">
                    /
                  </span>
                </>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
