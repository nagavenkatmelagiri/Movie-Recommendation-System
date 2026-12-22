import React, { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { getStoredUser } from "../../services/authStorage";
import Avatar from "../Common/Avatar";
import Icon from "../Common/Icon";

const LINKS = [
  ["/dashboard", "Dashboard"],
  ["/movies", "Explore Catalog"],
  ["/watchlist", "My Watchlist"],
  ["/friends", "Friends"],
  ["/profile", "Profile"],
];

export default function NavBar({ token, onLogout, role, me }) {
  const { pathname } = useLocation();
  // Only narrow screens show the menu button; wide screens always show the links
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef(null);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  const closeOnEscape = (e) => {
    if (e.key === "Escape" && menuOpen) {
      setMenuOpen(false);
      menuButtonRef.current?.focus();
    }
  };

  if (!token) return null;

  const isAdmin = (role || getStoredUser()?.role) === "ADMIN";
  const links = isAdmin ? [...LINKS, ["/admin", "Admin Portal"]] : LINKS;

  return (
    <header className="navbar" onKeyDown={closeOnEscape}>
      <div className="navbar-inner">
        <Link to="/dashboard" className="wordmark">
          MovieZone
        </Link>

        <button
          type="button"
          ref={menuButtonRef}
          className="btn btn-icon navbar-menu-btn"
          aria-label="Menu"
          aria-expanded={menuOpen}
          aria-controls="main-navigation"
          onClick={() => setMenuOpen((open) => !open)}
        >
          <Icon name={menuOpen ? "close" : "menu"} />
        </button>

        <nav
          id="main-navigation"
          aria-label="Main"
          className={`navbar-links ${menuOpen ? "open" : ""}`}
          onClick={(e) => e.target.closest("a") && setMenuOpen(false)}
        >
          {links.map(([to, label]) => (
            <NavLink key={to} to={to}>
              {to === "/profile" && <Avatar name={me?.name} picture={me?.picture} small />}
              {label}
            </NavLink>
          ))}
        </nav>

        <div className={`navbar-actions ${menuOpen ? "open" : ""}`}>
          <button type="button" onClick={onLogout} className="btn btn-sm">
            Sign Out
          </button>
        </div>
      </div>
    </header>
  );
}
