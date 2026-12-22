/**
 * Calls `task` every `interval` ms while the page is visible, and at once when it becomes
 * visible again. Runs never overlap. Returns a function that stops the polling.
 */
export function startPolling(task, interval, page = document) {
  let timer = null;
  let stopped = false;
  let running = false;

  const schedule = () => {
    clearTimeout(timer);
    if (!stopped && !page.hidden) timer = setTimeout(run, interval);
  };
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await task();
    } finally {
      running = false;
      schedule();
    }
  };
  const onVisibilityChange = () => {
    clearTimeout(timer);
    if (!page.hidden) run();
  };

  page.addEventListener("visibilitychange", onVisibilityChange);
  schedule();
  return () => {
    stopped = true;
    clearTimeout(timer);
    page.removeEventListener("visibilitychange", onVisibilityChange);
  };
}
