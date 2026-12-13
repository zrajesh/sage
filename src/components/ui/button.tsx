/**
 * Button (design 02, section 1). Responsibility: every button variant, size and state in one place.
 * Public: Button. Loading keeps the label and width, sets aria-busy and blocks clicks.
 */
import type { ComponentProps, ReactNode } from "react";

export type ButtonVariant =
  "primary" | "secondary" | "ghost" | "destructive" | "destructive-ghost" | "link";
export type ButtonSize = "sm" | "md" | "lg" | "icon";

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-accent text-accent-fg hover:bg-accent-hover",
  secondary: "bg-surface text-text border border-border-strong hover:bg-surface-2",
  ghost: "text-text hover:bg-surface-2",
  destructive: "bg-danger text-accent-fg hover:brightness-95",
  "destructive-ghost": "text-danger hover:bg-danger-soft",
  link: "text-accent underline-offset-2 hover:underline h-auto px-0",
};

const SIZES: Record<ButtonSize, string> = {
  sm: "h-7 px-2.5 text-sm",
  md: "h-8 px-3 text-sm",
  lg: "h-10 px-4 text-base",
  icon: "size-8 shrink-0 justify-center",
};

type ButtonProps = ComponentProps<"button"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  children: ReactNode;
};

export function Button({
  variant = "secondary",
  size = "md",
  loading = false,
  disabled,
  type = "button",
  className,
  children,
  ...rest
}: ButtonProps) {
  const isInactive = disabled === true || loading;
  const state = isInactive ? "pointer-events-none opacity-50" : "active:translate-y-px";
  return (
    <button
      {...rest}
      type={type}
      disabled={isInactive}
      aria-busy={loading || undefined}
      className={[
        "inline-flex items-center gap-2 rounded-md font-medium transition-colors duration-[var(--motion-fast)]",
        "touch-manipulation coarse:min-h-tap coarse:min-w-tap",
        VARIANTS[variant],
        SIZES[size],
        state,
        className ?? "",
      ].join(" ")}
    >
      {loading ? <Spinner /> : null}
      {children}
    </button>
  );
}

export function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none"
    />
  );
}
