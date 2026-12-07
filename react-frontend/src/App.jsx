import React, { useEffect, useRef, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import AdminView from "./pages/AdminView/AdminView.jsx";
import AuthView from "./pages/AuthView/AuthView.jsx";
import DashboardView from "./pages/DashboardView/DashboardView.jsx";
import FriendsActivity from "./components/FriendsActivity/FriendsActivity.jsx";
import Home from "./pages/Home/Home.jsx";
import MoviesView from "./pages/MoviesView/MoviesView.jsx";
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
import { getMovieAverageRating, getMovies } from "./services/movieService";
import { submitRating as submitMovieRating } from "./services/ratingService";
import {
  getPersonalizedRecommendations,
  searchRecommendations,
} from "./services/recommendationService";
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
  const [movies, setMovies] = useState([]);
  const [recommendedMovies, setRecommendedMovies] = useState([]);
  const [loadingML, setLoadingML] = useState(false);
  const [averageRatings, setAverageRatings] = useState({});
  const [userId, setUserId] = useState(initialUser?.userId || "");
  const [ratingInputs, setRatingInputs] = useState({});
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
  const recommendationRequestIdRef = useRef(0);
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
    getMovies()
      .then((list) => {
        setMovies(list);
        const avgMap = {};
        list.forEach((m) => {
          if (m?.movieId != null) {
            const num = Number(m.averageRating);
            avgMap[m.movieId] = Number.isFinite(num) ? num.toFixed(1) : "0.0";
          }
        });
        setAverageRatings(avgMap);
      })
      .catch((err) => {
        setMovies([]);
        showNotification(
          extractApiErrorMessage(err, "Backend server is unavailable."),
          "error"
        );
      });
  }, []);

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
      setRecommendedMovies([]);
      setPassword("");
      setAuthMessage("Logged out successfully.");
      navigate("/auth", { replace: true });
    }
  };

  const fetchRecommendations = async (currentUserId) => {
    const parsedUserId = Number(String(currentUserId || "").trim());
    if (!token || !Number.isInteger(parsedUserId) || parsedUserId <= 0) {
      setRecommendedMovies([]);
      setLoadingML(false);
      return;
    }

    const requestId = recommendationRequestIdRef.current + 1;
    recommendationRequestIdRef.current = requestId;

    try {
      setLoadingML(true);
      const list = await getPersonalizedRecommendations(parsedUserId);
      if (requestId === recommendationRequestIdRef.current) {
        setRecommendedMovies(list);
      }
    } catch {
      if (requestId === recommendationRequestIdRef.current) {
        setRecommendedMovies([]);
      }
    } finally {
      if (requestId === recommendationRequestIdRef.current) {
        setLoadingML(false);
      }
    }
  };

  useEffect(() => {
    fetchRecommendations(userId);
  }, [userId, token]);

  const handleRatingChange = (movieId, value) => {
    setRatingInputs((prev) => ({
      ...prev,
      [movieId]: value,
    }));
  };

  const submitRating = async (movie) => {
    const movieId = movie?.movieId;
    const ratingValue = ratingInputs[movieId];
    const parsedRating = Number(ratingValue);

    if (!Number.isInteger(parsedRating) || parsedRating < 1 || parsedRating > 5) {
      showNotification("Rating must be between 1 and 5!", "error");
      return;
    }

    try {
      await submitMovieRating({ movieId, score: parsedRating });
      showNotification("Rating submitted!", "success");
      setRatingInputs((prev) => ({
        ...prev,
        [movieId]: "",
      }));
      try {
        const updatedAvg = await getMovieAverageRating(movieId);
        setAverageRatings((prev) => ({
          ...prev,
          [movieId]: updatedAvg.toFixed(1),
        }));
      } catch {
        // Non-fatal average refresh
      }
    } catch (err) {
      showNotification(extractApiErrorMessage(err, "Error submitting rating"), "error");
    }
  };

  const searchMovies = async (query) => {
    const normalizedQuery = String(query || "").trim();
    if (!normalizedQuery) return [];
    try {
      return await searchRecommendations(normalizedQuery);
    } catch {
      return [];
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
                  recommendedMovies={recommendedMovies}
                  loadingML={loadingML}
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
                  searchMovies={searchMovies}
                  averageRatings={averageRatings}
                  ratingInputs={ratingInputs}
                  handleRatingChange={handleRatingChange}
                  submitRating={submitRating}
                  notification={notification}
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
      <AppContent />
    </BrowserRouter>
  );
}

export default App;
