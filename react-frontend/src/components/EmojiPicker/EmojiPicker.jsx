import React, { useEffect, useRef, useState } from "react";
import { EMOJI_GROUPS, emojiName, getRecentEmojis, rememberEmoji, searchEmojis } from "../../services/emojis";
import Icon from "../Common/Icon";

/**
 * All emojis with search and the recently used ones. The arrow keys move between them, so that Tab
 * doesn't have to pass every single one. Escape closes.
 */
export default function EmojiPicker({ title, userId, onPick, onClose }) {
  const [query, setQuery] = useState("");
  // Read once: the order must not change under the finger
  const [recent] = useState(() => getRecentEmojis(userId));
  const [current, setCurrent] = useState("");
  const listRef = useRef(null);
  const searchRef = useRef(null);

  // On a phone this would open the keyboard over the emojis
  useEffect(() => {
    if (window.matchMedia("(hover: hover)").matches) searchRef.current.focus();
    else listRef.current.focus();
  }, []);

  const typed = query.trim();
  const groups = typed
    ? [{ name: "Results", emojis: searchEmojis(typed) }]
    : [
        ...(recent.length > 0 ? [{ name: "Recent", emojis: recent.map((char) => ({ char, words: emojiName(char) })) }] : []),
        ...EMOJI_GROUPS,
      ];
  const keys = groups.flatMap((group) => group.emojis.map(({ char }) => `${group.name} ${char}`));
  const tabStop = keys.includes(current) ? current : keys[0];

  const pick = (char) => {
    rememberEmoji(userId, char);
    onPick(char);
  };

  const buttons = () => [...listRef.current.querySelectorAll("button")];

  const moveFocus = (e) => {
    const all = buttons();
    const from = all.indexOf(document.activeElement);
    let to = { ArrowRight: from + 1, ArrowLeft: from - 1, Home: 0, End: all.length - 1 }[e.key];
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      // The nearest one in the next row
      const here = all[from]?.getBoundingClientRect();
      const down = e.key === "ArrowDown";
      const others = all.map((button) => button.getBoundingClientRect());
      const rows = here ? others.filter((box) => (down ? box.top > here.top + 4 : box.top < here.top - 4)) : [];
      const row = down ? Math.min(...rows.map((box) => box.top)) : Math.max(...rows.map((box) => box.top));
      const distance = (box) => (Math.abs(box.top - row) < 4 ? Math.abs(box.left - here.left) : Infinity);
      if (rows.length > 0) to = others.reduce((best, box, i) => (distance(box) < distance(others[best]) ? i : best), 0);
      else if (!here) to = 0;
      else if (!down) searchRef.current.focus();
    }
    if (to === undefined && !e.key.startsWith("Arrow")) return;
    e.preventDefault();
    all[to]?.focus();
  };

  return (
    <div
      className="ig-picker emoji-picker"
      role="group"
      aria-label={title}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onClose();
      }}
    >
      <div className="ig-details-head">
        <h3>{title}</h3>
        <button type="button" className="btn btn-icon" aria-label="Close emojis" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <input
        ref={searchRef}
        type="search"
        className="input"
        aria-label="Search emojis"
        placeholder="Search, for example popcorn"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            buttons()[0]?.focus();
          } else if (e.key === "Enter") {
            e.preventDefault();
            const first = typed && searchEmojis(typed)[0];
            if (first) pick(first.char);
          }
        }}
      />
      {!typed && (
        <div className="emoji-tabs" role="group" aria-label="Jump to">
          {groups.map((group) => (
            <button
              key={group.name}
              type="button"
              title={group.name}
              aria-label={group.name}
              onClick={() => {
                const list = listRef.current;
                list.scrollTop = list.querySelector(`[data-group="${group.name}"]`).offsetTop - list.offsetTop;
              }}
            >
              {group.name === "Recent" ? "🕒" : group.emojis[0].char}
            </button>
          ))}
        </div>
      )}
      <div className="emoji-list" ref={listRef} tabIndex={-1} onKeyDown={moveFocus}>
        {groups.map((group) => (
          <section key={group.name} data-group={group.name} aria-label={group.name}>
            <h4>{group.name}</h4>
            {group.emojis.length === 0 && <p className="muted">No emoji found. Try another word.</p>}
            <div className="emoji-grid">
              {group.emojis.map(({ char, words }) => {
                const key = `${group.name} ${char}`;
                return (
                  <button
                    key={char}
                    type="button"
                    aria-label={`${char} ${words}`}
                    title={words}
                    tabIndex={key === tabStop ? 0 : -1}
                    onFocus={() => setCurrent(key)}
                    onClick={() => pick(char)}
                  >
                    {char}
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
