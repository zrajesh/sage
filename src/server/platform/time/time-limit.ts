/**
 * Time limits for reads of one source (coding standards 6). Responsibility: run work with a time
 * limit; on time-out the signal is aborted so the work stops at its next check instead of running on
 * unseen, and the caller gets an error. Public: withinTime.
 */
export async function withinTime<T>(
  limitMs: number,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const error = new Error("Source did not answer in time");
      controller.abort(error);
      reject(error);
    }, limitMs);
  });
  try {
    return await Promise.race([work(controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
  }
}
