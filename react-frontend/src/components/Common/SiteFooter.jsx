import React from "react";
import { Link } from "react-router-dom";

/** On every page: the credits must stay easy to find for everyone. */
export default function SiteFooter() {
  return (
    <footer className="site-footer">
      <Link to="/credits">Credits</Link>
    </footer>
  );
}
