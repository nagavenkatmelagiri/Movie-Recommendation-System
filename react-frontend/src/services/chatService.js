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

/**
 * Changes to messages that are already loaded:
 * { reactions: [{ messageId, userId, emoji }], readUpTo: { [contactId]: messageId },
 *   withdrawnShares: [{ ownerId, viewerId, messageId }] }
 */
export async function getChatState() {
  const res = await api.get("/messages/state");
  return res.data;
}

/** Marks a received message, and the earlier ones from the same person, as read. */
export async function markMessageRead(messageId) {
  await api.post(`/messages/${messageId}/read`);
}

/** Sets the user's reaction to a message, or removes it when `emoji` is null. */
export async function setReaction(messageId, emoji) {
  const url = `/messages/${messageId}/reaction`;
  if (emoji) await api.put(url, { emoji });
  else await api.delete(url);
}
