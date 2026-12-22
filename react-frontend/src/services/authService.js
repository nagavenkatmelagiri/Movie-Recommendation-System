import axios from "axios";
import api, { API_BASE_URL } from "./apiConfig.js";
import {
  clearAuthSession,
  getRefreshToken,
  getStoredUser,
  setAuthSession,
  updateAccessToken,
} from "./authStorage.js";

export async function registerUser({ name, email, password }) {
  const res = await api.post("/auth/register", {
    name,
    email,
    password,
  });
  return res.data;
}

export async function loginUser({ email, password }) {
  const res = await api.post("/auth/login", { email, password });
  const data = res.data || {};
  const token = data.token || "";
  if (!token) {
    throw new Error("Token missing from login response.");
  }
  setAuthSession({
    token,
    refreshToken: data.refreshToken || "",
    userId: data.userId || "",
    name: data.name || "",
    email: data.email || email,
    role: data.role || "USER",
  });
  return data;
}

export async function fetchCurrentUser() {
  const res = await api.get("/auth/me");
  return res.data;
}

/** Counts, taste and films for the profile page. */
export async function fetchMyActivity() {
  const res = await api.get("/auth/me/activity");
  return res.data;
}

export async function updateName(name) {
  const { data } = await api.patch("/auth/me", { name });
  setAuthSession({ ...getStoredUser(), userId: data.userId, email: data.email, role: data.role, name: data.name });
  return data;
}

/** Ends this person's other sessions. This one goes on with the tokens in the answer. */
export async function changePassword({ currentPassword, newPassword }) {
  const { data } = await api.post("/auth/password", { currentPassword, newPassword });
  updateAccessToken(data.token, data.refreshToken);
}

export async function logoutUser() {
  const refresh = getRefreshToken();
  if (!refresh) {
    clearAuthSession();
    return;
  }

  try {
    await api.post("/auth/logout", { refresh });
  } catch (err) {
    if (err?.response?.status === 401) {
      try {
        const refreshRes = await axios.post(
          `${API_BASE_URL}/auth/refresh`,
          { refresh },
          {
            timeout: 15000,
            headers: { "Content-Type": "application/json" },
          }
        );
        const nextAccess = refreshRes?.data?.token || refreshRes?.data?.access || "";
        const nextRefresh = refreshRes?.data?.refreshToken || refreshRes?.data?.refresh || refresh;
        if (nextAccess) {
          updateAccessToken(nextAccess, nextRefresh);
          await api.post(
            "/auth/logout",
            { refresh: nextRefresh },
            {
              headers: { Authorization: `Bearer ${nextAccess}` },
              _skipAuth: true,
            }
          );
        }
      } catch {
        // Refresh token is expired/blacklisted or logout retry failed; finally clears local session
      }
    }
  } finally {
    clearAuthSession();
  }
}
