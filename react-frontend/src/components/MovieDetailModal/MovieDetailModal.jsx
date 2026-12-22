import React, { useState, useEffect, useRef } from "react";
import { fetchMovieMetadata } from "../../services/tmdbService";
import Dialog from "../Common/Dialog";
import FilmArt, { usePoster } from "../Common/FilmArt";
import Icon from "../Common/Icon";
import StarRating from "../Common/StarRating";
import { extractApiErrorMessage } from "../../services/apiConfig";
import { displayTitle, formatAverageRating, splitGenres, STATUS_LABELS } from "../../services/displayHelpers";
import { getUserMovieRating } from "../../services/ratingService";
import { saveMovieChanges } from "../../services/movieSaveService";
import { getWatchlistEntry } from "../../services/watchlistService";

export default function MovieDetailModal({
  movie,
  onClose,
  userId,
  onWatchlistAdded,
  currentWatchlistStatus,
}) {
  const [meta, setMeta] = useState({ posterUrl: null, backdropUrl: null, overview: null, embedTrailerUrl: null });
  // A friend's watchlist item also carries a status and rating. Only start from the user's own.
  const ownEntry = Number(movie.userId) === Number(userId) ? movie : null;
  const [selectedStatus, setSelectedStatus] = useState(
    currentWatchlistStatus || ownEntry?.status || "PLAN_TO_WATCH"
  );
  const [myRating, setMyRating] = useState(ownEntry?.userRating || 0);
  const [notes, setNotes] = useState(ownEntry?.notes || "");
  const [entryNotice, setEntryNotice] = useState("");
  const [ratingNotice, setRatingNotice] = useState("");
  const [review, setReview] = useState("");
  // Which fields the user has changed. Only these are saved, and loaded data never replaces them.
  const editedRef = useRef({});
  const [isSaved, setIsSaved] = useState(false);
  const [showTrailer, setShowTrailer] = useState(false);
  const poster = usePoster(movie, meta.posterUrl);
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    let isMounted = true;
    setShowTrailer(false);
    setSaveError("");
    setEntryNotice("");
    setRatingNotice("");
    editedRef.current = {};

    // Load what this user has already saved for the movie
    const normalizedUserId = Number(userId) || 0;
    if (movie.movieId && normalizedUserId > 0) {
      getWatchlistEntry(normalizedUserId, movie.movieId)
        .then((entry) => {
          if (!isMounted || !entry) return;
          if (!editedRef.current.status) setSelectedStatus(entry.status);
          if (!editedRef.current.notes) setNotes(entry.notes || "");
          setEntryNotice("In your watchlist.");
        })
        .catch(() => {
          if (isMounted) {
            setEntryNotice("Your saved status and notes could not be loaded. Saving keeps anything you do not change.");
          }
        });

      getUserMovieRating(normalizedUserId, movie.movieId)
        .then((data) => {
          if (isMounted && data) {
            if (data.score && !editedRef.current.rating) setMyRating(data.score);
            if (data.reviewText && !editedRef.current.review) setReview(data.reviewText);
          }
        })
        .catch(() => {
          if (isMounted) {
            setRatingNotice("Your saved rating and review could not be loaded. Saving keeps anything you do not change.");
          }
        });
    }

    fetchMovieMetadata(movie.title, movie.releaseYear, movie.movieId)
      .then((data) => {
        if (isMounted) setMeta(data);
      })
      .catch(() => {}); // the dialog works without a poster or trailer

    return () => {
      isMounted = false;
    };
  }, [movie, userId]);

  const genres = splitGenres(movie);
  const rating = formatAverageRating(movie.averageRating);

  const markEdited = (field) => {
    editedRef.current = { ...editedRef.current, [field]: true };
  };

  const handleStatusChange = (e) => {
    markEdited("status");
    setSelectedStatus(e.target.value);
  };

  const trailerSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
    `${movie.title} ${movie.releaseYear || ""} official trailer`
  )}`;

  const handleSave = async () => {
    const movieId = Number(movie?.movieId);
    if (!movieId) return;
    setSaveError("");
    const edited = editedRef.current;
    editedRef.current = {};

    try {
      const saved = await saveMovieChanges({
        movieId,
        status: selectedStatus,
        notes,
        score: myRating,
        reviewText: review,
        edited,
      });

      if (onWatchlistAdded) {
        onWatchlistAdded({ ...movie, ...saved });
      }

      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 2500);
    } catch (err) {
      editedRef.current = { ...edited, ...editedRef.current };
      setSaveError(extractApiErrorMessage(err, "Failed to save watchlist or rating."));
    }
  };

  return (
    <Dialog labelledBy="movie-dialog-title" className="cinematic-modal" onClose={onClose}>
      <header className="film-header">
        {meta.backdropUrl && <img className="hero-backdrop" src={meta.backdropUrl} alt="" />}
        <div className={`film-header-art ${poster.url ? "" : "no-poster"}`}>
          <FilmArt movie={movie} poster={poster} plain />
        </div>
        <div>
          <h2 id="movie-dialog-title" className="display">
            {displayTitle(movie.title)}
          </h2>
          <p className="film-facts">
            <span>{movie.releaseYear || "Year unknown"}</span>
            {genres.length > 0 && <span>{genres.join(", ")}</span>}
            <span>{rating === "Not rated" ? rating : `★ ${rating} / 5`}</span>
          </p>
          <p className="film-overview">
            {movie.overview || meta.overview || "No overview is available for this movie."}
          </p>
          {meta.embedTrailerUrl ? (
            <button
              type="button"
              className="btn trailer-play-btn"
              aria-expanded={showTrailer}
              onClick={() => setShowTrailer(!showTrailer)}
            >
              <Icon name={showTrailer ? "close" : "play"} /> {showTrailer ? "Hide Trailer" : "Watch Trailer"}
            </button>
          ) : (
            <a className="btn trailer-play-btn" href={trailerSearchUrl} target="_blank" rel="noopener noreferrer">
              <Icon name="external" /> Search YouTube for a trailer
            </a>
          )}
        </div>
      </header>

      {showTrailer && meta.embedTrailerUrl && (
        <div className="trailer">
          <iframe
            src={meta.embedTrailerUrl}
            title={`${displayTitle(movie.title)} trailer`}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
          <a href={trailerSearchUrl} target="_blank" rel="noopener noreferrer">
            Search on YouTube instead
          </a>
        </div>
      )}

      <form
        className="dialog-body form"
        onSubmit={(e) => {
          e.preventDefault();
          handleSave();
        }}
      >
        {entryNotice && <p role="status">{entryNotice}</p>}
        {ratingNotice && <p role="status">{ratingNotice}</p>}
        <div className="film-form-row">
          <div className="field" role="group" aria-label="Your rating">
            Your rating
            <StarRating
              value={myRating}
              onChange={(score) => {
                markEdited("rating");
                setMyRating(score);
              }}
            />
          </div>
          <label className="field">
            Watchlist status
            <select className="input" value={selectedStatus} onChange={handleStatusChange}>
              {Object.entries(STATUS_LABELS).map(([status, label]) => (
                <option key={status} value={status}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="field">
          <label htmlFor="movie-private-notes">
            Private notes <span className="muted">(only you can see these)</span>
          </label>
          <textarea
            id="movie-private-notes"
            className="input"
            placeholder="Where you left off, who recommended it..."
            value={notes}
            onChange={(e) => {
              markEdited("notes");
              setNotes(e.target.value);
            }}
            rows="2"
          />
        </div>
        <div className="field">
          <label htmlFor="movie-public-review">
            Public review <span className="muted">(your followers can read this)</span>
          </label>
          <textarea
            id="movie-public-review"
            className="input"
            placeholder="What you thought of it. Needs a star rating."
            value={review}
            onChange={(e) => {
              markEdited("review");
              setReview(e.target.value);
            }}
            maxLength={2000}
            rows="3"
          />
        </div>
        {saveError && (
          <p className="notice notice-error" role="alert">
            {saveError}
          </p>
        )}
        <button type="submit" className="btn btn-primary">
          {isSaved ? (
            <>
              <Icon name="check" /> Saved!
            </>
          ) : (
            "Save Changes"
          )}
        </button>
      </form>
    </Dialog>
  );
}
