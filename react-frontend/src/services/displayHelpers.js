export function formatAverageRating(value) {
  const num = Number(value);
  if (value === null || value === undefined || !Number.isFinite(num) || num <= 0) {
    return "Not rated";
  }
  return num.toFixed(1);
}

export const STATUS_LABELS = {
  PLAN_TO_WATCH: "Plan to Watch",
  WATCHING: "Watching",
  COMPLETED: "Completed",
  FAVORITE: "Favorite",
};

const YEAR_SUFFIX = /\s*\(\d{4}\)\s*$/;

/** MovieLens titles as people write them: "Matrix, The (1999)" becomes "The Matrix". The year is shown separately. */
export function displayTitle(title) {
  return String(title || "Untitled")
    .replace(YEAR_SUFFIX, "")
    .trim()
    .replace(/^([^(]+), (The|A|An|Les|La|Le|El|Il|Der|Die|Das)(?= \(|$)/, "$2 $1");
}

/** For places that show no year of their own. */
export function displayTitleWithYear(title) {
  return displayTitle(title) + (String(title || "").match(YEAR_SUFFIX)?.[0] || "");
}

export function splitGenres(movie) {
  const genres = Array.isArray(movie?.genres) && movie.genres.length > 0 ? movie.genres : String(movie?.genre || "").split(/[|,]/);
  return genres.map((genre) => String(genre).trim()).filter(Boolean);
}

/** Confirmation for quick add, which may have found the movie already saved. */
export function formatQuickAddMessage(title, entry) {
  const label = STATUS_LABELS[entry?.status];
  return label ? `"${title}" is in your Watchlist (${label}).` : `"${title}" is in your Watchlist.`;
}

export function formatMatchBadge(movie) {
  const rawScore = movie?.matchScore;
  if (rawScore === null || rawScore === undefined || rawScore === "" || typeof rawScore === "boolean") {
    return "Recommended for you";
  }
  const num = Number(rawScore);
  if (!Number.isFinite(num) || num < 0) {
    return "Recommended for you";
  }
  if (num === 0) return "Popular pick";
  return `${Math.round(num)}% MATCH`;
}
