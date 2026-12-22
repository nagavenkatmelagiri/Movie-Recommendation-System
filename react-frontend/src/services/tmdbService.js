// TMDB API Poster & YouTube Trailer Service with caching & fallback generator

const TMDB_API_KEY = import.meta.env.VITE_TMDB_API_KEY || "";
const CACHE_KEY_PREFIX = "tmdb_poster_v15_";

// Poster fallback gradient themes based on genres/movie ID
const GRADIENTS = [
  "linear-gradient(135deg, #1e1b4b 0%, #311b92 50%, #4c1d95 100%)", // Deep Violet
  "linear-gradient(135deg, #0f172a 0%, #1e3a8a 50%, #3b82f6 100%)", // Midnight Blue
  "linear-gradient(135deg, #1c1917 0%, #78350f 50%, #d97706 100%)", // Amber Gold
  "linear-gradient(135deg, #064e3b 0%, #047857 50%, #10b981 100%)", // Emerald Cyan
  "linear-gradient(135deg, #4c0519 0%, #881337 50%, #e11d48 100%)", // Crimson Rose
  "linear-gradient(135deg, #2e1065 0%, #581c87 50%, #a855f7 100%)", // Neon Purple
];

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

export function getFallbackPoster(title = "", genres = [], movieId = 0) {
  const cleanTitle = String(title || "Movie").replace(/\s*\(\d{4}\)\s*$/, "").trim();
  const index = Math.abs(movieId || cleanTitle.split("").reduce((acc, char) => acc + char.charCodeAt(0), 0)) % GRADIENTS.length;
  const gradient = GRADIENTS[index];
  
  let firstGenre = "Cinema";
  if (Array.isArray(genres) && genres.length > 0) {
    firstGenre = String(genres[0]).split(/[,|]/)[0].trim();
  } else if (typeof genres === "string" && genres.trim()) {
    firstGenre = genres.split(/[,|]/)[0].trim();
  }

  return {
    isFallback: true,
    gradient,
    title: cleanTitle,
    genreTag: firstGenre || "Cinema",
  };
}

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

/** Trailer for exactly this film, or null when we do not have one. */
export function getVerifiedTrailerUrl(title, releaseYear) {
  const id = lookUp(YOUTUBE_TRAILER_MAP, title, releaseYear);
  return id ? `https://www.youtube.com/embed/${id}?autoplay=1&rel=0` : null;
}

/** The TMDB search result that is this film, not merely the first result. */
export function pickTmdbMatch(results, title, releaseYear) {
  const wanted = mediaKey(title, releaseYear);
  if (!wanted || !Array.isArray(results)) return null;
  return (
    results.find((r) =>
      [r.title, r.original_title].some(
        (name) => name && mediaKey(name, String(r.release_date || "").slice(0, 4)) === wanted
      )
    ) || null
  );
}

export async function fetchMovieMetadata(title, releaseYear, movieId) {
  if (!title) return { posterUrl: null, backdropUrl: null, overview: null, embedTrailerUrl: null };

  const cleanTitle = String(title).replace(/\s*\(\d{4}\)\s*$/, "").trim();
  const cacheKey = `${CACHE_KEY_PREFIX}${cleanTitle}_${releaseYear || 0}`;
  const defaultEmbed = getVerifiedTrailerUrl(title, releaseYear);
  const defaultPoster = getVerifiedPosterUrl(title, releaseYear);

  // Check local cache
  try {
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached);
      return {
        ...parsed,
        posterUrl: defaultPoster || parsed.posterUrl,
        embedTrailerUrl: defaultEmbed || parsed.embedTrailerUrl,
      };
    }
  } catch (e) {
    // Ignore localStorage errors
  }

  // If TMDB API Key is configured, fetch real posters & video key dynamically
  if (TMDB_API_KEY) {
    try {
      const yearQuery = releaseYear ? `&primary_release_year=${releaseYear}` : "";
      const response = await fetch(
        `https://api.themoviedb.org/3/search/movie?api_key=${TMDB_API_KEY}&query=${encodeURIComponent(normalizeTitle(title))}${yearQuery}`
      );
      const data = await response.json();

      const match = pickTmdbMatch(data.results, title, releaseYear);
      if (match) {
        let trailerKey = null;

        try {
          const videoRes = await fetch(
            `https://api.themoviedb.org/3/movie/${match.id}/videos?api_key=${TMDB_API_KEY}`
          );
          const videoData = await videoRes.json();
          if (videoData.results && videoData.results.length > 0) {
            const trailer = videoData.results.find(
              (v) => v.site === "YouTube" && v.type === "Trailer"
            );
            if (trailer) {
              trailerKey = trailer.key;
            }
          }
        } catch (videoErr) {
          // Fall back
        }

        const embedUrl = trailerKey
          ? `https://www.youtube.com/embed/${trailerKey}?autoplay=1&rel=0`
          : defaultEmbed;

        const result = {
          posterUrl: match.poster_path ? `https://image.tmdb.org/t/p/w500${match.poster_path}` : defaultPoster,
          backdropUrl: match.backdrop_path ? `https://image.tmdb.org/t/p/w1280${match.backdrop_path}` : null,
          overview: match.overview || null,
          tmdbRating: match.vote_average ? match.vote_average.toFixed(1) : null,
          embedTrailerUrl: embedUrl,
        };

        try {
          localStorage.setItem(cacheKey, JSON.stringify(result));
        } catch (e) {}

        return result;
      }
    } catch (err) {
      console.warn("TMDB fetch failed, using stored images only:", err);
    }
  }

  const result = {
    posterUrl: defaultPoster,
    backdropUrl: null,
    overview: null,
    embedTrailerUrl: defaultEmbed,
  };

  return result;
}
