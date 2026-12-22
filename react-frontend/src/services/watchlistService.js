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

/** The user's own saved entry for one movie, or null when it is not in their watchlist. */
export async function getWatchlistEntry(userId, movieId) {
  const list = await getWatchlist(userId);
  return list.find((entry) => entry.movieId === Number(movieId)) || null;
}

/** Adds a movie if it is missing. An entry that already exists is returned unchanged. */
export async function quickAddWatchlist(userId, movieId) {
  const res = await api.post(`/watchlist/${userId}/${movieId}`);
  return res.data;
}

export async function removeFromWatchlist(userId, movieId) {
  const res = await api.delete(`/watchlist/${userId}/${movieId}`);
  return res.data;
}

/** Who can see the user's own watchlist: [{ userId, name, shared, follows }] */
export async function getWatchlistViewers() {
  const res = await api.get("/watchlist/viewers");
  return res.data;
}

/** Ends sharing with one person. `stillHasAccess` is true if they can still see it by following. */
export async function stopSharingWatchlist(viewerId) {
  const res = await api.delete(`/watchlist/viewers/${viewerId}`);
  return res.data;
}
