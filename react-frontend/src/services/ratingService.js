import api from "./apiConfig.js";

export async function submitRating({ movieId, score, reviewText }) {
  const payload = {
    score: Number(score),
    movie: { movieId: Number(movieId) },
  };
  // Left out: the stored review is kept. Empty string: the review is cleared.
  if (reviewText !== undefined && reviewText !== null) {
    payload.reviewText = String(reviewText).trim();
  }
  const res = await api.post("/ratings", payload);
  return res.data;
}

export async function getRatingHistory(userId) {
  const res = await api.get(`/ratings/history/${userId}`);
  return Array.isArray(res.data) ? res.data : [];
}

export async function getFriendsRatings(userId) {
  const res = await api.get(`/ratings/friends/${userId}`);
  return Array.isArray(res.data) ? res.data : [];
}

export async function getUserMovieRating(userId, movieId) {
  const res = await api.get(`/ratings/user/${userId}/movie/${movieId}`);
  return res.data || null;
}
