import React, { useEffect, useState } from "react";
import { displayTitle, splitGenres } from "../../services/displayHelpers";
import { getVerifiedPosterUrl } from "../../services/tmdbService";

// Colours for each genre; films of one genre share them out by ID. See styles/films.css.
const TONES = {
  Action: ["rust", "slate", "marigold"],
  Adventure: ["moss", "rust", "sky"],
  Animation: ["sky", "marigold", "cobalt"],
  "Children's": ["marigold", "sky"],
  Comedy: ["marigold", "bone", "sky", "rust"],
  Crime: ["slate", "oxblood", "bone"],
  Documentary: ["sand", "petrol"],
  Drama: ["bone", "petrol", "plum", "sand"],
  Fantasy: ["cobalt", "moss"],
  "Film-Noir": ["slate", "bone"],
  Horror: ["oxblood", "slate"],
  Musical: ["plum", "marigold", "cobalt"],
  Mystery: ["petrol", "slate"],
  Romance: ["plum", "bone", "rust"],
  "Sci-Fi": ["petrol", "cobalt", "slate"],
  Thriller: ["oxblood", "petrol", "slate"],
  War: ["moss", "sand"],
  Western: ["sand", "rust"],
};
const OTHER_TONES = ["petrol", "sand", "plum", "slate"];
export const SHAPE_COUNT = 6;

/** The largest type that fits the longest word on one line and the whole title on the card. */
function titleSize(title) {
  const longestWord = Math.max(...title.split(/[\s-]+/).map((word) => word.length));
  return Math.max(8, Math.min(24, 142 / longestWord, Math.sqrt(9500 / title.length)));
}

/** Address of the poster, or null if there is none or it cannot be loaded. */
export function usePoster(movie, metaPosterUrl = null) {
  const url = movie.posterUrl || metaPosterUrl || getVerifiedPosterUrl(movie.title, movie.releaseYear);
  const [failedUrl, setFailedUrl] = useState(null);
  useEffect(() => setFailedUrl(null), [url]);
  return { url: url && url !== failedUrl ? url : null, onError: () => setFailedUrl(url) };
}

/** The film's poster or, for the many films without one, a printed title card. `plain` leaves out the words. */
export default function FilmArt({ movie, poster, plain = false, children }) {
  if (poster.url) {
    return (
      <div className="film-art">
        <img src={poster.url} alt="" loading="lazy" onError={poster.onError} />
      </div>
    );
  }
  const title = displayTitle(movie.title);
  const genre = splitGenres(movie)[0];
  // Spreads neighbouring IDs out, so that a grid does not repeat itself
  const mixed = Math.imul(Number(movie.movieId) || title.length, 2654435761) >>> 0;
  const tones = TONES[genre] || OTHER_TONES;
  return (
    <div
      className="film-art film-art-title"
      data-tone={tones[(mixed >>> 4) % tones.length]}
      data-shape={(mixed >>> 12) % SHAPE_COUNT}
      style={{ "--title-size": `${titleSize(title).toFixed(1)}cqi` }}
    >
      {!plain && genre && <span className="film-art-genre">{genre}</span>}
      {children}
    </div>
  );
}
