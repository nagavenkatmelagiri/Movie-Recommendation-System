import api from "./apiConfig.js";

export async function getAdminStats() {
  const res = await api.get("/admin/stats");
  return res.data;
}

export async function getAdminHealth() {
  const res = await api.get("/admin/health");
  return res.data;
}

export async function getAdminUsers() {
  const res = await api.get("/admin/users");
  return Array.isArray(res.data) ? res.data : [];
}

export async function getAdminUserDetail(userId) {
  const res = await api.get(`/admin/users/${userId}`);
  return res.data;
}

export async function updateAdminUserRole(userId, role) {
  const res = await api.put(`/admin/users/${userId}/role`, { role });
  return res.data;
}

export async function removeAdminUserPicture(userId) {
  const res = await api.delete(`/admin/users/${userId}/picture`);
  return res.data;
}

export async function deleteAdminUser(userId) {
  const res = await api.delete(`/admin/users/${userId}`);
  return res.data;
}

export async function createAdminMovie({ title, genre, releaseYear, posterUrl = null, overview = null, movielensId = null }) {
  const payload = {
    title,
    genre,
    releaseYear: Number(releaseYear),
  };
  if (posterUrl) payload.posterUrl = posterUrl;
  if (overview) payload.overview = overview;
  if (movielensId) payload.movielensId = Number(movielensId);
  const res = await api.post("/admin/movies", payload);
  return res.data;
}

export async function deleteAdminMovie(movieId) {
  const res = await api.delete(`/admin/movies/${movieId}`);
  return res.data;
}
