/**
 * Stat card (design 02, section 3): a muted label, a tabular value and optional plain-text detail.
 * No sparkline: the monitoring charts carry trends. Public: StatCard.
 */
export function StatCard(props: { label: string; value: string; detail?: string }) {
  const { label, value, detail } = props;
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-md border border-border bg-surface p-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="text-xl font-semibold tabular-nums">{value}</dd>
      {detail === undefined ? null : <dd className="text-sm text-muted">{detail}</dd>}
    </div>
  );
}
