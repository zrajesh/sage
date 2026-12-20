/** The pin mark beside a pinned chat's title, in the list and the header. Public: PinIcon. */
export function PinIcon({ className = "size-3" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className={`shrink-0 ${className}`}
      fill="currentColor"
    >
      <path d="M10.5 1.5 14.5 5.5 12.6 6.4 10.4 8.6 10.9 12 9.9 13 7 10.1 3.2 13.9 2.1 12.8 5.9 9 3 6.1 4 5.1 7.4 5.6 9.6 3.4Z" />
    </svg>
  );
}
