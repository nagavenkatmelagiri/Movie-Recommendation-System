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

// Fields left undefined are not sent, so the server keeps the stored value.
export async function upsertWatchlist({ movieId, status, notes, userRating }) {
  const payload = { movieId: Number(movieId) };
  if (status !== undefined) payload.status = status;
  if (notes !== undefined) payload.notes = String(notes || "");
  if (userRating !== undefined) payload.userRating = Number(userRating) || 0;
  const res = await api.post("/watchlist", payload);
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
