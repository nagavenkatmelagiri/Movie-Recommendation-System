import React, { useState } from "react";
import Icon from "../../components/Common/Icon";

// Tone and shape of the blank cards in the picture. They stand for no film in particular.
const WALL = [
  ["marigold", 0], ["petrol", 3], ["bone", 5], ["oxblood", 2],
  ["cobalt", 4], ["sand", 1], ["slate", 0], ["rust", 3],
  ["plum", 5], ["sky", 2], ["moss", 4], ["marigold", 1],
];

export default function AuthView({
  authMode,
  setAuthMode,
  name,
  setName,
  email,
  setEmail,
  password,
  setPassword,
  authMessage,
  authLoading = false,
  handleAuth,
}) {
  const isLogin = authMode === "login";
  const [showPassword, setShowPassword] = useState(false);
  const submitLabel = isLogin
    ? authLoading ? "Signing In..." : "Sign In to Cinema"
    : authLoading ? "Creating Account..." : "Create Account";

  return (
    <main className="auth-page">
      <div className="auth-wall" aria-hidden="true">
        {WALL.map(([tone, shape], index) => (
          <div key={index} className="film-art film-art-title" data-tone={tone} data-shape={shape} />
        ))}
      </div>

      <div className="auth-panel">
        <p className="wordmark">MovieZone</p>
        <h1 className="display">Find something worth watching.</h1>
        <p className="lead">Rate films, keep a watchlist, and get picks based on your own taste or mood.</p>

        <div className="tabs" role="group" aria-label="Sign in or register">
          <button type="button" className="tab" aria-pressed={isLogin} onClick={() => setAuthMode("login")}>
            Sign In
          </button>
          <button type="button" className="tab" aria-pressed={!isLogin} onClick={() => setAuthMode("register")}>
            Register
          </button>
        </div>

        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            handleAuth();
          }}
        >
          {!isLogin && (
            <label className="field">
              Full name
              <input
                type="text"
                className="input"
                autoComplete="name"
                placeholder="John Doe"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </label>
          )}
          <label className="field">
            Email address
            <input
              type="email"
              className="input"
              autoComplete="email"
              placeholder="user@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </label>
          <div className="field">
            <label htmlFor="auth-password">Password</label>
            <div className="input-with-button">
              <input
                id="auth-password"
                type={showPassword ? "text" : "password"}
                className="input"
                autoComplete={isLogin ? "current-password" : "new-password"}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-describedby={isLogin ? undefined : "auth-password-rules"}
                required
              />
              <button
                type="button"
                className="btn btn-icon"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword(!showPassword)}
              >
                <Icon name={showPassword ? "eyeOff" : "eye"} />
              </button>
            </div>
            {!isLogin && (
              <small id="auth-password-rules">
                At least 8 characters. Not only numbers, not a common password, and not like your name or email.
              </small>
            )}
          </div>
          <button type="submit" className="btn btn-primary" disabled={authLoading}>
            {submitLabel}
          </button>
        </form>

        <div role="status">{authMessage && <p className="notice auth-alert-message">{authMessage}</p>}</div>
      </div>
    </main>
  );
}
