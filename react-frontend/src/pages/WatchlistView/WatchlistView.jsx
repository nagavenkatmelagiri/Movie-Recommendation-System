import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import LoadError from "../../components/Common/LoadError";
import WatchlistAccess from "../../components/WatchlistAccess/WatchlistAccess";
import MovieCard from "../../components/Common/MovieCard";
import Toast from "../../components/Common/Toast";
import MovieDetailModal from "../../components/MovieDetailModal/MovieDetailModal";
import { extractApiErrorMessage } from "../../services/apiConfig";
import { STATUS_LABELS } from "../../services/displayHelpers";
import { getWatchlist, removeFromWatchlist } from "../../services/watchlistService";

const TABS = [["ALL", "All"], ...Object.entries(STATUS_LABELS)];

export default function WatchlistView({
  userId,
  watchlistVersion = 0,
  notification,
  onWatchlistRemoved,
  onWatchlistAdded,
}) {
  const [movies, setMovies] = useState([]);
  const [activeTab, setActiveTab] = useState("ALL");
  const [selectedMovie, setSelectedMovie] = useState(null);
  const [loading, setLoading] = useState(true);

  const [errorMsg, setErrorMsg] = useState("");
  const [loadError, setLoadError] = useState("");
  const normalizedUserId = Number(userId) || 0;

  const fetchWatchlist = () => {
    if (!normalizedUserId) {
      setMovies([]);
      setLoading(false);
      return;
    }
    if (movies.length === 0) setLoading(true);
    setErrorMsg("");
    setLoadError("");
    getWatchlist(normalizedUserId)
      .then((rawList) => {
        setMovies(rawList);
        setLoading(false);
      })
      .catch((err) => {
        setLoadError(extractApiErrorMessage(err, "Unable to load watchlist."));
        setMovies([]);
        setLoading(false);
      });
  };

  useEffect(() => {
    fetchWatchlist();
  }, [normalizedUserId, watchlistVersion]);

  const handleRemove = async (movie) => {
    const movieId = Number(movie?.movieId);
    if (!movieId || !normalizedUserId) return;

    try {
      await removeFromWatchlist(normalizedUserId, movieId);
      setMovies((prev) => prev.filter((m) => m.movieId !== movieId));
      if (onWatchlistRemoved) onWatchlistRemoved(movie);
    } catch (err) {
      setErrorMsg(extractApiErrorMessage(err, "Failed to remove movie from watchlist."));
    }
  };

  const filteredList = movies.filter((m) => {
    if (activeTab === "ALL") return true;
    const status = m.status || "PLAN_TO_WATCH";
    return status === activeTab;
  });

  // Calculate statistics. Without a loaded list the numbers are unknown, not zero.
  const counts = {
    ALL: movies.length,
    PLAN_TO_WATCH: movies.filter((m) => (m.status || "PLAN_TO_WATCH") === "PLAN_TO_WATCH").length,
    WATCHING: movies.filter((m) => m.status === "WATCHING").length,
    COMPLETED: movies.filter((m) => m.status === "COMPLETED").length,
    FAVORITE: movies.filter((m) => m.status === "FAVORITE").length,
  };

  if (loadError) {
    Object.keys(counts).forEach((key) => {
      counts[key] = "–";
    });
  }

  return (
    <main className="page">
      <Toast message={notification?.message} />
      <h1 className="display page-title">My watchlist</h1>
      <WatchlistAccess />

      <div className="tabs watchlist-tabs" role="group" aria-label="Status">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" className="tab" aria-pressed={activeTab === id} onClick={() => setActiveTab(id)}>
            {label} <span className="tab-count">{counts[id]}</span>
          </button>
        ))}
      </div>

      {errorMsg && (
        <p className="notice notice-error" role="alert">
          {errorMsg}
        </p>
      )}
      {loading ? (
        <p className="notice">Loading your watchlist...</p>
      ) : loadError ? (
        <LoadError message={loadError} onRetry={fetchWatchlist} />
      ) : filteredList.length > 0 ? (
        <div className="movie-grid">
          {filteredList.map((movie) => (
            <MovieCard key={movie.movieId} movie={movie} className="watchlist-card" onOpen={setSelectedMovie}>
              <p className="card-status">{STATUS_LABELS[movie.status] || STATUS_LABELS.PLAN_TO_WATCH}</p>
              {movie.notes && <p className="card-note">{movie.notes}</p>}
              <div className="card-actions">
                <button type="button" className="btn btn-sm" onClick={() => setSelectedMovie(movie)}>
                  Edit
                </button>
                <button type="button" className="btn btn-sm btn-quiet" onClick={() => handleRemove(movie)}>
                  Remove
                </button>
              </div>
            </MovieCard>
          ))}
        </div>
      ) : (
        <p className="notice">
          No movies in this list yet. <Link to="/movies">Explore the catalog</Link> to add some.
        </p>
      )}

      {selectedMovie && (
        <MovieDetailModal
          movie={selectedMovie}
          onClose={() => setSelectedMovie(null)}
          userId={userId}
          currentWatchlistStatus={selectedMovie.status}
          onWatchlistAdded={(updated) => {
            setMovies((prev) =>
              prev.map((m) => (m.movieId === updated.movieId ? { ...m, ...updated } : m))
            );
            setSelectedMovie(null);
            onWatchlistAdded?.(updated);
          }}
        />
      )}
    </main>
  );
}
