import api from "./apiConfig.js";

export async function getUsersDirectory() {
  const res = await api.get("/users");
  return Array.isArray(res.data) ? res.data : [];
}

export async function followUser(followerId, followingId) {
  const res = await api.post(`/follow/${followerId}/${followingId}`);
  return res.data;
}

export async function unfollowUser(followerId, followingId) {
  const res = await api.delete(`/follow/${followerId}/${followingId}`);
  return res.data;
}

export async function getFollowingIds(userId) {
  const res = await api.get(`/follow/${userId}`);
  return Array.isArray(res.data) ? res.data : [];
}

export async function getFollowingUsers(userId) {
  const res = await api.get(`/follow/friends/${userId}`);
  return Array.isArray(res.data) ? res.data : [];
}

export async function getFollowers(userId) {
  const res = await api.get(`/follow/followers/${userId}`);
  return Array.isArray(res.data) ? res.data : [];
}

export async function isFollowing(followerId, followingId) {
  const res = await api.get(`/follow/is-following/${followerId}/${followingId}`);
  return Boolean(res.data?.following ?? res.data?.isFollowing);
}
