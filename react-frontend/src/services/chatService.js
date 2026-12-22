import api from "./apiConfig.js";

export async function sendMessage({
  receiverId,
  message,
  sharedMovieId = null,
  sharedListType = null,
}) {
  const payload = {
    receiverId: Number(receiverId),
    message: String(message || ""),
  };
  if (sharedMovieId) {
    payload.sharedMovieId = Number(sharedMovieId);
  }
  if (sharedListType) {
    payload.sharedListType = String(sharedListType);
  }
  const res = await api.post("/messages", payload);
  return res.data;
}

export async function getConversation(user1, user2) {
  const res = await api.get(`/messages/${user1}/${user2}`);
  return Array.isArray(res.data) ? res.data : [];
}

/** Every message the user sent or received, or only those with an ID above `afterId`. */
export async function getAllUserMessages(userId, afterId = 0) {
  const res = await api.get(`/messages/user/${userId}`, afterId > 0 ? { params: { afterId } } : undefined);
  return Array.isArray(res.data) ? res.data : [];
}
