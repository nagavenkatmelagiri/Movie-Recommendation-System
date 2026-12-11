export function formatAverageRating(value) {
  const num = Number(value);
  if (value === null || value === undefined || !Number.isFinite(num) || num <= 0) {
    return "Not rated";
  }
  return num.toFixed(1);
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
  return `${Math.round(num)}% MATCH`;
}
