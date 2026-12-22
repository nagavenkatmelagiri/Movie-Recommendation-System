const SEEN_KEY_PREFIX = "moviezone_seen_messages_";

/** Adds new messages to the known ones, without duplicates, oldest first. */
export function mergeMessages(known, incoming) {
  const byId = new Map(known.map((msg) => [msg.id, msg]));
  incoming.forEach((msg) => byId.set(msg.id, msg));
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

/** The other person in a message, or null if that account was deleted. */
function otherPerson(message, userId) {
  const sentByMe = message.senderId === userId;
  const id = sentByMe ? message.receiverId : message.senderId;
  if (!id || id === userId) return null;
  return { userId: id, name: sentByMe ? message.receiverName : message.senderName };
}

export function getConversationWith(messages, userId, contactId) {
  return messages.filter((msg) => otherPerson(msg, userId)?.userId === contactId);
}

/**
 * Everyone the user has exchanged messages with, latest first, then the other people they follow.
 * A message is unread until its chat was opened in this browser or the user replied to it.
 */
export function buildContacts({ userId, messages, friends = [], seen = {} }) {
  const contacts = new Map();
  messages.forEach((msg) => {
    const person = otherPerson(msg, userId);
    if (!person) return;
    const contact = contacts.get(person.userId) || { ...person, unread: 0 };
    const incoming = msg.senderId === person.userId;
    contact.name = person.name || contact.name;
    contact.lastMessage = msg;
    contact.unread = !incoming ? 0 : contact.unread + (msg.id > (seen[person.userId] || 0) ? 1 : 0);
    contacts.set(person.userId, contact);
  });
  const recent = [...contacts.values()].sort((a, b) => b.lastMessage.id - a.lastMessage.id);
  friends.forEach((friend) => {
    const contact = contacts.get(friend.userId);
    if (contact) contact.name = friend.name || contact.name;
  });
  return [...recent, ...friends.filter((f) => !contacts.has(f.userId)).map((f) => ({ ...f, unread: 0 }))];
}

export function loadSeen(userId, storage) {
  try {
    return JSON.parse((storage || window.localStorage).getItem(SEEN_KEY_PREFIX + userId)) || {};
  } catch {
    return {};
  }
}

export function saveSeen(userId, seen, storage) {
  try {
    (storage || window.localStorage).setItem(SEEN_KEY_PREFIX + userId, JSON.stringify(seen));
  } catch {
    // Storage can be full or blocked; unread counts then reset on reload
  }
}
