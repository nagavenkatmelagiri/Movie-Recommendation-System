import test from "node:test";
import assert from "node:assert/strict";
import { buildContacts, getConversationWith, loadSeen, mergeMessages, saveSeen } from "../src/services/inbox.js";
import { startPolling } from "../src/services/polling.js";

const msg = (id, senderId, receiverId) => ({
  id, senderId, receiverId, senderName: `U${senderId}`, receiverName: `U${receiverId}`, message: `m${id}`,
});

test("B1: the inbox lists everyone who exchanged messages, then the other people followed", () => {
  const messages = [msg(1, 1, 2), msg(2, 3, 1), msg(3, 3, 1), msg(4, null, 1)];
  const friends = [{ userId: 2, name: "Bob" }, { userId: 5, name: "Eve" }];
  const contacts = buildContacts({ userId: 1, messages, friends });
  assert.deepEqual(contacts.map((c) => [c.userId, c.name, c.unread]), [[3, "U3", 2], [2, "Bob", 0], [5, "Eve", 0]]);
  assert.equal(contacts[0].lastMessage.id, 3);
  assert.deepEqual(getConversationWith(messages, 1, 3).map((m) => m.id), [2, 3]);
});

test("B1: opening or answering a chat makes its messages read; later ones are unread again", () => {
  const messages = [msg(1, 2, 1), msg(2, 2, 1)];
  const unread = (list, seen) => buildContacts({ userId: 1, messages: list, seen })[0].unread;
  assert.equal(unread(messages, {}), 2);
  assert.equal(unread(messages, { 2: 1 }), 1);
  assert.equal(unread(messages, { 2: 2 }), 0);
  assert.equal(unread([...messages, msg(3, 1, 2)], {}), 0);
  assert.equal(unread([...messages, msg(3, 1, 2), msg(4, 2, 1)], { 2: 2 }), 1);
});

test("B1: merging keeps order, drops duplicates, and read state survives bad storage", () => {
  assert.deepEqual(mergeMessages([msg(1, 1, 2), msg(4, 1, 2)], [msg(4, 1, 2), msg(3, 2, 1)]).map((m) => m.id), [1, 3, 4]);
  const store = {};
  const storage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = v) };
  saveSeen(1, { 2: 7 }, storage);
  assert.deepEqual(loadSeen(1, storage), { 2: 7 });
  assert.deepEqual(loadSeen(9, storage), {});
  assert.deepEqual(loadSeen(1, { getItem: () => "{broken" }), {});
});

test("B1: polling pauses while the tab is hidden, resumes at once, never overlaps, and stops", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const page = new EventTarget();
  page.hidden = false;
  const setHidden = (hidden) => {
    page.hidden = hidden;
    page.dispatchEvent(new Event("visibilitychange"));
  };
  const settle = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  let calls = 0;
  let finish;
  const stop = startPolling(() => (calls++, new Promise((resolve) => (finish = resolve))), 5000, page);

  t.mock.timers.tick(5000);
  assert.equal(calls, 1);
  t.mock.timers.tick(20000);
  assert.equal(calls, 1, "waits for the running request");
  finish();
  await settle();
  t.mock.timers.tick(5000);
  assert.equal(calls, 2);
  finish();
  await settle();

  setHidden(true);
  t.mock.timers.tick(60000);
  assert.equal(calls, 2, "paused while hidden");
  setHidden(false);
  assert.equal(calls, 3, "runs at once when visible again");
  stop();
  finish();
  await settle();
  t.mock.timers.tick(60000);
  setHidden(false);
  assert.equal(calls, 3, "stopped");
});
