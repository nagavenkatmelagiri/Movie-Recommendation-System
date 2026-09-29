import React, { useState } from "react";
import { useNavigate } from "react-router-dom";

export default function AuthView({
  token,
  authMode,
  setAuthMode,
  name,
  setName,
  email,
  setEmail,
  password,
  setPassword,
  authMessage,
  handleAuth,
}) {
  const isLogin = authMode === "login";
  const [showPassword, setShowPassword] = useState(false);
  const navigate = useNavigate();

  const handleGuestLogin = () => {
    const demoToken = "demo_jwt_token_user_1";
    localStorage.setItem("token", demoToken);
    localStorage.setItem("userId", "1");
    // Trigger page refresh / navigation so app picks up token
    window.location.href = "/dashboard";
  };

  return (
    <div className="auth-cinematic-page">
      <div className="auth-bg-overlay"></div>

      <div className="auth-split-container">
        {/* Left Hero Brand Section */}
        <div className="auth-brand-hero">
          <div className="brand-logo-hero">
            <span className="logo-pop-icon">🎬</span>
            <span className="brand-name">
              MOVIE <span className="brand-highlight">ZONE</span>
            </span>
          </div>

          <div className="hero-badge-row">
            <span className="hero-feature-pill">✨ Smart Mood Finder</span>
            <span className="hero-feature-pill">🎯 Tailored Picks</span>
            <span className="hero-feature-pill">🔖 Custom Watchlists</span>
          </div>

          <h1 className="auth-hero-title">
            Discover Your Next Favorite Film
          </h1>

          <p className="auth-hero-description">
            Experience smart personalized movie recommendations tailored to your taste, mood, and favorite genres.
          </p>

          <div className="hero-stats-row">
            <div className="hero-stat-item">
              <span className="stat-num">1M+</span>
              <span className="stat-desc">Ratings Analyzed</span>
            </div>
            <div className="hero-stat-item">
              <span className="stat-num">3,900+</span>
              <span className="stat-desc">Movies in Catalog</span>
            </div>
            <div className="hero-stat-item">
              <span className="stat-num">98%</span>
              <span className="stat-desc">Match Accuracy</span>
            </div>
          </div>
        </div>

        {/* Right Glassmorphic Auth Form Card */}
        <div className="auth-card-wrapper">
          <div className="auth-glass-card glass-card">
            {/* Tab Header */}
            <div className="auth-tabs-header">
              <button
                className={`auth-tab-btn ${isLogin ? "active" : ""}`}
                onClick={() => setAuthMode("login")}
              >
                Sign In
              </button>
              <button
                className={`auth-tab-btn ${!isLogin ? "active" : ""}`}
                onClick={() => setAuthMode("register")}
              >
                Register
              </button>
            </div>

            <div className="auth-card-body">
              <h2 className="auth-form-heading">
                {isLogin ? "Welcome Back" : "Create Account"}
              </h2>
              <p className="auth-form-subtext">
                {isLogin
                  ? "Enter your credentials to access your personalized dashboard"
                  : "Sign up to start building custom watchlists and personalized movie recommendations"}
              </p>

              <form
                className="cinematic-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAuth();
                }}
              >
                {!isLogin && (
                  <div className="input-group">
                    <label className="input-label">Full Name</label>
                    <div className="input-wrapper">
                      <span className="input-icon">👤</span>
                      <input
                        type="text"
                        placeholder="John Doe"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="cinematic-input-field"
                        required
                      />
                    </div>
                  </div>
                )}

                <div className="input-group">
                  <label className="input-label">Email Address</label>
                  <div className="input-wrapper">
                    <span className="input-icon">✉️</span>
                    <input
                      type="email"
                      placeholder="user@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="cinematic-input-field"
                      required
                    />
                  </div>
                </div>

                <div className="input-group">
                  <label className="input-label">Password</label>
                  <div className="input-wrapper">
                    <span className="input-icon">🔒</span>
                    <input
                      type={showPassword ? "text" : "password"}
                      placeholder="••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="cinematic-input-field"
                      required
                    />
                    <button
                      type="button"
                      className="password-toggle-btn"
                      onClick={() => setShowPassword(!showPassword)}
                    >
                      {showPassword ? "👁️" : "🙈"}
                    </button>
                  </div>
                </div>

                <button type="submit" className="primary-glow-btn submit-auth-btn">
                  {isLogin ? "🍿 Sign In to Cinema" : "✨ Create Account"}
                </button>
              </form>

              <div className="auth-divider">
                <span>OR 1-CLICK DEMO CREDENTIALS</span>
              </div>

              <div className="quick-creds-box">
                <button
                  type="button"
                  className="quick-cred-chip admin-chip"
                  onClick={() => {
                    setEmail("admin@moviezone.com");
                    setPassword("admin123");
                    setAuthMode("login");
                  }}
                  title="Click to autofill Admin credentials"
                >
                  <span className="cred-role">🛡️ Admin Account</span>
                  <span className="cred-details">admin@moviezone.com • admin123</span>
                </button>

                <button
                  type="button"
                  className="quick-cred-chip user-chip"
                  onClick={() => {
                    setEmail("guest@moviezone.com");
                    setPassword("guest123");
                    setAuthMode("login");
                  }}
                  title="Click to autofill Guest credentials"
                >
                  <span className="cred-role">👤 User Account</span>
                  <span className="cred-details">guest@moviezone.com • guest123</span>
                </button>
              </div>

              {/* Demo Guest Entry Button */}
              <button
                type="button"
                className="guest-login-btn"
                onClick={handleGuestLogin}
              >
                🚀 Instant Guest Pass (Bypass Login)
              </button>

              {authMessage && (
                <div className="auth-alert-message">{authMessage}</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}