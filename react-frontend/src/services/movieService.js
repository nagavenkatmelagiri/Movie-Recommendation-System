import api from "./apiConfig.js";

export async function getMovies() {
  const res = await api.get("/movies");
  return Array.isArray(res.data) ? res.data : [];
}

export async function getMovieById(movieId) {
  const res = await api.get(`/movies/${movieId}`);
  return res.data;
}

export async function searchMoviesByGenre(genre) {
  const res = await api.get("/movies/search", { params: { genre } });
  return Array.isArray(res.data) ? res.data : [];
}

export async function getTrendingMovies() {
  const res = await api.get("/movies/trending");
  return Array.isArray(res.data) ? res.data : [];
}

export async function getMovieAverageRating(movieId) {
  const res = await api.get(`/movies/${movieId}/average-rating`);
  const numeric = Number(res.data);
  return Number.isFinite(numeric) ? numeric : 0;
}
