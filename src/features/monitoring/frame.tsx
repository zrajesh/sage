/**
 * The monitoring screen's frame: its heading with an optional action beside it.
 * Public: Frame.
 */
export function Frame({
  action,
  children,
}: {
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Monitoring</h1>
        {action}
      </header>
      {children}
    </div>
  );
}
