export function formatAverageRating(value) {
  const num = Number(value);
  if (value === null || value === undefined || !Number.isFinite(num) || num <= 0) {
    return "Not rated";
  }
  return num.toFixed(1);
}

const STATUS_LABELS = {
  PLAN_TO_WATCH: "Plan to Watch",
  WATCHING: "Watching",
  COMPLETED: "Completed",
  FAVORITE: "Favorite",
};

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
