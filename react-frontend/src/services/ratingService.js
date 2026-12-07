import api from "./apiConfig.js";

export async function submitRating({ movieId, score, reviewText = "" }) {
  const payload = {
    score: Number(score),
    movie: { movieId: Number(movieId) },
  };
  if (reviewText !== undefined && reviewText !== null && String(reviewText).trim() !== "") {
    payload.reviewText = String(reviewText);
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
