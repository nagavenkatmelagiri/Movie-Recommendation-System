import React from "react";
import { displayTitle, formatAverageRating } from "../../services/displayHelpers";
import FilmArt, { usePoster } from "./FilmArt";

/**
 * One film in a grid. The whole card opens it; `children` go below and can hold buttons of their own.
 * With `myScore`, the card shows the person's own stars in place of the average.
 */
export default function MovieCard({ movie, onOpen, className = "cinematic-poster-card", badge, myScore, children }) {
  const poster = usePoster(movie);
  const rating = formatAverageRating(movie.averageRating);
  const title = (
    <h3 className="card-title">
      <button type="button" onClick={() => onOpen(movie)}>
        {displayTitle(movie.title)}
      </button>
    </h3>
  );
  return (
    <article className={`movie-card ${className}`}>
      <FilmArt movie={movie} poster={poster}>
        {title}
      </FilmArt>
      {badge}
      <div className="card-caption">
        {poster.url && title}
        <p className="card-meta">
          <span>{movie.releaseYear || "Year unknown"}</span>
          {myScore ? (
            <span className="my-stars" role="img" aria-label={`Your rating: ${myScore} of 5 stars`}>
              <span className="rating">{"★".repeat(myScore)}</span>
              {"★".repeat(5 - myScore)}
            </span>
          ) : (
            <span className={rating === "Not rated" ? "muted" : "rating"}>
              {rating === "Not rated" ? rating : `★ ${rating}`}
            </span>
          )}
        </p>
        {children}
      </div>
    </article>
  );
}
