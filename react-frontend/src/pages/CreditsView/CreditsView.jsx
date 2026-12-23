import React from "react";
import { Link } from "react-router-dom";

// One of the logos TMDB allows: https://www.themoviedb.org/about/logos-attribution
const TMDB_LOGO =
  "https://www.themoviedb.org/assets/v4/logos/v2/blue_short-8e7b30f73a4020692ccca9c88bafe5dcb6f8a62a4c6bc55cd9ba82bb2cd95f6c.svg";

/**
 * TMDB asks for its logo and this exact sentence where visitors can find them, so everyone can open
 * this page, signed in or not, and every page links to it. The full MovieLens notice is in README.md.
 */
export default function CreditsView({ signedIn }) {
  return (
    <main className="page credits-page">
      {!signedIn && (
        <Link to="/auth" className="wordmark">
          MovieZone
        </Link>
      )}
      <h1 className="page-title">Credits</h1>

      <section>
        <h2>Posters, descriptions and trailers</h2>
        <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer">
          <img src={TMDB_LOGO} alt="TMDB" width="184" height="24" />
        </a>
        <p>This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
      </section>

      <p className="credits-small">
        Film data:{" "}
        <a href="https://grouplens.org/datasets/movielens/32m/" target="_blank" rel="noreferrer">
          MovieLens
        </a>
        , by GroupLens Research
      </p>
      <p className="credits-small">Non-commercial personal project</p>
    </main>
  );
}
