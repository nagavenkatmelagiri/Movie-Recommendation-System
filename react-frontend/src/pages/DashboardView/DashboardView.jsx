import React, { useEffect, useRef, useState } from "react";
import AiMoodRecommender from "../../components/AiMoodRecommender/AiMoodRecommender";
import FilmArt, { usePoster } from "../../components/Common/FilmArt";
import Icon from "../../components/Common/Icon";
import LoadError from "../../components/Common/LoadError";
import MovieCard from "../../components/Common/MovieCard";
import WarmUpNotice from "../../components/Common/WarmUpNotice";
import MovieDetailModal from "../../components/MovieDetailModal/MovieDetailModal";
import { extractApiErrorMessage } from "../../services/apiConfig";
import { displayTitle, formatAverageRating, formatQuickAddMessage, splitGenres } from "../../services/displayHelpers";
import { getTrendingMovies } from "../../services/movieService";
import { getRatingHistory } from "../../services/ratingService";
import { getPersonalizedRecommendations } from "../../services/recommendationService";
import { retryWhileWarmingUp } from "../../services/warmUp";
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
  const [recsWaking, setRecsWaking] = useState(false);
  const recsRequest = useRef(null);
  const [trending, setTrending] = useState([]);
  const [trendingError, setTrendingError] = useState("");
  const [history, setHistory] = useState([]);
  const [historyError, setHistoryError] = useState("");
  const [selectedMovie, setSelectedMovie] = useState(null);
  const [heroMovie, setHeroMovie] = useState(null);
  const [loading, setLoading] = useState(true);
  const [quickAddPending, setQuickAddPending] = useState(false);
  const [quickAddFeedback, setQuickAddFeedback] = useState({ type: "", message: "" });

  const heroPoster = usePoster(heroMovie || {});

  const normalizedUserId = Number(userId) || 0;

  // `onFirstAnswer` gets the picks, or an empty list when they fail or take longer
  const loadRecommendations = async (onFirstAnswer) => {
    recsRequest.current?.abort();
    const { signal } = (recsRequest.current = new AbortController());
    setRecsLoading(true);
    setRecsError("");
    let recs = [];
    let message = "";
    try {
      recs = await retryWhileWarmingUp(() => getPersonalizedRecommendations(normalizedUserId, { signal }), {
        signal,
        onWaiting: () => {
          setRecsWaking(true);
          onFirstAnswer?.([]);
        },
      });
    } catch (err) {
      message = extractApiErrorMessage(err, "Your picks could not be loaded.");
    }
    if (signal.aborted) return;
    setRecommendations(recs);
    setRecsError(message);
    setRecsLoading(false);
    setRecsWaking(false);
    onFirstAnswer?.(recs);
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

    const firstPicks = new Promise((resolve) => loadRecommendations(resolve));
    Promise.all([firstPicks, loadTrending(), loadHistory()]).then(([recs, trend]) => {
      const topPick = recs.length > 0 ? recs[0] : trend.length > 0 ? trend[0] : null;
      setHeroMovie(topPick);
      setLoading(false);
    });
    return () => {
      recsRequest.current?.abort();
      setRecsWaking(false);
    };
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
            {heroMovie.overview && <p className="hero-overview">{heroMovie.overview}</p>}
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
        <WarmUpNotice visible={recsWaking} />
        {recommendations.length > 0 ? (
          <div className="movie-grid">
            {recommendations.map((movie) => (
              <MovieCard key={movie.movieId} movie={movie} onOpen={openMovie} />
            ))}
          </div>
        ) : (
          !recsWaking && <NoPicksNotice error={recsError} loading={recsLoading} onRetry={() => loadRecommendations()} />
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
