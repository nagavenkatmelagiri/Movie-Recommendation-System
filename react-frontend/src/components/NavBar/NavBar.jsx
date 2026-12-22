import React, { useEffect, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { getStoredUser } from "../../services/authStorage";

export default function NavBar({ token, onLogout, email, role }) {
  const navigate = useNavigate();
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

  const storedUser = getStoredUser();
  const currentRole = role || storedUser?.role || "";
  const currentEmail = email || storedUser?.email || "";
  const isAdmin = currentRole === "ADMIN";

  return (
    <header className="cinematic-navbar" onKeyDown={closeOnEscape}>
      <div className="navbar-container">
        {/* Brand Logo */}
        <div className="navbar-brand" onClick={() => navigate("/dashboard")}>
          <span className="brand-logo-icon">🎬</span>
          <span className="brand-title">
            MOVIE <span className="brand-highlight">ZONE</span>
          </span>
        </div>

        <button
          type="button"
          ref={menuButtonRef}
          className="navbar-menu-btn"
          aria-label="Menu"
          aria-expanded={menuOpen}
          aria-controls="main-navigation"
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? "✕" : "☰"}
        </button>

        {/* Links */}
        <nav
          id="main-navigation"
          aria-label="Main"
          className={`navbar-links ${menuOpen ? "open" : ""}`}
          onClick={(e) => e.target.closest("a") && setMenuOpen(false)}
        >
          <NavLink to="/dashboard" className={({ isActive }) => (isActive ? "nav-item active" : "nav-item")}>
            <span className="nav-icon">📊</span> Dashboard
          </NavLink>
          <NavLink to="/movies" className={({ isActive }) => (isActive ? "nav-item active" : "nav-item")}>
            <span className="nav-icon">🍿</span> Explore Catalog
          </NavLink>
          <NavLink to="/watchlist" className={({ isActive }) => (isActive ? "nav-item active" : "nav-item")}>
            <span className="nav-icon">🔖</span> My Watchlist
          </NavLink>
          <NavLink to="/friends" className={({ isActive }) => (isActive ? "nav-item active" : "nav-item")}>
            <span className="nav-icon">👥</span> Friends
          </NavLink>
          {isAdmin && (
            <NavLink to="/admin" className={({ isActive }) => (isActive ? "nav-item active" : "nav-item")}>
              <span className="nav-icon">🛡️</span> Admin Portal
            </NavLink>
          )}
        </nav>

        {/* User Actions */}
        <div className={`navbar-actions ${menuOpen ? "open" : ""}`}>
          {email && (
            <div className="user-badge-pill">
              <span className="avatar-dot"></span>
              <span className="user-email-text">{email.split("@")[0]}</span>
            </div>
          )}
          <button onClick={onLogout} className="logout-glass-btn">
            Sign Out
          </button>
        </div>
      </div>
    </header>
  );
}