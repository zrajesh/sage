/**
 * Sage mark: a leaf with a central vein. Responsibility: render the mark at any size in the
 * current text colour; the vein is a true cut-out so it works on any background in both themes.
 * Public: Logo. Decorative by default; pass a label when it stands alone.
 */
type LogoProps = { size?: number; label?: string };

export function Logo({ size = 20, label }: LogoProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      fill="currentColor"
    >
      <mask id="sage-vein">
        <rect width="32" height="32" fill="white" />
        <path d="M11 21L19.5 12.5" stroke="black" strokeWidth="2.4" strokeLinecap="round" />
      </mask>
      <path mask="url(#sage-vein)" d="M5.5 26.5C5.5 11 13.5 5 26.5 5C26.5 18.5 21 26.5 5.5 26.5Z" />
    </svg>
  );
}
