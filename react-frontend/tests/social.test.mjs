import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  EMOJI_GROUPS, emojiName, getRecentEmojis, insertAt, isEmojiOnly, QUICK_REACTIONS, rememberEmoji, searchEmojis,
} from "../src/services/emojis.js";
import { cropBox, moveCrop } from "../src/services/pictureCrop.js";

const all = EMOJI_GROUPS.flatMap((group) => group.emojis);

test("the server allows exactly the emojis of the picker", () => {
  const file = fs.readFileSync(new URL("../../django-backend/apps/chat/emojis.py", import.meta.url), "utf8");
  const server = file.match(/frozenset\("""([^"]+)"""/)[1].trim().split(/\s+/);
  assert.deepEqual(server, all.map((emoji) => emoji.char));
  assert.equal(new Set(server).size, server.length);
  for (const char of QUICK_REACTIONS) assert.ok(server.includes(char), char);
  for (const { char, words } of all) assert.ok(words && isEmojiOnly(char), char);
});

test("emojis are found by the start of any word", () => {
  const found = (text) => searchEmojis(text).map((emoji) => emoji.char);
  assert.ok(found("POPC").includes("🍿"));
  assert.ok(found("sci fi").includes("🤖"));
  assert.deepEqual(found("red heart"), ["❤️"]);
  assert.deepEqual(found("🦖"), ["🦖"]);
  assert.deepEqual(found("zzzzzz"), []);
  assert.equal(emojiName("🍿"), "popcorn cinema snack");
});

test("only one to three emojis on their own are shown large", () => {
  for (const text of ["🍿", "👍🏽👍🏽", "👨‍👩‍👧‍👦 🏳️‍🌈 🇮🇳", "❤️‍🔥", "1️⃣"]) assert.equal(isEmojiOnly(text), true, text);
  for (const text of ["", "  ", "🍿🍿🍿🍿", "ok 👍", "123", "#", "?!", null]) assert.equal(isEmojiOnly(text), false, text);
});

test("an emoji replaces the selection and the cursor goes behind it", () => {
  assert.deepEqual(insertAt("Hi you", "👋🏽", 2), { text: "Hi👋🏽 you", cursor: 6 });
  assert.deepEqual(insertAt("Hi you", "🔥", 3, 6), { text: "Hi 🔥", cursor: 5 });
  assert.deepEqual(insertAt("", "🔥"), { text: "🔥", cursor: 2 });
});

test("recent emojis are kept per person, newest first, and bad data is ignored", (t) => {
  const store = new Map();
  globalThis.localStorage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
  t.after(() => delete globalThis.localStorage);
  assert.deepEqual(getRecentEmojis(1), []);
  for (const char of ["🔥", "🍿", "🔥"]) rememberEmoji(1, char);
  assert.deepEqual(getRecentEmojis(1), ["🔥", "🍿"]);
  assert.deepEqual(getRecentEmojis(2), []);
  all.slice(0, 30).forEach((emoji) => rememberEmoji(1, emoji.char));
  assert.equal(getRecentEmojis(1).length, 16);
  store.set("mz_recent_emojis_1", '["<b>", "🍿"]');
  assert.deepEqual(getRecentEmojis(1), ["🍿"]);
  store.set("mz_recent_emojis_1", "{broken");
  assert.deepEqual(getRecentEmojis(1), []);
});

test("the crop is a square that never leaves the photo", () => {
  const wide = { width: 1200, height: 400, zoom: 1, x: 0.5, y: 0.5 };
  assert.deepEqual(cropBox(wide), { side: 400, left: 400, top: 0 });
  assert.deepEqual(cropBox({ ...wide, zoom: 2 }), { side: 200, left: 500, top: 100 });
  const left = moveCrop(wide, 5, 0); // dragging to the right shows what is on the left
  assert.deepEqual(cropBox(left), { side: 400, left: 0, top: 0 });
  assert.equal(cropBox(moveCrop(left, -0.5, -9)).left, 200); // no way to go back first
  const corner = moveCrop({ ...wide, zoom: 4 }, -99, -99);
  const zoomedOut = cropBox({ ...corner, zoom: 1 });
  assert.deepEqual(zoomedOut, { side: 400, left: 800, top: 0 });
});
