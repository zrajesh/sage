/** Per-route circuit breaker: a route that just failed or was rate limited is skipped until a time. */
export type Circuits = {
  isOpen(routeKey: string): boolean;
  open(routeKey: string, seconds: number): void;
};

export function createCircuits(now: () => Date): Circuits {
  const reopenAt = new Map<string, number>();
  return {
    isOpen: (routeKey) => (reopenAt.get(routeKey) ?? 0) > now().getTime(),
    open: (routeKey, seconds) => {
      reopenAt.set(routeKey, now().getTime() + seconds * 1000);
    },
  };
}
