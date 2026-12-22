/**
 * Session-scoped JWT & user profile storage.
 *
 * Security note (XSS limitation):
 * Storing bearer tokens in Web Storage (sessionStorage/localStorage) makes them
 * accessible to any JavaScript executing in the same origin. This is an
 * accepted trade-off for the current bearer-token SPA architecture; production
 * deployments must enforce strict Content-Security-Policy (CSP) and XSS hygiene,
 * or migrate to HttpOnly, Secure, SameSite cookies in a future hardening phase.
 */

const ACCESS_TOKEN_KEY = "mz_access_token";
const REFRESH_TOKEN_KEY = "mz_refresh_token";
const USER_KEY = "mz_user";

function getStorage() {
  if (typeof window === "undefined" || !window.sessionStorage) {
    return null;
  }
  return window.sessionStorage;
}

export function getAccessToken() {
  return getStorage()?.getItem(ACCESS_TOKEN_KEY) || "";
}

export function getRefreshToken() {
  return getStorage()?.getItem(REFRESH_TOKEN_KEY) || "";
}

export function getStoredUser() {
  try {
    const raw = getStorage()?.getItem(USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function setAuthSession({ token, refreshToken, userId, name, email, role, picture }) {
  const storage = getStorage();
  if (!storage) return;

  if (token) {
    storage.setItem(ACCESS_TOKEN_KEY, String(token));
  }
  if (refreshToken) {
    storage.setItem(REFRESH_TOKEN_KEY, String(refreshToken));
  }
  storage.setItem(
    USER_KEY,
    JSON.stringify({
      userId: userId ? String(userId) : "",
      name: name ? String(name) : "",
      email: email ? String(email) : "",
      role: role ? String(role) : "USER",
      picture: picture || null,
    })
  );
}

export function updateAccessToken(newAccessToken, newRefreshToken = null) {
  const storage = getStorage();
  if (!storage) return;
  if (newAccessToken) {
    storage.setItem(ACCESS_TOKEN_KEY, String(newAccessToken));
  }
  if (newRefreshToken) {
    storage.setItem(REFRESH_TOKEN_KEY, String(newRefreshToken));
  }
}

export function clearAuthSession() {
  const storage = getStorage();
  if (storage) {
    storage.removeItem(ACCESS_TOKEN_KEY);
    storage.removeItem(REFRESH_TOKEN_KEY);
    storage.removeItem(USER_KEY);
  }
  // Clear any legacy localStorage auth artifacts from pre-Phase 8 builds
  if (typeof window !== "undefined" && window.localStorage) {
    window.localStorage.removeItem("token");
    window.localStorage.removeItem("userId");
    window.localStorage.removeItem("email");
    window.localStorage.removeItem("role");
  }
}
