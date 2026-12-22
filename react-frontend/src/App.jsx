import React, { useEffect, useRef, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import AdminView from "./pages/AdminView/AdminView.jsx";
import AuthView from "./pages/AuthView/AuthView.jsx";
import DashboardView from "./pages/DashboardView/DashboardView.jsx";
import FriendsActivity from "./components/FriendsActivity/FriendsActivity.jsx";
import Home from "./pages/Home/Home.jsx";
import MoviesView from "./pages/MoviesView/MoviesView.jsx";
import ServerWakeNotice from "./components/Common/ServerWakeNotice.jsx";
import SiteCredits from "./components/Common/SiteCredits.jsx";
import NavBar from "./components/NavBar/NavBar.jsx";
import WatchlistView from "./pages/WatchlistView/WatchlistView.jsx";
import { extractApiErrorMessage, registerAuthHandlers } from "./services/apiConfig";
import {
  clearAuthSession,
  getAccessToken,
  getStoredUser,
  setAuthSession,
} from "./services/authStorage";
import {
  fetchCurrentUser,
  loginUser,
  logoutUser,
  registerUser,
} from "./services/authService";
import "./index.css";

function ProtectedRoute({ token, children }) {
  if (!token) {
    return <Navigate to="/auth" replace />;
  }
  return children;
}

function AdminRoute({ token, role, children }) {
  if (!token) {
    return <Navigate to="/auth" replace />;
  }
  const currentRole = role || getStoredUser()?.role || "";
  if (currentRole !== "ADMIN") {
    return <Navigate to="/dashboard" replace />;
  }
  return children;
}

function AppContent() {
  const initialUser = getStoredUser();
  const [userId, setUserId] = useState(initialUser?.userId || "");
  const [authMode, setAuthMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState(initialUser?.email || "");
  const [role, setRole] = useState(initialUser?.role || "");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState(getAccessToken());
  const [authMessage, setAuthMessage] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [notification, setNotification] = useState(null);
  const [watchlistVersion, setWatchlistVersion] = useState(0);
  const hasVerifiedMe = useRef(false);
  const notificationTimerRef = useRef(null);
  const location = useLocation();
  const navigate = useNavigate();

  const isAuthPage = location.pathname === "/auth";
  const isDashboardPage = location.pathname === "/dashboard";
  const isMoviesPage = location.pathname === "/movies";
  const isWatchlistPage = location.pathname === "/watchlist";
  const isFriendsPage = location.pathname === "/friends";

  const showNotification = (message, type = "success") => {
    setNotification({
      id: Date.now(),
      message: String(message || ""),
      type,
    });

    if (notificationTimerRef.current) {
      clearTimeout(notificationTimerRef.current);
    }

    notificationTimerRef.current = setTimeout(() => {
      setNotification(null);
    }, 2800);
  };

  useEffect(() => {
    registerAuthHandlers({
      onTokenRefreshed: (freshToken) => {
        setToken(freshToken);
      },
      onAuthFailure: () => {
        hasVerifiedMe.current = false;
        setToken("");
        setUserId("");
        setEmail("");
        setRole("");
        setWatchlistVersion(0);
        setAuthMessage("Your session expired. Please sign in again.");
        navigate("/auth", { replace: true });
      },
    });
    return () => registerAuthHandlers({});
  }, [navigate]);

  useEffect(() => {
    if (!token || hasVerifiedMe.current) {
      return;
    }
    hasVerifiedMe.current = true;

    fetchCurrentUser()
      .then((me) => {
        if (!me || !me.userId) return;
        const resolvedId = String(me.userId);
        const resolvedRole = String(me.role || "USER");
        const resolvedEmail = String(me.email || "");
        const resolvedName = String(me.name || "");
        setUserId(resolvedId);
        setRole(resolvedRole);
        setEmail(resolvedEmail);
        setAuthSession({
          userId: resolvedId,
          name: resolvedName,
          email: resolvedEmail,
          role: resolvedRole,
        });
      })
      .catch(() => {
        // 401/refresh failures are handled by the centralized Axios interceptor
      });
  }, [token]);

  useEffect(() => {
    return () => {
      if (notificationTimerRef.current) {
        clearTimeout(notificationTimerRef.current);
      }
    };
  }, []);

  const handleAuth = async () => {
    setAuthMessage("");

    if (!email.trim() || !password || (authMode === "register" && !name.trim())) {
      setAuthMessage("Please fill all required fields.");
      return;
    }

    setAuthLoading(true);
    try {
      if (authMode === "register") {
        await registerUser({
          name: name.trim(),
          email: email.trim(),
          password,
        });

        setAuthMessage("Registration successful. Please sign in.");
        setAuthMode("login");
        setName("");
        setPassword("");
        return;
      }

      const data = await loginUser({ email: email.trim(), password });
      const resolvedId = data.userId ? String(data.userId) : "";
      const loggedRole = data.role || "USER";
      const loggedEmail = data.email || email.trim();

      hasVerifiedMe.current = true;
      setToken(data.token);
      setUserId(resolvedId);
      setEmail(loggedEmail);
      setRole(loggedRole);
      setPassword("");
      setAuthMessage("Logged in successfully.");
      navigate(loggedRole === "ADMIN" ? "/admin" : "/dashboard", { replace: true });
    } catch (error) {
      setAuthMessage(extractApiErrorMessage(error, "Authentication failed. Please try again."));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await logoutUser();
    } catch {
      clearAuthSession();
    } finally {
      hasVerifiedMe.current = false;
      setToken("");
      setUserId("");
      setEmail("");
      setRole("");
      setWatchlistVersion(0);
      setPassword("");
      setAuthMessage("Logged out successfully.");
      navigate("/auth", { replace: true });
    }
  };

  const handleWatchlistAdded = () => {
    setWatchlistVersion((prev) => prev + 1);
    showNotification("Watchlist updated!", "success");
  };

  const handleWatchlistRemoved = () => {
    setWatchlistVersion((prev) => prev + 1);
    showNotification("Removed from Watchlist", "success");
  };

  return (
    <div
      className={
        isAuthPage
          ? "auth-shell"
          : isDashboardPage
          ? "app-shell dashboard-shell"
          : isMoviesPage || isWatchlistPage || isFriendsPage
          ? "app-shell movies-shell"
          : "app-shell"
      }
    >
      <div className="app-wrapper">
        {!isAuthPage && <NavBar token={token} onLogout={handleLogout} email={email} role={role} />}

        <Routes>
          <Route
            path="/auth"
            element={
              token ? (
                <Navigate to={role === "ADMIN" ? "/admin" : "/dashboard"} replace />
              ) : (
                <AuthView
                  token={token}
                  authMode={authMode}
                  setAuthMode={setAuthMode}
                  name={name}
                  setName={setName}
                  email={email}
                  setEmail={setEmail}
                  password={password}
                  setPassword={setPassword}
                  authMessage={authMessage}
                  authLoading={authLoading}
                  handleAuth={handleAuth}
                />
              )
            }
          />
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute token={token}>
                <DashboardView
                  userId={userId}
                  onWatchlistAdded={handleWatchlistAdded}
                />
              </ProtectedRoute>
            }
          />
          <Route
            path="/movies"
            element={
              <ProtectedRoute token={token}>
                <MoviesView
                  userId={userId}
                  onWatchlistAdded={handleWatchlistAdded}
                />
              </ProtectedRoute>
            }
          />
          <Route
            path="/watchlist"
            element={
              <ProtectedRoute token={token}>
                <WatchlistView
                  userId={userId}
                  watchlistVersion={watchlistVersion}
                  notification={notification}
                  onWatchlistRemoved={handleWatchlistRemoved}
                  onWatchlistAdded={handleWatchlistAdded}
                />
              </ProtectedRoute>
            }
          />
          <Route
            path="/friends"
            element={
              <ProtectedRoute token={token}>
                <FriendsActivity userId={userId} />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin"
            element={
              <AdminRoute token={token} role={role}>
                <AdminView />
              </AdminRoute>
            }
          />
          <Route path="*" element={<Navigate to={token ? "/dashboard" : "/auth"} replace />} />
        </Routes>
      </div>
    </div>
  );
}

function App() {
  return (
    <BrowserRouter>
      <ServerWakeNotice />
      <AppContent />
      <SiteCredits />
    </BrowserRouter>
  );
}

export default App;
