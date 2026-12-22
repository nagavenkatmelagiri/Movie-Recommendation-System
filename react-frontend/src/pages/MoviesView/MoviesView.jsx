import React, { useState } from "react";
import Icon from "../../components/Common/Icon";
import LoadError from "../../components/Common/LoadError";
import MovieCard from "../../components/Common/MovieCard";
import Pager from "../../components/Common/Pager";
import MovieDetailModal from "../../components/MovieDetailModal/MovieDetailModal";
import useMovieSearch from "../../hooks/useMovieSearch";

const ALL_GENRES = [
  "All",
  "Action",
  "Adventure",
  "Animation",
  "Children's",
  "Comedy",
  "Crime",
  "Drama",
  "Fantasy",
  "Horror",
  "Musical",
  "Mystery",
  "Romance",
  "Sci-Fi",
  "Thriller",
];

export default function MoviesView({ userId, onWatchlistAdded }) {
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedGenre, setSelectedGenre] = useState("All");
  const [minRating, setMinRating] = useState(0);
  const [minYear, setMinYear] = useState(1900);
  const [sortBy, setSortBy] = useState("RATING_DESC");
  const [selectedMovie, setSelectedMovie] = useState(null);

  const { movies, count, loading, error, page, pageCount, setPage, reload } = useMovieSearch({
    keyword: searchTerm.trim(),
    genre: selectedGenre === "All" ? "" : selectedGenre,
    minRating,
    minYear: minYear > 1900 ? minYear : 0,
    sort: sortBy,
  });

  const goToPage = (next) => {
    setPage(next);
    window.scrollTo({ top: 0 });
  };

  return (
    <main className="page">
      <h1 className="display page-title">The catalog</h1>

      <div className="filters">
        <label className="field catalog-search">
          <span className="visually-hidden">Search the catalog</span>
          <Icon name="search" />
          <input
            type="search"
            className="input"
            placeholder="Search by title or genre, for example Toy Story"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </label>
        <div className="chips genre-pills-scroll" role="group" aria-label="Genre">
          {ALL_GENRES.map((g) => (
            <button
              key={g}
              type="button"
              className="chip"
              aria-pressed={selectedGenre === g}
              onClick={() => setSelectedGenre(g)}
            >
              {g}
            </button>
          ))}
        </div>
        <div className="filter-options">
          <label className="field filter-option-item">
            Release Era
            <select className="input" value={minYear} onChange={(e) => setMinYear(Number(e.target.value))}>
              <option value={1900}>All years</option>
              {[1970, 1980, 1990, 2000, 2010, 2020].map((year) => (
                <option key={year} value={year}>
                  {year} and newer
                </option>
              ))}
            </select>
          </label>
          <label className="field filter-option-item">
            Minimum rating: {minRating > 0 ? `${minRating} stars` : "any"}
            <input
              type="range"
              min="0"
              max="4.5"
              step="0.5"
              value={minRating}
              onChange={(e) => setMinRating(Number(e.target.value))}
            />
          </label>
          <label className="field filter-option-item">
            Sort by
            <select className="input" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
              <option value="RATING_DESC">Highest rated</option>
              <option value="YEAR_DESC">Newest</option>
              <option value="YEAR_ASC">Oldest</option>
              <option value="TITLE_ASC">Title, A to Z</option>
            </select>
          </label>
        </div>
      </div>

      <h2 className="catalog-results-header" aria-live="polite">
        {error || (loading && movies.length === 0) ? "Movies" : `${count} ${count === 1 ? "movie" : "movies"}`}
        {selectedGenre !== "All" && ` in ${selectedGenre}`}
      </h2>

      {error ? (
        <LoadError message={error} onRetry={reload} />
      ) : loading && movies.length === 0 ? (
        <div className="movie-grid" role="status" aria-label="Loading movies">
          {Array.from({ length: 12 }, (_, i) => (
            <div key={i} className="movie-card-loading" />
          ))}
        </div>
      ) : movies.length > 0 ? (
        <div className="movie-grid">
          {movies.map((movie) => (
            <MovieCard key={movie.movieId} movie={movie} onOpen={setSelectedMovie} />
          ))}
        </div>
      ) : (
        <p className="notice">No movies matched your filter criteria. Try another search or fewer filters.</p>
      )}

      {!error && <Pager page={page} pageCount={pageCount} onChange={goToPage} disabled={loading} />}

      {selectedMovie && (
        <MovieDetailModal
          movie={selectedMovie}
          onClose={() => setSelectedMovie(null)}
          userId={userId}
          onWatchlistAdded={(saved) => {
            onWatchlistAdded?.(saved);
            reload(); // the average rating may have changed
          }}
        />
      )}
    </main>
  );
}
