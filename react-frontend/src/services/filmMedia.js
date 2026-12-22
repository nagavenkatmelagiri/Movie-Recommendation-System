// Django sends the posters and trailers it has from TMDB. These short lists fill in for well-known films.

// Poster images for well-known films, keyed by exact "title (year)"
const POSTER_MAP = {
  "inception (2010)": "https://image.tmdb.org/t/p/w500/9gk7adHYeDvHkCSEqAvQNLV5Uge.jpg",
  "the matrix (1999)": "https://m.media-amazon.com/images/I/51EG732BV3L._AC_.jpg",
  "titanic (1997)": "https://upload.wikimedia.org/wikipedia/en/1/18/Titanic_%281997_film%29_poster.png",
  "the dark knight (2008)": "https://image.tmdb.org/t/p/w500/qJ2tW6WMUDux911r6m7haRef0WH.jpg",
  "interstellar (2014)": "https://image.tmdb.org/t/p/w500/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg",
  "pulp fiction (1994)": "https://image.tmdb.org/t/p/w500/d5iIlFn5s0ImszYzBPb8JPIfbXD.jpg",
  "toy story (1995)": "https://upload.wikimedia.org/wikipedia/en/1/13/Toy_Story.jpg",
  "forrest gump (1994)": "https://image.tmdb.org/t/p/w500/arw2vcBveWOVZr6pxd9XTd1TdQa.jpg",
  "the shawshank redemption (1994)": "https://upload.wikimedia.org/wikipedia/en/8/81/ShawshankRedemptionMoviePoster.jpg",
  "fight club (1999)": "https://image.tmdb.org/t/p/w500/pB8BM7pdSp6B6Ih7QZ4DrQ3PmJK.jpg",
  "gladiator (2000)": "https://upload.wikimedia.org/wikipedia/en/f/fb/Gladiator_%282000_film_poster%29.png",
  "avatar (2009)": "https://image.tmdb.org/t/p/w500/kyeqWdyUXW608qlYkRqosgbbJyK.jpg",
  "jurassic park (1993)": "https://upload.wikimedia.org/wikipedia/en/e/e7/Jurassic_Park_poster.jpg",
  "the avengers (2012)": "https://upload.wikimedia.org/wikipedia/en/8/8a/The_Avengers_%282012_film%29_poster.jpg",
  "spirited away (2001)": "https://upload.wikimedia.org/wikipedia/en/d/db/Spirited_Away_Japanese_poster.png",
  "the silence of the lambs (1991)": "https://upload.wikimedia.org/wikipedia/en/8/86/The_Silence_of_the_Lambs_poster.jpg",
  "goodfellas (1990)": "https://upload.wikimedia.org/wikipedia/en/7/7b/Goodfellas.jpg",
  "the lord of the rings: the return of the king (2003)": "https://upload.wikimedia.org/wikipedia/en/4/48/Lord_Rings_Return_King.jpg",
  "spider-man: into the spider-verse (2018)": "https://upload.wikimedia.org/wikipedia/en/f/fa/Spider-Man_Into_the_Spider-Verse_poster.png",
  "raiders of the lost ark (1981)": "https://upload.wikimedia.org/wikipedia/en/4/4c/Raiders_of_the_Lost_Ark.jpg",
  "the godfather (1972)": "https://image.tmdb.org/t/p/w500/3bhkrj58Vtu7enYsRolD1fZdja1.jpg",
};

// YouTube trailer IDs, keyed by exact "title (year)"
const YOUTUBE_TRAILER_MAP = {
  "inception (2010)": "YoHD9XEInc0",
  "the dark knight (2008)": "EXeTwQWrcwY",
  "interstellar (2014)": "zSWdZVtXT7E",
  "pulp fiction (1994)": "s7EdQ4FqbhY",
  "the matrix (1999)": "vKQi3bBA1y8",
  "toy story (1995)": "v-PjgYDrg70",
  "forrest gump (1994)": "bLvqoHBptjg",
  "the shawshank redemption (1994)": "6hB3S9bIaco",
  "fight club (1999)": "6JnN1DmbqoU",
  "gladiator (2000)": "P5ieIbInFpg",
  "jurassic park (1993)": "lc0UehYemQA",
  "the avengers (2012)": "sXT4uBpGxNY",
  "spirited away (2001)": "ByXuk9QqQkk",
  "the silence of the lambs (1991)": "W6Mm8Sbe__o",
  "goodfellas (1990)": "qo5jJpHtI1Y",
  "spider-man: into the spider-verse (2018)": "tg52up16eq0",
  "the lord of the rings: the return of the king (2003)": "r5X-hFf6Bwo",
  "the godfather (1972)": "UaVTIH8mujA",
};

const YEAR_SUFFIX = /\s*\((\d{4})\)\s*$/;

/** "Matrix, The (1999)" (the MovieLens style) and "The Matrix" both become "the matrix". */
export function normalizeTitle(title) {
  return String(title || "")
    .replace(YEAR_SUFFIX, "")
    .trim()
    .replace(/^(.*), (The|A|An)$/i, "$2 $1")
    .toLowerCase();
}

// Titles repeat across years (Titanic 1953 and 1997), so a match needs title and year.
function mediaKey(title, releaseYear) {
  const year = Number(releaseYear) || Number(String(title || "").match(YEAR_SUFFIX)?.[1]) || null;
  return year ? `${normalizeTitle(title)} (${year})` : null;
}

function lookUp(map, title, releaseYear) {
  const key = mediaKey(title, releaseYear);
  return key && Object.hasOwn(map, key) ? map[key] : null;
}

/** Poster for exactly this film, or null when we do not have one. */
export function getVerifiedPosterUrl(title, releaseYear) {
  return lookUp(POSTER_MAP, title, releaseYear);
}

/** Address of the trailer's player: the one from TMDB, else from the list above, or null. */
export function getTrailerUrl({ trailerKey, title, releaseYear }) {
  const id = trailerKey || lookUp(YOUTUBE_TRAILER_MAP, title, releaseYear);
  return id ? `https://www.youtube.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0` : null;
}
