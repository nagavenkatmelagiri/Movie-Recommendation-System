import React, { useState, useEffect } from "react";
import axios from "axios";
import { getFallbackPoster, fetchMovieMetadata, getVerifiedPosterUrl } from "../../services/tmdbService";
import StarRating from "../Common/StarRating";
import { API_BASE_URL } from "../../services/apiConfig";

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
  const [selectedStatus, setSelectedStatus] = useState(currentWatchlistStatus || "PLAN_TO_WATCH");
  const [myRating, setMyRating] = useState(userRating || movie?.userRating || 0);
  const [notes, setNotes] = useState(movie?.notes || "");
  const [isSaved, setIsSaved] = useState(false);
  const [showTrailer, setShowTrailer] = useState(false);
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    if (!movie) return;
    let isMounted = true;
    setLoadingMeta(true);
    setShowTrailer(false);
    setImgError(false);

    // Fetch existing user rating & review if available
    const normalizedUserId = Number(userId) || 1;
    if (movie.movieId) {
      axios
        .get(`${API_BASE_URL}/ratings/user/${normalizedUserId}/movie/${movie.movieId}`)
        .then((res) => {
          if (isMounted && res.data) {
            if (res.data.score) setMyRating(res.data.score);
            if (res.data.reviewText) setNotes(res.data.reviewText);
          }
        })
        .catch(() => {});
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
  const posterImg = meta.posterUrl || getVerifiedPosterUrl(movie.title);
  const displayGenres = Array.isArray(movie.genres)
    ? movie.genres
    : typeof movie.genre === "string"
    ? movie.genre.split("|")
    : ["Cinema"];

  const handleStatusChange = (e) => {
    setSelectedStatus(e.target.value);
  };

  const handleSaveToWatchlist = async () => {
    const normalizedUserId = Number(userId) || 1;
    const movieId = Number(movie?.movieId) || 1;

    const watchlistPayload = {
      userId: normalizedUserId,
      movieId: movieId,
      status: selectedStatus,
      notes: notes,
      userRating: myRating,
    };

    const ratingPayload = {
      user: { userId: normalizedUserId },
      movie: { movieId: movieId, title: movie.title, genre: Array.isArray(movie.genres) ? movie.genres.join("|") : (movie.genre || "Drama") },
      score: myRating > 0 ? myRating : 5,
      reviewText: notes,
    };

    try {
      await Promise.all([
        axios.post(`${API_BASE_URL}/watchlist`, watchlistPayload).catch(() => {}),
        axios.post(`${API_BASE_URL}/ratings`, ratingPayload).catch(() => {}),
      ]);
    } catch (err) {
      console.warn("Save rating/watchlist error:", err);
    }

    if (onWatchlistAdded) {
      onWatchlistAdded({
        ...movie,
        status: selectedStatus,
        notes,
        userRating: myRating,
      });
    }

    if (onSaveRating && myRating > 0) {
      onSaveRating(movie.movieId, myRating);
    }

    setIsSaved(true);
    setTimeout(() => setIsSaved(false), 2500);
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
              <button
                className={`trailer-play-btn ${showTrailer ? "active" : ""}`}
                onClick={() => setShowTrailer(!showTrailer)}
              >
                {showTrailer ? "✕ Hide Trailer" : "▶ Watch Official Trailer"}
              </button>
            </div>

            <h2 className="modal-title">{movie.title}</h2>
            <div className="modal-meta-row">
              <span className="meta-year">{movie.releaseYear || "N/A"}</span>
              <span className="meta-dot">•</span>
              <span className="meta-rating">⭐ {movie.averageRating ? Number(movie.averageRating).toFixed(1) : "3.8"} / 5.0</span>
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
        {showTrailer && (
          <div className="trailer-player-container">
            <div className="trailer-header-bar">
              <span>🎬 HD Official Trailer: <strong>{movie.title}</strong></span>
              <div className="trailer-header-actions" style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                <a
                  href={`https://www.youtube.com/results?search_query=${encodeURIComponent(movie.title + " " + (movie.releaseYear || "") + " official trailer")}`}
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
                  ↗ Watch on YouTube
                </a>
                <button className="close-trailer-small-btn" onClick={() => setShowTrailer(false)}>
                  ✕ Close Trailer
                </button>
              </div>
            </div>
            <div className="trailer-responsive-iframe-box">
              <iframe
                src={meta.embedTrailerUrl}
                title={`${movie.title} Official Trailer`}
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
              {meta.overview ||
                `An engaging ${displayGenres.join(", ")} film released in ${
                  movie.releaseYear || "recent years"
                }. Enjoy this great story and rate it to unlock even better movie suggestions tailored to your taste.`}
            </p>

            <div className="modal-divider"></div>

            {/* Watchlist & Rating Section */}
            <div className="modal-action-box">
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
                  onChange={(score) => setMyRating(score)}
                  size="lg"
                  showLabel={true}
                />
              </div>

              <div className="action-row-vertical">
                <label className="action-label">Personal Notes & Review:</label>
                <textarea
                  className="cinematic-textarea"
                  placeholder="Write your thoughts, favorite quotes, or review for this movie..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows="2"
                />
              </div>

              <button className="primary-glow-btn add-watchlist-btn" onClick={handleSaveToWatchlist}>
                {isSaved ? "✓ Saved to Watchlist!" : "💾 Save Status & Notes"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
