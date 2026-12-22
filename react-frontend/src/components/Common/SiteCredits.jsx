import React from "react";

/** The MovieLens licence asks for acknowledgement and forbids implying endorsement. */
export default function SiteCredits() {
  return (
    <footer className="site-credits">
      Film list and recommendations use the{" "}
      <a href="https://grouplens.org/datasets/movielens/32m/" target="_blank" rel="noreferrer">
        MovieLens 32M dataset
      </a>{" "}
      by GroupLens Research, University of Minnesota, who do not endorse this site. Non-commercial personal project.
    </footer>
  );
}
