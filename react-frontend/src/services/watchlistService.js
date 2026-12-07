import api from "./apiConfig.js";

export const WATCHLIST_STATUSES = [
  "PLAN_TO_WATCH",
  "WATCHING",
  "COMPLETED",
  "FAVORITE",
];

export async function getWatchlist(userId) {
  const res = await api.get(`/watchlist/${userId}`);
  return Array.isArray(res.data) ? res.data : [];
}

export async function getWatchlistByStatus(userId, status) {
  const res = await api.get(`/watchlist/${userId}/status/${encodeURIComponent(status)}`);
  return Array.isArray(res.data) ? res.data : [];
}

export async function upsertWatchlist({ movieId, status = "PLAN_TO_WATCH", notes = "", userRating = 0 }) {
  const res = await api.post("/watchlist", {
    movieId: Number(movieId),
    status,
    notes: String(notes || ""),
    userRating: Number(userRating) || 0,
  });
  return res.data;
}

export async function updateWatchlist(payload) {
  const res = await api.put("/watchlist", payload);
  return res.data;
}

export async function quickAddWatchlist(userId, movieId) {
  const res = await api.post(`/watchlist/${userId}/${movieId}`);
  return res.data;
}

export async function removeFromWatchlist(userId, movieId) {
  const res = await api.delete(`/watchlist/${userId}/${movieId}`);
  return res.data;
}
