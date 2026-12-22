import React, { useEffect, useState } from "react";
import AiMoodRecommender from "../../components/AiMoodRecommender/AiMoodRecommender";
import FilmArt, { usePoster } from "../../components/Common/FilmArt";
import Icon from "../../components/Common/Icon";
import LoadError from "../../components/Common/LoadError";
import MovieCard from "../../components/Common/MovieCard";
import MovieDetailModal from "../../components/MovieDetailModal/MovieDetailModal";
import { fetchMovieMetadata } from "../../services/tmdbService";
import { extractApiErrorMessage } from "../../services/apiConfig";
import { displayTitle, formatAverageRating, formatQuickAddMessage, splitGenres } from "../../services/displayHelpers";
import { getTrendingMovies } from "../../services/movieService";
import { getRatingHistory } from "../../services/ratingService";
import { getPersonalizedRecommendations } from "../../services/recommendationService";
import { quickAddWatchlist } from "../../services/watchlistService";

/** Shown in place of the picks. A failed request must not look like an account with no ratings. */
export function NoPicksNotice({ error, loading, onRetry }) {
  if (loading) return <p className="notice">Loading your picks...</p>;
  if (error) return <LoadError message={error} onRetry={onRetry} />;
  return <p className="notice">No personalized picks yet. Rate a few movies, or search by mood above.</p>;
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

  const heroPoster = usePoster(heroMovie || {}, heroMeta.posterUrl);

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
      setQuickAddFeedback({ type: "success", message: formatQuickAddMessage(displayTitle(heroMovie.title), entry) });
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

  const openMovie = (movie) => setSelectedMovie(movie);
  const heroRatingLabel = formatAverageRating(heroMovie?.averageRating);

  return (
    <main className="page">
      {heroMovie && (
        <section className="hero" aria-label="Top pick">
          {heroMeta.backdropUrl && <img className="hero-backdrop" src={heroMeta.backdropUrl} alt="" />}
          <div className="hero-art">
            <FilmArt movie={heroMovie} poster={heroPoster} plain />
          </div>
          <div className="hero-content">
            <p className="kicker">{recommendations.some((movie) => movie.movieId === heroMovie.movieId) ? "Your top pick" : "Trending now"}</p>
            <h1 className="hero-title display">{displayTitle(heroMovie.title)}</h1>
            <p className="film-facts">
              <span>{heroMovie.releaseYear || "Year unknown"}</span>
              {splitGenres(heroMovie).length > 0 && <span>{splitGenres(heroMovie).join(", ")}</span>}
              <span>{heroRatingLabel === "Not rated" ? heroRatingLabel : `★ ${heroRatingLabel} / 5`}</span>
            </p>
            {(heroMovie.overview || heroMeta.overview) && (
              <p className="hero-overview">{heroMovie.overview || heroMeta.overview}</p>
            )}
            <div className="button-row">
              <button type="button" className="btn btn-primary" onClick={() => openMovie(heroMovie)}>
                View details
              </button>
              <button type="button" className="btn" onClick={handleHeroQuickAdd} disabled={quickAddPending}>
                <Icon name="plus" /> {quickAddPending ? "Adding..." : "Quick Add to Watchlist"}
              </button>
            </div>
            <div role="status">
              {quickAddFeedback.message && (
                <p className={`notice ${quickAddFeedback.type === "error" ? "notice-error" : ""}`}>
                  {quickAddFeedback.message}
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      <section className="dashboard-section">
        <AiMoodRecommender onSelectMovie={openMovie} />
      </section>

      <section className="dashboard-section">
        <h2>Top Picks For You</h2>
        {recommendations.length > 0 ? (
          <div className="movie-grid">
            {recommendations.map((movie) => (
              <MovieCard key={movie.movieId} movie={movie} onOpen={openMovie} />
            ))}
          </div>
        ) : (
          <NoPicksNotice error={recsError} loading={recsLoading} onRetry={loadRecommendations} />
        )}
      </section>

      <section className="dashboard-section">
        <h2>Trending Now</h2>
        {trendingError ? (
          <LoadError message={trendingError} onRetry={loadTrending} />
        ) : trending.length > 0 ? (
          <div className="movie-grid">
            {trending.map((movie) => (
              <MovieCard key={movie.movieId} movie={movie} onOpen={openMovie} />
            ))}
          </div>
        ) : (
          <p className="notice">{loading ? "Loading trending movies..." : "No trending movies available."}</p>
        )}
      </section>

      <section className="dashboard-section">
        <h2>Your Recently Rated Movies</h2>
        {historyError ? (
          <LoadError message={historyError} onRetry={loadHistory} />
        ) : history.length > 0 ? (
          <div className="movie-grid">
            {history.slice(0, 8).map((movie) => (
              <MovieCard key={movie.movieId} movie={movie} onOpen={openMovie} />
            ))}
          </div>
        ) : (
          <p className="notice">
            {loading ? "Loading your ratings..." : "You haven't rated any movies yet. Open a movie to rate it."}
          </p>
        )}
      </section>

      {selectedMovie && (
        <MovieDetailModal
          movie={selectedMovie}
          onClose={() => setSelectedMovie(null)}
          userId={userId}
          onWatchlistAdded={onWatchlistAdded}
        />
      )}
    </main>
  );
}
