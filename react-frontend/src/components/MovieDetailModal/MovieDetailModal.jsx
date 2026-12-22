import React, { useState, useEffect, useRef } from "react";
import { getFallbackPoster, fetchMovieMetadata, getVerifiedPosterUrl } from "../../services/tmdbService";
import StarRating from "../Common/StarRating";
import { extractApiErrorMessage } from "../../services/apiConfig";
import { formatAverageRating } from "../../services/displayHelpers";
import { getUserMovieRating } from "../../services/ratingService";
import { saveMovieChanges } from "../../services/movieSaveService";
import { getWatchlistEntry } from "../../services/watchlistService";

export default function MovieDetailModal({
  movie,
  onClose,
  userId,
  userRating = 0,
  onSaveRating,
  onWatchlistAdded,
  currentWatchlistStatus,
}) {
  const [meta, setMeta] = useState({ posterUrl: null, backdropUrl: null, overview: null, embedTrailerUrl: null });
  const [loadingMeta, setLoadingMeta] = useState(true);
  // A friend's watchlist item also carries a status and rating. Only start from the user's own.
  const ownEntry = movie && Number(movie.userId) === Number(userId) ? movie : null;
  const [selectedStatus, setSelectedStatus] = useState(
    currentWatchlistStatus || ownEntry?.status || "PLAN_TO_WATCH"
  );
  const [myRating, setMyRating] = useState(userRating || ownEntry?.userRating || 0);
  const [notes, setNotes] = useState(ownEntry?.notes || "");
  const [entryNotice, setEntryNotice] = useState("");
  const [ratingNotice, setRatingNotice] = useState("");
  const [review, setReview] = useState("");
  // Which fields the user has changed. Only these are saved, and loaded data never replaces them.
  const editedRef = useRef({});
  const [isSaved, setIsSaved] = useState(false);
  const [showTrailer, setShowTrailer] = useState(false);
  const [imgError, setImgError] = useState(false);

  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    if (!movie) return;
    let isMounted = true;
    setLoadingMeta(true);
    setShowTrailer(false);
    setImgError(false);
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
        if (isMounted) {
          setMeta(data);
          setLoadingMeta(false);
        }
      })
      .catch(() => {
        if (isMounted) setLoadingMeta(false);
      });

    return () => {
      isMounted = false;
    };
  }, [movie, userId]);

  if (!movie) return null;

  const fallback = getFallbackPoster(movie.title, movie.genres || movie.genre, movie.movieId);
  const posterImg = movie.posterUrl || meta.posterUrl || getVerifiedPosterUrl(movie.title, movie.releaseYear);
  const displayGenres = Array.isArray(movie.genres)
    ? movie.genres
    : typeof movie.genre === "string"
    ? movie.genre.split("|")
    : ["Cinema"];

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

  const handleSaveToWatchlist = async () => {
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

      if (onSaveRating && myRating > 0) {
        onSaveRating(movie.movieId, myRating);
      }

      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 2500);
    } catch (err) {
      editedRef.current = { ...edited, ...editedRef.current };
      setSaveError(extractApiErrorMessage(err, "Failed to save watchlist or rating."));
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-content cinematic-modal" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close-btn" onClick={onClose}>
          ✕
        </button>

        {/* Hero Banner Header */}
        <div
          className="modal-banner"
          style={{
            backgroundImage: meta.backdropUrl
              ? `linear-gradient(to bottom, rgba(11, 15, 25, 0.4), rgba(11, 15, 25, 0.95)), url(${meta.backdropUrl})`
              : fallback.gradient,
          }}
        >
          <div className="modal-banner-overlay">
            <div className="banner-top-tags">
              <span className="badge badge-accent">Movie Spotlight</span>
              {meta.embedTrailerUrl ? (
                <button
                  className={`trailer-play-btn ${showTrailer ? "active" : ""}`}
                  onClick={() => setShowTrailer(!showTrailer)}
                >
                  {showTrailer ? "✕ Hide Trailer" : "▶ Watch Trailer"}
                </button>
              ) : (
                <a
                  className="trailer-play-btn"
                  href={trailerSearchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ textDecoration: "none" }}
                >
                  🔎 Search YouTube for a trailer
                </a>
              )}
            </div>

            <h2 className="modal-title">{movie.title}</h2>
            <div className="modal-meta-row">
              <span className="meta-year">{movie.releaseYear || "N/A"}</span>
              <span className="meta-dot">•</span>
              <span className="meta-rating">
                ⭐ {formatAverageRating(movie.averageRating)}
                {formatAverageRating(movie.averageRating) !== "Not rated" ? " / 5.0" : ""}
              </span>
            </div>
            <div className="modal-genres">
              {displayGenres.map((g, i) => (
                <span key={i} className="genre-pill">
                  {g.trim()}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Embedded YouTube Player Drawer */}
        {showTrailer && meta.embedTrailerUrl && (
          <div className="trailer-player-container">
            <div className="trailer-header-bar">
              <span>🎬 Trailer: <strong>{movie.title}</strong></span>
              <div className="trailer-header-actions" style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                <a
                  href={trailerSearchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="yt-direct-link-btn"
                  style={{
                    color: "#ef4444",
                    fontSize: "0.85rem",
                    fontWeight: "600",
                    textDecoration: "none",
                    background: "rgba(239, 68, 68, 0.15)",
                    padding: "4px 10px",
                    borderRadius: "6px",
                    border: "1px solid rgba(239, 68, 68, 0.3)",
                    transition: "all 0.2s ease"
                  }}
                >
                  ↗ Search on YouTube
                </a>
                <button className="close-trailer-small-btn" onClick={() => setShowTrailer(false)}>
                  ✕ Close Trailer
                </button>
              </div>
            </div>
            <div className="trailer-responsive-iframe-box">
              <iframe
                src={meta.embedTrailerUrl}
                title={`${movie.title} trailer`}
                frameBorder="0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              ></iframe>
            </div>
          </div>
        )}

        {/* Modal Body Grid */}
        <div className="modal-body">
          <div className="modal-poster-col">
            {posterImg && !imgError ? (
              <img
                src={posterImg}
                alt={movie.title}
                className="modal-poster-img"
                onError={() => setImgError(true)}
              />
            ) : (
              <div className="modal-fallback-poster" style={{ background: fallback.gradient }}>
                <span className="fallback-genre">{fallback.genreTag}</span>
                <h3 className="fallback-title">{fallback.title}</h3>
              </div>
            )}
          </div>

          <div className="modal-info-col">
            <h3>Overview</h3>
            <p className="modal-overview">
              {movie.overview || meta.overview || "No overview is available for this movie."}
            </p>

            <div className="modal-divider"></div>

            {/* Watchlist & Rating Section */}
            <div className="modal-action-box">
              {entryNotice && <p role="status">{entryNotice}</p>}
              {ratingNotice && <p role="status">{ratingNotice}</p>}
              <div className="action-row">
                <label className="action-label">Watchlist Status:</label>
                <select className="cinematic-select" value={selectedStatus} onChange={handleStatusChange}>
                  <option value="PLAN_TO_WATCH">📌 Plan to Watch</option>
                  <option value="WATCHING">🍿 Currently Watching</option>
                  <option value="COMPLETED">✅ Completed</option>
                  <option value="FAVORITE">❤️ Favorite</option>
                </select>
              </div>

              <div className="action-row-vertical">
                <label className="action-label">Your Rating:</label>
                <StarRating
                  value={myRating}
                  onChange={(score) => {
                    markEdited("rating");
                    setMyRating(score);
                  }}
                  size="lg"
                  showLabel={true}
                />
              </div>

              <div className="action-row-vertical">
                <label className="action-label" htmlFor="movie-private-notes">
                  🔒 Private Notes (only you can see these):
                </label>
                <textarea
                  id="movie-private-notes"
                  className="cinematic-textarea"
                  placeholder="Reminders for yourself, such as where you left off..."
                  value={notes}
                  onChange={(e) => {
                    markEdited("notes");
                    setNotes(e.target.value);
                  }}
                  rows="2"
                />
              </div>

              <div className="action-row-vertical">
                <label className="action-label" htmlFor="movie-public-review">
                  🌐 Public Review (your followers can read this):
                </label>
                <textarea
                  id="movie-public-review"
                  className="cinematic-textarea"
                  placeholder="Share what you thought of this movie. Needs a star rating."
                  value={review}
                  onChange={(e) => {
                    markEdited("review");
                    setReview(e.target.value);
                  }}
                  maxLength={2000}
                  rows="2"
                />
              </div>

              {saveError && <div className="auth-alert-message">{saveError}</div>}

              <button className="primary-glow-btn add-watchlist-btn" onClick={handleSaveToWatchlist}>
                {isSaved ? "✓ Saved!" : "💾 Save Changes"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
