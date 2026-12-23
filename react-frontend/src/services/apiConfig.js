import axios from "axios";
import {
  clearAuthSession,
  getAccessToken,
  getRefreshToken,
  updateAccessToken,
} from "./authStorage.js";
import { currentWait, waitForServer } from "./serverWake.js";

// Vite fills in import.meta.env; plain Node, which runs the tests, has none.
const env = import.meta.env || {};
// localhost is for development only: vite.config.mjs stops a production build without the variable.
const rawBaseUrl = env.VITE_API_BASE_URL || "http://localhost:8000";
export const API_BASE_URL = String(rawBaseUrl).replace(/\/+$/, "");

// Set on free hosting, where Django sleeps when nobody uses it
const API_SLEEPS = env.VITE_API_SLEEPS === "true";

async function serverAnswers() {
  const res = await fetch(`${API_BASE_URL}/health`, { cache: "no-store", signal: AbortSignal.timeout(90000) });
  return res.ok && (await res.json()).status === "ok";
}

/** Waits until Django answers. Returns at once if this site does not run on free hosting. */
export const wakeServer = () => (API_SLEEPS ? waitForServer(serverAnswers) : Promise.resolve(true));

export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: {
    "Content-Type": "application/json",
  },
});

const AUTH_NO_REFRESH_PATHS = ["/auth/login", "/auth/register", "/auth/refresh", "/auth/logout"];

let refreshPromise = null;
let onAuthFailureCallback = null;
let onTokenRefreshedCallback = null;

export function registerAuthHandlers({ onAuthFailure, onTokenRefreshed } = {}) {
  onAuthFailureCallback = typeof onAuthFailure === "function" ? onAuthFailure : null;
  onTokenRefreshedCallback = typeof onTokenRefreshed === "function" ? onTokenRefreshed : null;
}

export function resetRefreshStateForTests() {
  refreshPromise = null;
}

function isNoRefreshUrl(url = "") {
  const normalized = String(url).split("?")[0];
  return AUTH_NO_REFRESH_PATHS.some((path) => normalized.endsWith(path));
}

api.interceptors.request.use(
  async (config) => {
    await currentWait();
    const token = getAccessToken();
    // Signing in or registering never needs the old token, and Django refuses an expired one
    if (token && !config._skipAuth && !/\/auth\/(login|register)$/.test(config.url || "")) {
      config.headers = config.headers || {};
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (axios.isCancel(error)) return Promise.reject(error); // stopped by the page itself

    const originalRequest = error?.config;
    const status = error?.response?.status;

    // No answer probably means that Django fell asleep. Repeating is only safe for reading.
    // Django's own errors, such as "recommendations are warming up", have a detail text.
    const noAnswer = !status || ([502, 503, 504].includes(status) && !error.response.data?.detail);
    if (API_SLEEPS && noAnswer && originalRequest && !originalRequest._afterWake) {
      const isRead = (originalRequest.method || "get").toLowerCase() === "get";
      const awake = wakeServer();
      if (isRead && (await awake)) return api({ ...originalRequest, _afterWake: true });
    }

    if (
      !originalRequest ||
      status !== 401 ||
      originalRequest._retry ||
      isNoRefreshUrl(originalRequest.url)
    ) {
      return Promise.reject(error);
    }

    const refreshToken = getRefreshToken();
    if (!refreshToken) {
      clearAuthSession();
      if (onAuthFailureCallback) onAuthFailureCallback();
      return Promise.reject(error);
    }

    originalRequest._retry = true;

    try {
      if (!refreshPromise) {
        refreshPromise = axios
          .post(
            `${API_BASE_URL}/auth/refresh`,
            { refresh: refreshToken },
            {
              timeout: 15000,
              headers: { "Content-Type": "application/json" },
            }
          )
          .then((res) => {
            const nextAccess = res?.data?.token || res?.data?.access || "";
            const nextRefresh = res?.data?.refreshToken || res?.data?.refresh || null;
            if (!nextAccess) {
              throw new Error("Refresh response missing access token");
            }
            updateAccessToken(nextAccess, nextRefresh);
            if (onTokenRefreshedCallback) onTokenRefreshedCallback(nextAccess);
            return nextAccess;
          })
          .finally(() => {
            refreshPromise = null;
          });
      }

      const freshToken = await refreshPromise;
      originalRequest.headers = originalRequest.headers || {};
      originalRequest.headers.Authorization = `Bearer ${freshToken}`;
      return api(originalRequest);
    } catch (refreshError) {
      // A busy or unreachable server says nothing about the session, so keep it
      const refreshStatus = refreshError?.response?.status;
      const isTemporary = refreshStatus ? refreshStatus === 429 || refreshStatus >= 500 : axios.isAxiosError(refreshError);
      if (isTemporary) return Promise.reject(refreshError);
      clearAuthSession();
      if (onAuthFailureCallback) onAuthFailureCallback();
      return Promise.reject(refreshError);
    }
  }
);

export function extractApiErrorMessage(error, fallback = "Request failed. Please try again.") {
  const status = error?.response?.status;
  const data = error?.response?.data;

  // An error page of a server or proxy is not a message for people
  if (status === 429) {
    const seconds = Number(/(\d+) seconds?/.exec(data?.detail)?.[1]) || 60;
    return `Too many tries. Please wait ${seconds} ${seconds === 1 ? "second" : "seconds"}, then try again.`;
  }
  if (typeof data === "string" && data.trim() && !data.trim().startsWith("<")) {
    return data;
  }
  if (data && typeof data === "object") {
    if (typeof data.detail === "string" && data.detail.trim()) return data.detail;
    if (typeof data.message === "string" && data.message.trim()) return data.message;
    if (typeof data.error === "string" && data.error.trim()) return data.error;
    // DRF field errors e.g. { email: ["..."], password: ["..."] }
    const firstKey = Object.keys(data)[0];
    if (firstKey) {
      const val = data[firstKey];
      if (Array.isArray(val) && val.length > 0) return String(val[0]);
      if (typeof val === "string") return val;
    }
  }
  if (status === 401) return "Session expired. Please sign in again.";
  if (status === 403) return "You do not have permission to perform this action.";
  if (status === 503) return "Service is temporarily unavailable.";
  if (status === 504) return "The server timed out. Please try again.";
  if (status >= 500) return "The server has a problem. Please try again later.";
  if (error?.isAxiosError && !error.response) {
    return error.code === "ECONNABORTED"
      ? "The server took too long to answer. Please try again."
      : "The server can't be reached. Check that it is running, then try again.";
  }
  if (error?.message && !error.response) return error.message;
  return fallback;
}

export default api;
