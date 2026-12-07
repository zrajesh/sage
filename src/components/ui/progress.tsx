/**
 * Progress bar and quota meter (design 02, section 3). Responsibility: show a bounded value.
 * Public: ProgressBar, QuotaMeter. Quota turns warning at 70% and danger at 90%.
 */
export function ProgressBar({ value, max, label }: { value: number; max: number; label: string }) {
  const percent = max <= 0 ? 0 : Math.min(100, Math.max(0, (value / max) * 100));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(value, max)}
      className="h-1 w-full overflow-hidden rounded-full bg-surface-3"
    >
      <div className="h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
    </div>
  );
}

export function quotaTone(used: number, limit: number): "accent" | "warning" | "danger" {
  const ratio = limit <= 0 ? 1 : used / limit;
  if (ratio >= 0.9) return "danger";
  if (ratio >= 0.7) return "warning";
  return "accent";
}

const FILL = { accent: "bg-accent", warning: "bg-warning", danger: "bg-danger" } as const;

type QuotaMeterProps = {
  used: number;
  limit: number;
  unit: string;
  resetsAt: string;
  /** What the meter measures, for assistive technology when a screen shows several meters. */
  label?: string;
};

export function QuotaMeter({ used, limit, unit, resetsAt, label }: QuotaMeterProps) {
  const percent = limit <= 0 ? 100 : Math.min(100, (used / limit) * 100);
  const nf = new Intl.NumberFormat("en-US");
  return (
    <div className="flex flex-col gap-1">
      <div
        role="progressbar"
        aria-label={label ?? `${unit} used today`}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={Math.min(used, limit)}
        className="h-1 w-full overflow-hidden rounded-full bg-surface-3"
      >
        <div
          className={`h-full rounded-full ${FILL[quotaTone(used, limit)]}`}
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="text-sm text-muted tabular-nums">
        {nf.format(used)} of {nf.format(limit)} {unit} today · resets {resetsAt}
      </p>
    </div>
  );
}
