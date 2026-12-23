import api from "./apiConfig.js";

export async function getPersonalizedRecommendations(userId, { signal } = {}) {
  const res = await api.get(`/ml/${userId}`, { signal });
  return Array.isArray(res.data) ? res.data : [];
}

export async function searchRecommendations(query, limit = 30) {
  const res = await api.get("/ml/search", { params: { query, limit } });
  return Array.isArray(res.data) ? res.data : [];
}

export async function getAiRecommendations(prompt, topN = 8, { signal } = {}) {
  const res = await api.post("/ml/ai-recommend", { prompt, top_n: topN }, { signal });
  return Array.isArray(res.data) ? res.data : [];
}
