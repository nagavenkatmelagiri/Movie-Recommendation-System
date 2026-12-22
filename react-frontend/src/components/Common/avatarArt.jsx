import React from "react";

const INK = "#121110";
const CREAM = "#f5f2ea";
const GOLD = "#ffc72e";
const RED = "#e2583e";
const TEAL = "#2f8f83";
const BLUE = "#3f6fb5";
const PLUM = "#7a4b8c";
const NIGHT = "#2c3558";
const GREY = "#b5afa3";

/** Ready-made profile pictures on a 64 x 64 grid. The server knows their names (accounts/pictures.py). */
export const AVATARS = {
  popcorn: ["Popcorn", RED, (
    <>
      <g fill={GOLD}>
        <circle cx="22" cy="24" r="7" /><circle cx="32" cy="19" r="8" /><circle cx="42" cy="24" r="7" />
      </g>
      <g fill={CREAM}><circle cx="27" cy="26" r="5" /><circle cx="37" cy="26" r="5" /></g>
      <path d="M16 28h32l-4 24H20z" fill={CREAM} />
      <path d="M22 28h6l1 24h-5zM36 28h6l-2 24h-5z" fill={INK} />
    </>
  )],
  camera: ["Film camera", TEAL, (
    <>
      <circle cx="24" cy="20" r="8" fill={INK} /><circle cx="40" cy="21" r="7" fill={INK} />
      <circle cx="24" cy="20" r="3" fill={GOLD} /><circle cx="40" cy="21" r="2.5" fill={GOLD} />
      <rect x="14" y="28" width="28" height="20" rx="2" fill={CREAM} />
      <path d="M42 35l10-6v18l-10-6z" fill={GOLD} />
      <circle cx="24" cy="38" r="4" fill={RED} />
    </>
  )],
  clapper: ["Clapperboard", GOLD, (
    <>
      <path d="M13 24l36-9 2 8-36 9z" fill={CREAM} />
      <path d="M19 22.5l7-1.8 3 7-7 1.8zM33 19l7-1.8 3 7-7 1.8z" fill={INK} />
      <rect x="14" y="31" width="37" height="20" rx="1" fill={INK} />
      <path d="M19 38h27M19 44h16" stroke={CREAM} strokeWidth="2.5" />
    </>
  )],
  reel: ["Film reel", PLUM, (
    <>
      <path d="M32 52h20" stroke={CREAM} strokeWidth="4" />
      <circle cx="32" cy="32" r="20" fill={CREAM} />
      <g fill={PLUM}>
        <circle cx="32" cy="20" r="5" /><circle cx="43.4" cy="28.3" r="5" /><circle cx="39" cy="41.7" r="5" />
        <circle cx="25" cy="41.7" r="5" /><circle cx="20.6" cy="28.3" r="5" />
      </g>
      <circle cx="32" cy="32" r="3" fill={INK} />
    </>
  )],
  ticket: ["Cinema ticket", BLUE, (
    <g transform="rotate(-14 32 32)">
      <path d="M10 22h44v6a4 4 0 0 0 0 8v6H10v-6a4 4 0 0 0 0-8z" fill={GOLD} />
      <path d="M42 24v16" stroke={INK} strokeWidth="2" strokeDasharray="3 2.5" />
      <path d="M27 25l2.2 4.6 5 .6-3.7 3.4 1 5-4.5-2.5-4.5 2.5 1-5-3.7-3.4 5-.6z" fill={INK} />
    </g>
  )],
  glasses: ["3D glasses", CREAM, (
    <>
      <path d="M8 24h48v5l-2 14H36l-3-8h-2l-3 8H10L8 29z" fill={INK} />
      <path d="M13 29h14l-2 9H14z" fill={RED} /><path d="M37 29h14l-1 9H39z" fill={BLUE} />
    </>
  )],
  megaphone: ["Megaphone", RED, (
    <>
      <path d="M22 38l5 13h6l-4-13z" fill={INK} />
      <path d="M14 27h12l20-11v34L26 39H14z" fill={CREAM} />
      <rect x="12" y="27" width="8" height="12" fill={GOLD} />
      <path d="M50 27a8 8 0 0 1 0 12" stroke={GOLD} strokeWidth="3" fill="none" />
    </>
  )],
  chair: ["Director's chair", TEAL, (
    <>
      <path d="M19 13v41M45 13v41" stroke={INK} strokeWidth="3" />
      <path d="M20 37l24 17M44 37L20 54" stroke={INK} strokeWidth="3" />
      <rect x="17" y="15" width="30" height="9" fill={GOLD} />
      <rect x="16" y="33" width="32" height="6" fill={CREAM} />
    </>
  )],
  ghost: ["Ghost", PLUM, (
    <>
      <path d="M16 52V30a16 16 0 0 1 32 0v22l-5.3-5-5.3 5-5.4-5-5.3 5-5.3-5z" fill={CREAM} />
      <ellipse cx="26" cy="30" rx="3" ry="4" fill={INK} /><ellipse cx="38" cy="30" rx="3" ry="4" fill={INK} />
      <ellipse cx="32" cy="39" rx="3.5" ry="4" fill={INK} />
    </>
  )],
  robot: ["Robot", BLUE, (
    <>
      <path d="M32 19v-7" stroke={CREAM} strokeWidth="3" /><circle cx="32" cy="11" r="3.5" fill={GOLD} />
      <rect x="9" y="28" width="6" height="11" fill={GREY} /><rect x="49" y="28" width="6" height="11" fill={GREY} />
      <rect x="15" y="19" width="34" height="30" rx="4" fill={CREAM} />
      <circle cx="25" cy="31" r="5" fill={INK} /><circle cx="39" cy="31" r="5" fill={INK} />
      <circle cx="26" cy="30" r="1.8" fill={GOLD} /><circle cx="40" cy="30" r="1.8" fill={GOLD} />
      <path d="M24 42h16" stroke={INK} strokeWidth="3" strokeDasharray="3 1.5" />
    </>
  )],
  rocket: ["Rocket", NIGHT, (
    <>
      <g fill={CREAM}><circle cx="14" cy="16" r="1.5" /><circle cx="51" cy="22" r="1.5" /><circle cx="16" cy="44" r="1.5" /><circle cx="48" cy="48" r="1.5" /></g>
      <path d="M27 44h10l-5 13z" fill={GOLD} />
      <path d="M22 45V33l-7 9v7zM42 45V33l7 9v7z" fill={RED} />
      <path d="M32 7c8 7 10 15 10 24l-3 14H25l-3-14c0-9 2-17 10-24z" fill={CREAM} />
      <circle cx="32" cy="26" r="5" fill={BLUE} />
    </>
  )],
  moon: ["Moon", NIGHT, (
    <>
      <circle cx="32" cy="32" r="20" fill={GOLD} />
      <g fill="#d99f10"><circle cx="24" cy="24" r="4" /><circle cx="41" cy="30" r="3" /><circle cx="37" cy="43" r="4.5" /><circle cx="22" cy="39" r="2.5" /></g>
      <path d="M8 45c8-6 15-4 20 0 7-5 18-5 28 1v18H8z" fill={GREY} />
    </>
  )],
};

export default function AvatarArt({ name }) {
  const [, background, drawing] = AVATARS[name];
  return (
    <svg viewBox="0 0 64 64" focusable="false">
      <rect width="64" height="64" fill={background} />
      {drawing}
    </svg>
  );
}
