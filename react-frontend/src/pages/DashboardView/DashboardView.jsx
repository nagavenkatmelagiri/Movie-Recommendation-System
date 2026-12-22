import React, { useEffect, useState } from "react";
import AiMoodRecommender from "../../components/AiMoodRecommender/AiMoodRecommender";
import LoadError from "../../components/Common/LoadError";
import MovieDetailModal from "../../components/MovieDetailModal/MovieDetailModal";
import { getFallbackPoster, fetchMovieMetadata, getVerifiedPosterUrl } from "../../services/tmdbService";
import { extractApiErrorMessage } from "../../services/apiConfig";
import { formatAverageRating, formatMatchBadge, formatQuickAddMessage } from "../../services/displayHelpers";
import { getTrendingMovies } from "../../services/movieService";
import { getRatingHistory } from "../../services/ratingService";
import { getPersonalizedRecommendations } from "../../services/recommendationService";
import { quickAddWatchlist } from "../../services/watchlistService";

/** Shown in place of the picks. A failed request must not look like an account with no ratings. */
export function NoPicksNotice({ error, loading, onRetry }) {
  if (loading) {
    return (
      <div className="empty-state-box">
        <p>Loading your picks...</p>
      </div>
    );
  }
  if (error) {
    return <LoadError message={error} onRetry={onRetry} />;
  }
  return (
    <div className="empty-state-box">
      <p>No personalized picks yet. Rate a few movies or pick a mood above to discover great films!</p>
    </div>
  );
}

export default function DashboardView({ userId, onWatchlistAdded }) {
  const [recommendations, setRecommendations] = useState([]);
  const [recsError, setRecsError] = useState("");
  const [recsLoading, setRecsLoading] = useState(false);
  const [trending, setTrending] = useState([]);
  const [trendingError, setTrendingError] = useState("");
  const [history, setHistory] = useState([]);
  const [historyError, setHistoryError] = useState("");
  const [selectedMovie, setSelectedMovie] = useState(null);
  const [heroMovie, setHeroMovie] = useState(null);
  const [heroMeta, setHeroMeta] = useState({ backdropUrl: null });
  const [loading, setLoading] = useState(true);
  const [quickAddPending, setQuickAddPending] = useState(false);
  const [quickAddFeedback, setQuickAddFeedback] = useState({ type: "", message: "" });

  const normalizedUserId = Number(userId) || 0;

  const loadRecommendations = async () => {
    setRecsLoading(true);
    setRecsError("");
    try {
      const recs = await getPersonalizedRecommendations(normalizedUserId);
      setRecommendations(recs);
      return recs;
    } catch (err) {
      setRecommendations([]);
      setRecsError(extractApiErrorMessage(err, "Your picks could not be loaded."));
      return [];
    } finally {
      setRecsLoading(false);
    }
  };

  const loadTrending = async () => {
    setTrendingError("");
    try {
      const list = await getTrendingMovies();
      setTrending(list);
      return list;
    } catch (err) {
      setTrendingError(extractApiErrorMessage(err, "Trending movies could not be loaded."));
      return [];
    }
  };

  const loadHistory = async () => {
    setHistoryError("");
    try {
      setHistory(await getRatingHistory(normalizedUserId));
    } catch (err) {
      setHistoryError(extractApiErrorMessage(err, "Your ratings could not be loaded."));
    }
  };

  useEffect(() => {
    if (!normalizedUserId) {
      setLoading(false);
      return;
    }
    setLoading(true);

    const p1 = loadRecommendations();
    Promise.all([p1, loadTrending(), loadHistory()]).then(([recs, trend]) => {
      const topPick = recs.length > 0 ? recs[0] : trend.length > 0 ? trend[0] : null;
      setHeroMovie(topPick);
      setLoading(false);

      if (topPick) {
        fetchMovieMetadata(topPick.title, topPick.releaseYear, topPick.movieId).then((metaData) => {
          setHeroMeta(metaData);
        });
      }
    });
  }, [normalizedUserId]);

  const handleHeroQuickAdd = async () => {
    if (!heroMovie?.movieId || quickAddPending) return;
    setQuickAddPending(true);
    setQuickAddFeedback({ type: "", message: "" });
    try {
      const entry = await quickAddWatchlist(normalizedUserId, heroMovie.movieId);
      setQuickAddFeedback({ type: "success", message: formatQuickAddMessage(heroMovie.title, entry) });
      if (onWatchlistAdded) onWatchlistAdded(heroMovie);
    } catch (err) {
      setQuickAddFeedback({
        type: "error",
        message: extractApiErrorMessage(err, "Failed to add movie to Watchlist."),
      });
    } finally {
      setQuickAddPending(false);
    }
  };

  const renderMovieCard = (movie, matchBadge = null) => {
    const fallback = getFallbackPoster(movie.title, movie.genres || movie.genre, movie.movieId);
    const posterUrl = movie.posterUrl || getVerifiedPosterUrl(movie.title, movie.releaseYear);

    return (
      <div key={movie.movieId} className="cinematic-poster-card" onClick={() => setSelectedMovie(movie)}>
        <div
          className="card-media-box"
          style={{
            backgroundImage: posterUrl
              ? `linear-gradient(to bottom, rgba(11,15,25,0.1), rgba(11,15,25,0.7)), url(${posterUrl})`
              : fallback.gradient,
          }}
        >
          {matchBadge && <div className="card-match-badge">{matchBadge}</div>}
          <div className="card-hover-overlay">
            <span className="play-icon">▶</span>
            <span className="view-details-text">View Details</span>
          </div>
          {!posterUrl && (
            <div className="fallback-card-content">
              <span className="card-genre-tag">{fallback.genreTag}</span>
              <h4 className="card-fallback-title">{fallback.title}</h4>
            </div>
          )}
        </div>

        <div className="card-info">
          <h4 className="card-title" title={movie.title}>
            {movie.title}
          </h4>
          <div className="card-meta">
            <span className="card-rating">⭐ {formatAverageRating(movie.averageRating)}</span>
            <span className="card-year">{movie.releaseYear || "Movie"}</span>
          </div>
        </div>
      </div>
    );
  };

  const heroRatingLabel = formatAverageRating(heroMovie?.averageRating);

  return (
    <div className="dashboard-view-container">
      {/* Hero Spotlight Section */}
      {heroMovie && (
        <section
          className="hero-spotlight"
          style={{
            backgroundImage: heroMeta.backdropUrl
              ? `linear-gradient(to right, rgba(11, 15, 25, 0.95) 20%, rgba(11, 15, 25, 0.4) 60%, rgba(11, 15, 25, 0.95)), url(${heroMeta.backdropUrl})`
              : "linear-gradient(135deg, #1e1b4b 0%, #311b92 50%, #4c1d95 100%)",
          }}
        >
          <div className="hero-content">
            <div className="hero-badge">
              <span className="badge-sparkle">🔥</span> Today's Top Pick
            </div>
            <h1 className="hero-title">{heroMovie.title}</h1>
            <div className="hero-meta-line">
              <span className="hero-year">{heroMovie.releaseYear || "N/A"}</span>
              <span className="hero-dot">•</span>
              <span className="hero-genre">
                {Array.isArray(heroMovie.genres) ? heroMovie.genres.join(" / ") : heroMovie.genre || "Featured"}
              </span>
              <span className="hero-dot">•</span>
              <span className="hero-rating">
                ⭐ {heroRatingLabel}
                {heroRatingLabel !== "Not rated" ? " / 5.0" : ""}
              </span>
            </div>
            {(heroMovie.overview || heroMeta.overview) && (
              <p className="hero-overview">{heroMovie.overview || heroMeta.overview}</p>
            )}
            <div className="hero-btn-group">
              <button className="primary-glow-btn" onClick={() => setSelectedMovie(heroMovie)}>
                🍿 View Movie Details
              </button>
              <button
                className="secondary-glass-btn"
                onClick={handleHeroQuickAdd}
                disabled={quickAddPending}
              >
                {quickAddPending ? "Adding..." : "+ Quick Add to Watchlist"}
              </button>
            </div>
            {quickAddFeedback.message && (
              <div className="auth-alert-message" role="status">
                {quickAddFeedback.message}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Mood Matcher Module */}
      <section className="dashboard-section">
        <AiMoodRecommender onSelectMovie={(m) => setSelectedMovie(m)} />
      </section>

      {/* Recommended For You Grid */}
      <section className="dashboard-section">
        <div className="section-header">
          <h2>🎯 Top Picks For You</h2>
        </div>

        {recommendations.length > 0 ? (
          <div className="movie-grid-container">
            {recommendations.map((movie) => renderMovieCard(movie, formatMatchBadge(movie)))}
          </div>
        ) : (
          <NoPicksNotice error={recsError} loading={recsLoading} onRetry={loadRecommendations} />
        )}
      </section>

      {/* Trending Movies */}
      <section className="dashboard-section">
        <div className="section-header">
          <h2>🔥 Trending Now in Movie Zone</h2>
        </div>
        {trendingError ? (
          <LoadError message={trendingError} onRetry={loadTrending} />
        ) : trending.length > 0 ? (
          <div className="movie-grid-container">{trending.map((movie) => renderMovieCard(movie))}</div>
        ) : (
          <div className="empty-state-box">
            <p>{loading ? "Loading trending movies..." : "No trending movies available."}</p>
          </div>
        )}
      </section>

      {/* Recent Rated Movies */}
      <section className="dashboard-section">
        <div className="section-header">
          <h2>⭐ Your Recently Rated Movies</h2>
        </div>
        {historyError ? (
          <LoadError message={historyError} onRetry={loadHistory} />
        ) : history.length > 0 ? (
          <div className="movie-grid-container">
            {history.slice(0, 8).map((movie) => renderMovieCard(movie, "Rated"))}
          </div>
        ) : (
          <div className="empty-state-box">
            <p>
              {loading ? "Loading your ratings..." : "You haven't rated any movies yet. Open any movie to submit a rating!"}
            </p>
          </div>
        )}
      </section>

      {/* Movie Detail Modal */}
      {selectedMovie && (
        <MovieDetailModal
          movie={selectedMovie}
          onClose={() => setSelectedMovie(null)}
          userId={userId}
          onWatchlistAdded={onWatchlistAdded}
        />
      )}
    </div>
  );
}
