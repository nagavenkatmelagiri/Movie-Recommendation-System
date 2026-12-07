import api from "./apiConfig.js";

export async function getPersonalizedRecommendations(userId) {
  const res = await api.get(`/ml/${userId}`);
  return Array.isArray(res.data) ? res.data : [];
}

export async function searchRecommendations(query, limit = 30) {
  const res = await api.get("/ml/search", { params: { query, limit } });
  return Array.isArray(res.data) ? res.data : [];
}

export async function getAiRecommendations(prompt, topN = 8) {
  const res = await api.post("/ml/ai-recommend", { prompt, top_n: topN });
  return Array.isArray(res.data) ? res.data : [];
}
