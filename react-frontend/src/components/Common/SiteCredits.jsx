import React from "react";

// One of the logos TMDB allows: https://www.themoviedb.org/about/logos-attribution
const TMDB_LOGO =
  "https://www.themoviedb.org/assets/v4/logos/v2/blue_short-8e7b30f73a4020692ccca9c88bafe5dcb6f8a62a4c6bc55cd9ba82bb2cd95f6c.svg";

/** MovieLens and TMDB both ask to be named, and not to be shown as endorsing the site. */
export default function SiteCredits() {
  return (
    <footer className="site-credits">
      Film list and recommendations use the{" "}
      <a href="https://grouplens.org/datasets/movielens/32m/" target="_blank" rel="noreferrer">
        MovieLens 32M dataset
      </a>{" "}
      by GroupLens Research, University of Minnesota, who do not endorse this site. Non-commercial personal project.
      <span className="site-credits-tmdb">
        <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer">
          <img src={TMDB_LOGO} alt="TMDB" width="92" height="12" loading="lazy" />
        </a>
        Posters, descriptions and trailers: This product uses the TMDB API but is not endorsed or certified by TMDB.
      </span>
    </footer>
  );
}
