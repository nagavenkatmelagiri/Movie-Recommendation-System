import { submitRating } from "./ratingService.js";
import { upsertWatchlist } from "./watchlistService.js";

/**
 * Save what the user changed in the movie dialog.
 *
 * `notes` are private and only ever go to the watchlist. `reviewText` is public and
 * only ever goes to the rating. Fields the user did not edit are left out, so the
 * server keeps whatever is already stored.
 */
export async function saveMovieChanges({ movieId, status, notes, score, reviewText, edited = {} }) {
  const hasScore = Number(score) >= 1 && Number(score) <= 5;

  if (edited.review && String(reviewText || "").trim() && !hasScore) {
    throw new Error("Choose a star rating to post your review.");
  }

  if (hasScore && (edited.rating || edited.review)) {
    await submitRating({
      movieId,
      score,
      reviewText: edited.review ? String(reviewText || "") : undefined,
    });
  }

  return upsertWatchlist({
    movieId,
    status: edited.status ? status : undefined,
    notes: edited.notes ? String(notes || "") : undefined,
    userRating: hasScore ? Number(score) : undefined,
  });
}
