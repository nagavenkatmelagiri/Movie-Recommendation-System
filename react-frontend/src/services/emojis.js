/**
 * The emojis of the picker, each with the words it can be found by. They are drawn by the device's own
 * emoji font. The server allows the same ones as reactions: after a change here, also change
 * django-backend/apps/chat/emojis.py (a test compares them).
 */
const GROUPS = {
  Smileys: `
😀 grin happy smile
😃 happy smile
😄 happy laugh smile
😁 beaming grin
😆 laugh haha
😅 sweat relief laugh
😂 tears of joy laugh lol
🤣 rolling laugh lol rofl
🙂 slight smile
🙃 upside down silly
😉 wink
😊 blush happy
😇 angel innocent halo
🥰 love hearts adore
😍 heart eyes love
🤩 star eyes wow amazed
😘 kiss
😋 yummy tasty
😜 tongue wink silly
🤪 crazy zany
🤗 hug
🤭 giggle oops
🤫 quiet shh spoiler secret
🤔 thinking hmm
🤨 raised eyebrow doubt
😐 neutral meh
😏 smirk
🙄 eye roll
😬 grimace awkward
😌 relieved calm
😴 sleep boring tired
🤤 drool
🤯 mind blown wow
🥳 party celebrate birthday
😎 cool sunglasses
🤓 nerd geek
🧐 monocle inspect
😕 confused
🙁 sad frown
😮 surprised wow open mouth
😲 astonished shocked
😳 flushed embarrassed
🥺 pleading please
😢 cry sad tear
😭 sobbing cry sad
😱 scream scared horror
😨 fear scared
😰 anxious nervous
😤 huff proud
😡 angry mad
🤬 swearing angry
😈 devil evil villain
💀 skull dead
👻 ghost scary horror
👽 alien space sci-fi
🤖 robot sci-fi
🤡 clown
💩 poop bad`,
  Hands: `
👍 thumbs up yes like good
👎 thumbs down no dislike bad
👏 clap applause bravo
🙌 raised hands hooray
👋 wave hello bye
🤝 handshake deal
🙏 thanks please pray
👌 ok perfect
🤌 pinched fingers chef
✌️ peace victory
🤞 fingers crossed luck
🤟 love you
🤘 rock metal
🤙 call me
👉 point right
👈 point left
👆 point up
👇 point down
✊ fist
👊 punch fist bump
💪 strong muscle
🫶 heart hands love
👀 eyes look watching
🧠 brain smart
🤷 shrug dunno
🤦 facepalm
🙈 see no evil monkey spoiler
🙉 hear no evil monkey
🙊 speak no evil monkey secret`,
  Hearts: `
❤️ red heart love
🧡 orange heart
💛 yellow heart
💚 green heart
💙 blue heart
💜 purple heart
🖤 black heart
🤍 white heart
💔 broken heart sad
❤️‍🔥 heart on fire passion
💕 two hearts
💖 sparkling heart
💘 heart arrow cupid romance
💯 hundred perfect
🔥 fire hot great
✨ sparkles magic
⭐ star
🌟 glowing star
💥 boom explosion action
💫 dizzy
💤 sleep zzz boring
🎉 party celebrate tada
🎊 confetti celebrate
✅ check done yes watched
❌ cross no
❓ question
❗ exclamation important`,
  Movies: `
🍿 popcorn cinema snack
🎬 clapper action film
🎥 movie camera film
📽️ projector film
🎞️ film frames
📺 tv television series
🎟️ ticket cinema admission
🎫 ticket
🎭 theatre drama comedy
🏆 trophy award oscar winner
🥇 gold medal first
🎵 music note song
🎶 music notes soundtrack
🎤 microphone sing
🎧 headphones
🎸 guitar rock
🎹 piano keyboard
🎻 violin
🥁 drum
🎮 video game
🎨 art paint
📚 books
📖 book read
🕵️ detective mystery
🦸 superhero
🦹 villain
🧙 wizard magic fantasy
🧛 vampire horror
🧟 zombie horror
🧚 fairy fantasy
🥷 ninja
👑 crown king queen
⚔️ swords fight
🗡️ dagger
🔫 water pistol
💣 bomb thriller
🚀 rocket space
🛸 ufo alien
🚗 car
🏎️ race car fast
✈️ plane travel
🚢 ship
🏰 castle
💎 gem diamond
💰 money heist
🔮 crystal ball
🗺️ map adventure
⏰ alarm clock time
📱 phone
💡 idea light`,
  Food: `
🍕 pizza
🍔 burger
🍟 fries
🌭 hot dog
🌮 taco
🍣 sushi
🍜 noodles ramen
🍛 curry rice
🥗 salad
🍫 chocolate
🍦 ice cream
🍩 donut
🍪 cookie
🎂 cake birthday
🍓 strawberry
🍌 banana
🍎 apple
🥭 mango
🥤 drink soda cup
☕ coffee tea
🍵 tea
🧋 bubble tea
🍺 beer
🍷 wine
🥂 cheers toast`,
  Nature: `
🐶 dog
🐱 cat
🐭 mouse
🐰 rabbit
🦊 fox
🐻 bear
🐼 panda
🐯 tiger
🦁 lion
🐷 pig
🐸 frog
🐵 monkey
🐔 chicken
🐧 penguin
🦉 owl
🦄 unicorn
🐝 bee
🦋 butterfly
🐢 turtle
🐍 snake
🦖 dinosaur t-rex
🐙 octopus
🦈 shark
🐬 dolphin
🐳 whale
🐉 dragon fantasy
🌹 rose romance
🌻 sunflower
🌈 rainbow
☀️ sun
🌙 moon night
🌍 earth world
⚡ lightning
❄️ snow cold
☔ rain umbrella
🌊 wave sea`,
};

export const EMOJI_GROUPS = Object.entries(GROUPS).map(([name, text]) => ({
  name,
  emojis: text
    .trim()
    .split("\n")
    .map((line) => {
      const space = line.indexOf(" ");
      return { char: line.slice(0, space), words: line.slice(space + 1) };
    }),
}));

export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "🔥", "🍿", "👏"];

const ALL = EMOJI_GROUPS.flatMap((group) => group.emojis);
const WORDS = new Map(ALL.map(({ char, words }) => [char, words]));

/** For screen readers, which name some emojis badly. */
export const emojiName = (char) => WORDS.get(char) || char;

/** Emojis for which every typed word starts one of the words. */
export function searchEmojis(text) {
  const typed = text.toLowerCase().split(/\s+/).filter(Boolean);
  return ALL.filter(({ char, words }) => {
    const known = words.split(/[\s-]+/);
    return typed.every((part) => part === char || known.some((word) => word.startsWith(part)));
  });
}

const RECENT_LIMIT = 16;
const recentKey = (userId) => `mz_recent_emojis_${userId}`;

export function getRecentEmojis(userId) {
  try {
    const list = JSON.parse(localStorage.getItem(recentKey(userId)));
    return Array.isArray(list) ? list.filter((char) => WORDS.has(char)).slice(0, RECENT_LIMIT) : [];
  } catch {
    return [];
  }
}

export function rememberEmoji(userId, char) {
  try {
    const list = [char, ...getRecentEmojis(userId).filter((other) => other !== char)].slice(0, RECENT_LIMIT);
    localStorage.setItem(recentKey(userId), JSON.stringify(list));
  } catch {
    // Private windows may refuse; the picker works without it
  }
}

const ONE_EMOJI = /^(\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3)/u;

/** True for a message of one to three emojis and nothing else, also with skin tones and joined ones. */
export function isEmojiOnly(text) {
  const compact = String(text || "").replace(/\s/g, "");
  if (!compact || compact.length > 60 || typeof Intl.Segmenter !== "function") return false;
  const parts = [...new Intl.Segmenter().segment(compact)].map((part) => part.segment);
  return parts.length <= 3 && parts.every((part) => ONE_EMOJI.test(part));
}

/** Puts `char` in place of the selection. Returns the new text and where the cursor belongs. */
export function insertAt(text, char, start = text.length, end = start) {
  return { text: text.slice(0, start) + char + text.slice(end), cursor: start + char.length };
}
