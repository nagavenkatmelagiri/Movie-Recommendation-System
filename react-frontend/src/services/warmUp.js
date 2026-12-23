/**
 * On free hosting the recommendation service falls asleep too. Django then answers "Recommendations
 * are warming up", and that request has already started the service. Asking again after a while is enough.
 */
const RETRY_MS = 10000;
const GIVE_UP_MS = 180000;

/** Only this answer goes away by waiting. A real fault must show at once. */
export const isWarmingUp = (error) =>
  error?.response?.status === 503 && /^Recommendations are warming up\b/.test(error.response.data?.detail || "");

const stopped = () => new DOMException("Nobody is waiting any more.", "AbortError");

/** Resolves after `ms`, but never while the tab is hidden. */
function pause(ms, signal, page) {
  return new Promise((resolve, reject) => {
    let due = false;
    const finish = () => {
      clearTimeout(timer);
      page.removeEventListener("visibilitychange", check);
      signal.removeEventListener("abort", finish);
      if (signal.aborted) reject(stopped());
      else resolve();
    };
    const check = () => due && !page.hidden && finish();
    const timer = setTimeout(() => {
      due = true;
      check();
    }, ms);
    page.addEventListener("visibilitychange", check);
    signal.addEventListener("abort", finish);
  });
}

/**
 * Sends `request` again, one at a time, while the service is warming up. `onWaiting` is called once,
 * when the wait begins. After about three minutes the last error is thrown. Abort `signal` to stop.
 */
export async function retryWhileWarmingUp(
  request,
  { signal, onWaiting, retryMs = RETRY_MS, giveUpMs = GIVE_UP_MS, page = document }
) {
  let deadline = 0;
  for (;;) {
    try {
      return await request();
    } catch (error) {
      if (signal.aborted || !isWarmingUp(error)) throw error;
      if (!deadline) {
        deadline = Date.now() + giveUpMs;
        onWaiting?.();
      } else if (Date.now() >= deadline) {
        throw error;
      }
    }
    const start = Date.now();
    await pause(retryMs, signal, page);
    // Time in a hidden tab doesn't count
    deadline += Math.max(0, Date.now() - start - retryMs);
  }
}
