/**
 * On free hosting Django goes to sleep when nobody uses it, and the next request takes about a
 * minute. With VITE_API_SLEEPS=true, the site waits for it and says so instead of showing errors.
 */
const RETRY_MS = 3000;
const GIVE_UP_MS = 180000;
const NOTICE_AFTER_MS = 2500;

let waiting = null;
let noticeVisible = false;
const listeners = new Set();

function showNotice(visible) {
  noticeVisible = visible;
  listeners.forEach((listener) => listener());
}

export const isNoticeVisible = () => noticeVisible;

export function onNoticeChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The wait that is going on now, or null. */
export const currentWait = () => waiting;

/** Asks `check` until it returns true. Resolves to false after three minutes. Callers share one wait. */
export function waitForServer(check, { retryMs = RETRY_MS, giveUpMs = GIVE_UP_MS, noticeMs = NOTICE_AFTER_MS } = {}) {
  if (!waiting) {
    const notice = setTimeout(() => showNotice(true), noticeMs);
    const deadline = Date.now() + giveUpMs;
    const run = async () => {
      while (Date.now() < deadline) {
        if (await check().catch(() => false)) return true;
        await new Promise((resolve) => setTimeout(resolve, retryMs));
      }
      return false;
    };
    waiting = run().finally(() => {
      clearTimeout(notice);
      waiting = null;
      showNotice(false);
    });
  }
  return waiting;
}
