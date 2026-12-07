import api from "./apiConfig.js";
import { clearAuthSession, getRefreshToken, setAuthSession } from "./authStorage.js";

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

export async function logoutUser() {
  const refresh = getRefreshToken();
  try {
    if (refresh) {
      await api.post("/auth/logout", { refresh });
    }
  } finally {
    clearAuthSession();
  }
}
