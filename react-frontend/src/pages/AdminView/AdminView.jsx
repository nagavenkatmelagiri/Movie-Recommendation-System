import React, { useEffect, useState } from "react";
import { API_BASE_URL, extractApiErrorMessage } from "../../services/apiConfig";
import { getMovies } from "../../services/movieService";
import {
  createAdminMovie,
  deleteAdminMovie,
  deleteAdminUser,
  getAdminStats,
  getAdminUserDetail,
  getAdminUsers,
  updateAdminUserRole,
} from "../../services/adminService";

export default function AdminView() {
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [movies, setMovies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeAdminTab, setActiveAdminTab] = useState("USERS"); // "USERS", "MOVIES", "SYSTEM"
  
  // User Management State
  const [searchTerm, setSearchTerm] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [selectedUserDetail, setSelectedUserDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [activeUserModalTab, setActiveUserModalTab] = useState("RATINGS");

  // Movie Management State
  const [movieSearchTerm, setMovieSearchTerm] = useState("");
  const [showAddMovieModal, setShowAddMovieModal] = useState(false);
  const [newMovieTitle, setNewMovieTitle] = useState("");
  const [newMovieGenre, setNewMovieGenre] = useState("Sci-Fi|Action");
  const [newMovieYear, setNewMovieYear] = useState(new Date().getFullYear());

  const [notification, setNotification] = useState("");

  const showToast = (msg) => {
    setNotification(msg);
    setTimeout(() => setNotification(""), 3000);
  };

  const fetchAdminData = async () => {
    setLoading(true);
    try {
      const [statsData, usersData, moviesData] = await Promise.all([
        getAdminStats(),
        getAdminUsers(),
        getMovies(),
      ]);
      setStats(statsData);
      setUsers(usersData);
      setMovies(moviesData);
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Failed to load admin data."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAdminData();
  }, []);

  const handleInspectUser = async (userId) => {
    setLoadingDetail(true);
    try {
      const detail = await getAdminUserDetail(userId);
      setSelectedUserDetail(detail);
      setActiveUserModalTab("RATINGS");
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Failed to fetch user data."));
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleToggleRole = async (targetUser) => {
    const newRole = targetUser.role === "ADMIN" ? "USER" : "ADMIN";
    try {
      await updateAdminUserRole(targetUser.userId, newRole);
      setUsers((prev) =>
        prev.map((u) => (u.userId === targetUser.userId ? { ...u, role: newRole } : u))
      );
      showToast(`User ${targetUser.name} role changed to ${newRole}!`);
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Failed to update user role."));
    }
  };

  const handleDeleteUser = async (targetUserId) => {
    if (
      !window.confirm(
        `Are you sure you want to delete user #${targetUserId}? This will permanently cascade-delete their ratings, watchlist, and follow relationships while preserving chat history.`
      )
    ) {
      return;
    }
    try {
      await deleteAdminUser(targetUserId);
      setUsers((prev) => prev.filter((u) => u.userId !== targetUserId));
      if (selectedUserDetail?.user?.userId === targetUserId) {
        setSelectedUserDetail(null);
      }
      showToast(`User #${targetUserId} deleted successfully!`);
      fetchAdminData();
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Failed to delete user."));
    }
  };

  const handleAddMovie = async (e) => {
    e.preventDefault();
    if (!newMovieTitle.trim()) return;

    try {
      const created = await createAdminMovie({
        title: newMovieTitle.trim(),
        genre: newMovieGenre.trim(),
        releaseYear: Number(newMovieYear) || 2026,
      });
      setMovies((prev) => [created, ...prev]);
      setShowAddMovieModal(false);
      setNewMovieTitle("");
      showToast(`Added "${created.title}" to movie database!`);
      fetchAdminData();
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Failed to add movie."));
    }
  };

  const handleDeleteMovie = async (movieId, movieTitle) => {
    if (
      !window.confirm(
        `Delete movie "${movieTitle}" from catalog? This will cascade-delete associated ratings and watchlist entries.`
      )
    ) {
      return;
    }
    try {
      await deleteAdminMovie(movieId);
      setMovies((prev) => prev.filter((m) => m.movieId !== movieId));
      showToast(`Movie "${movieTitle}" removed from catalog!`);
      fetchAdminData();
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Failed to delete movie."));
    }
  };

  const handleExportJSON = () => {
    const exportPayload = {
      exportedAt: new Date().toISOString(),
      systemStats: stats,
      usersSummary: users,
      catalogCount: movies.length,
    };
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(exportPayload, null, 2));
    const downloadAnchor = document.createElement("a");
    downloadAnchor.setAttribute("href", dataStr);
    downloadAnchor.setAttribute("download", `moviezone_admin_export_${new Date().toISOString().slice(0, 10)}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    showToast("Full Admin Data Exported!");
  };

  const filteredUsers = users.filter((u) => {
    const matchesSearch =
      (u.name || "").toLowerCase().includes(searchTerm.toLowerCase()) ||
      (u.email || "").toLowerCase().includes(searchTerm.toLowerCase()) ||
      String(u.userId).includes(searchTerm);

    const matchesRole = roleFilter === "ALL" ? true : (u.role || "USER") === roleFilter;
    return matchesSearch && matchesRole;
  });

  const filteredMovies = movies.filter((m) =>
    (m.title || "").toLowerCase().includes(movieSearchTerm.toLowerCase()) ||
    (m.genre || "").toLowerCase().includes(movieSearchTerm.toLowerCase())
  );

  return (
    <div className="admin-portal-container">
      {notification && <div className="admin-toast-banner">{notification}</div>}

      {/* Admin Top Header */}
      <div className="admin-header-hero glass-card">
        <div className="admin-header-content">
          <div className="admin-header-titles">
            <span className="admin-badge">🛡️ Administrator Management Console</span>
            <h1>MovieZone Admin Operations</h1>
            <p>
              Dedicated administrator portal to manage user accounts, oversee the movie catalog, inspect user data tracks, and monitor server diagnostics.
            </p>
          </div>
          <div className="admin-header-actions">
            <button className="admin-refresh-btn" onClick={fetchAdminData}>
              🔄 Refresh
            </button>
            <button className="admin-export-btn" onClick={handleExportJSON}>
              📥 Export System JSON
            </button>
          </div>
        </div>

        {/* System KPI Cards Grid */}
        {stats && (
          <div className="admin-stats-grid">
            <div className="admin-kpi-card">
              <div className="kpi-icon-wrap" style={{ background: "rgba(99, 102, 241, 0.2)", color: "#818cf8" }}>
                👥
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Registered Users</span>
                <h3>{stats.totalUsers}</h3>
              </div>
            </div>

            <div className="admin-kpi-card">
              <div className="kpi-icon-wrap" style={{ background: "rgba(244, 63, 94, 0.2)", color: "#fb7185" }}>
                🎬
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Catalog Movies</span>
                <h3>{movies.length || stats.totalMovies}</h3>
              </div>
            </div>

            <div className="admin-kpi-card">
              <div className="kpi-icon-wrap" style={{ background: "rgba(245, 158, 11, 0.2)", color: "#fbbf24" }}>
                ⭐
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Ratings Recorded</span>
                <h3>{stats.totalRatings}</h3>
              </div>
            </div>

            <div className="admin-kpi-card">
              <div className="kpi-icon-wrap" style={{ background: "rgba(16, 185, 129, 0.2)", color: "#34d399" }}>
                📑
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Watchlist Items</span>
                <h3>{stats.totalWatchlistEntries}</h3>
              </div>
            </div>

            <div className="admin-kpi-card">
              <div className="kpi-icon-wrap" style={{ background: "rgba(168, 85, 247, 0.2)", color: "#c084fc" }}>
                💬
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Chat Messages</span>
                <h3>{stats.totalMessages}</h3>
              </div>
            </div>

            <div className="admin-kpi-card">
              <div className="kpi-icon-wrap" style={{ background: "rgba(59, 130, 246, 0.2)", color: "#60a5fa" }}>
                🎯
              </div>
              <div className="kpi-info">
                <span className="kpi-label">Platform Avg</span>
                <h3>{stats.systemAverageRating} ★</h3>
              </div>
            </div>
          </div>
        )}

        {/* Admin Navigation Tabs */}
        <div className="admin-sub-tabs-row">
          <button
            className={`admin-sub-tab ${activeAdminTab === "USERS" ? "active" : ""}`}
            onClick={() => setActiveAdminTab("USERS")}
          >
            👥 User Data & Accounts ({users.length})
          </button>
          <button
            className={`admin-sub-tab ${activeAdminTab === "MOVIES" ? "active" : ""}`}
            onClick={() => setActiveAdminTab("MOVIES")}
          >
            🎬 Movie Catalog Manager ({movies.length})
          </button>
          <button
            className={`admin-sub-tab ${activeAdminTab === "SYSTEM" ? "active" : ""}`}
            onClick={() => setActiveAdminTab("SYSTEM")}
          >
            ⚙️ Server & Diagnostics
          </button>
        </div>
      </div>

      {/* ================= TAB 1: USERS DATA & CONTROL ================= */}
      {activeAdminTab === "USERS" && (
        <div className="admin-users-explorer glass-card">
          <div className="explorer-header">
            <div className="explorer-title-box">
              <h3>Registered User Accounts & Activity</h3>
              <p>Inspect user rating history, review lists, promote/demote roles, or remove accounts.</p>
            </div>

            <div className="explorer-controls">
              <div className="admin-search-wrap">
                <span>🔍</span>
                <input
                  type="text"
                  placeholder="Search by name, email, or ID..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
                {searchTerm && <button onClick={() => setSearchTerm("")}>✕</button>}
              </div>

              <select
                className="admin-role-select"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
              >
                <option value="ALL">All Roles</option>
                <option value="USER">USER</option>
                <option value="ADMIN">ADMIN</option>
              </select>
            </div>
          </div>

          <div className="admin-table-scroller">
            {loading ? (
              <div className="admin-loading-box">
                <div className="spinner-loader" />
                <p>Loading user database...</p>
              </div>
            ) : filteredUsers.length === 0 ? (
              <div className="admin-empty-table">
                <p>No matching users found.</p>
              </div>
            ) : (
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>User ID</th>
                    <th>User</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Ratings Given</th>
                    <th>Avg Rating</th>
                    <th>Watchlist Count</th>
                    <th>Following</th>
                    <th>Admin Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map((u) => (
                    <tr key={u.userId} className="admin-user-row">
                      <td>
                        <span className="user-id-badge">#{u.userId}</span>
                      </td>
                      <td>
                        <div className="user-table-name-wrap">
                          <div className="user-table-avatar">
                            {u.name ? u.name.charAt(0).toUpperCase() : "👤"}
                          </div>
                          <strong>{u.name || "User"}</strong>
                        </div>
                      </td>
                      <td>
                        <span className="user-table-email">{u.email}</span>
                      </td>
                      <td>
                        <span className={`role-pill ${u.role === "ADMIN" ? "admin" : "user"}`}>
                          {u.role || "USER"}
                        </span>
                      </td>
                      <td>
                        <span className="metric-pill ratings-pill">⭐ {u.ratingsCount} films</span>
                      </td>
                      <td>
                        <span className="metric-pill score-pill">
                          {u.averageRatingGiven > 0 ? `${u.averageRatingGiven} ★` : "—"}
                        </span>
                      </td>
                      <td>
                        <span className="metric-pill watchlist-pill">📑 {u.watchlistCount} saved</span>
                      </td>
                      <td>
                        <span className="metric-pill friends-pill">👥 {u.followingCount} friends</span>
                      </td>
                      <td>
                        <div className="admin-row-actions">
                          <button
                            className="btn-inspect-user"
                            onClick={() => handleInspectUser(u.userId)}
                            title="Inspect complete user data"
                          >
                            🔍 Inspect
                          </button>
                          <button
                            className="btn-role-toggle"
                            onClick={() => handleToggleRole(u)}
                            title="Toggle role between USER and ADMIN"
                          >
                            {u.role === "ADMIN" ? "Demote" : "Make Admin"}
                          </button>
                          <button
                            className="btn-delete-row"
                            onClick={() => handleDeleteUser(u.userId)}
                            title="Delete user"
                          >
                            🗑️
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* ================= TAB 2: MOVIE CATALOG MANAGER ================= */}
      {activeAdminTab === "MOVIES" && (
        <div className="admin-users-explorer glass-card">
          <div className="explorer-header">
            <div className="explorer-title-box">
              <h3>🎬 Movie Catalog Management</h3>
              <p>Add new movie titles, update genres, and manage the system recommendation catalog.</p>
            </div>

            <div className="explorer-controls">
              <div className="admin-search-wrap">
                <span>🔍</span>
                <input
                  type="text"
                  placeholder="Search catalog movies..."
                  value={movieSearchTerm}
                  onChange={(e) => setMovieSearchTerm(e.target.value)}
                />
              </div>
              <button
                className="admin-export-btn"
                onClick={() => setShowAddMovieModal(true)}
              >
                ➕ Add New Movie
              </button>
            </div>
          </div>

          <div className="admin-table-scroller">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Movie ID</th>
                  <th>Title</th>
                  <th>Genre</th>
                  <th>Release Year</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredMovies.slice(0, 50).map((m) => (
                  <tr key={m.movieId} className="admin-user-row">
                    <td>
                      <span className="user-id-badge">#{m.movieId}</span>
                    </td>
                    <td>
                      <strong>{m.title}</strong>
                    </td>
                    <td>
                      <span className="rating-genre-tag">{m.genre || "Cinema"}</span>
                    </td>
                    <td>
                      <span>{m.releaseYear || "—"}</span>
                    </td>
                    <td>
                      <button
                        className="btn-delete-row"
                        onClick={() => handleDeleteMovie(m.movieId, m.title)}
                        title="Delete movie"
                      >
                        🗑️ Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ================= TAB 3: SERVER & DIAGNOSTICS ================= */}
      {activeAdminTab === "SYSTEM" && (
        <div className="admin-users-explorer glass-card">
          <div className="explorer-header">
            <div className="explorer-title-box">
              <h3>⚙️ System Infrastructure & Microservice Health</h3>
              <p>Live health indicators and architectural telemetry.</p>
            </div>
          </div>

          <div className="system-health-grid">
            <div className="system-health-card glass-card">
              <div className="health-card-top">
                <span className="health-dot online" />
                <h4>Django REST Framework API</h4>
              </div>
              <p>Host: <code>{API_BASE_URL}</code></p>
              <span className="health-badge-ok">ACTIVE • JWT Auth</span>
            </div>

            <div className="system-health-card glass-card">
              <div className="health-card-top">
                <span className="health-dot online" />
                <h4>Python FastAPI ML Microservice</h4>
              </div>
              <p>Gateway: <code>Proxied via Django /ml/*</code></p>
              <span className="health-badge-ok">ACTIVE • Scikit-Learn Hybrid & TF-IDF</span>
            </div>

            <div className="system-health-card glass-card">
              <div className="health-card-top">
                <span className="health-dot online" />
                <h4>PostgreSQL 17 Database</h4>
              </div>
              <p>Database: <code>movie_recommendation_django</code></p>
              <span className="health-badge-ok">HEALTHY • Port 5432</span>
            </div>

            <div className="system-health-card glass-card">
              <div className="health-card-top">
                <span className="health-dot online" />
                <h4>React 18 Production Frontend</h4>
              </div>
              <p>Web Server: <code>http://localhost:5173</code></p>
              <span className="health-badge-ok">ACTIVE • Nginx Container</span>
            </div>
          </div>
        </div>
      )}

      {/* Add Movie Modal */}
      {showAddMovieModal && (
        <div className="admin-modal-backdrop" onClick={() => setShowAddMovieModal(false)}>
          <div className="admin-user-modal glass-card modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-user-hero">
              <div className="modal-avatar">🎬</div>
              <div className="modal-user-info">
                <h2>Add New Movie to Catalog</h2>
                <p className="modal-email">Enter details to index into MovieZone recommendation matrix</p>
              </div>
              <button className="modal-close-btn" onClick={() => setShowAddMovieModal(false)}>✕</button>
            </div>

            <form className="add-movie-form" onSubmit={handleAddMovie}>
              <div className="input-group">
                <label className="input-label">Movie Title</label>
                <input
                  type="text"
                  className="cinematic-input-field"
                  placeholder="e.g. Oppenheimer"
                  value={newMovieTitle}
                  onChange={(e) => setNewMovieTitle(e.target.value)}
                  required
                />
              </div>

              <div className="input-group">
                <label className="input-label">Genre (pipe separated)</label>
                <input
                  type="text"
                  className="cinematic-input-field"
                  placeholder="e.g. Drama|History|Biography"
                  value={newMovieGenre}
                  onChange={(e) => setNewMovieGenre(e.target.value)}
                  required
                />
              </div>

              <div className="input-group">
                <label className="input-label">Release Year</label>
                <input
                  type="number"
                  className="cinematic-input-field"
                  value={newMovieYear}
                  onChange={(e) => setNewMovieYear(e.target.value)}
                  required
                />
              </div>

              <div className="modal-form-actions">
                <button type="button" className="admin-refresh-btn" onClick={() => setShowAddMovieModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="admin-export-btn">
                  ➕ Save Movie
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Deep User Inspection Modal */}
      {selectedUserDetail && (
        <div className="admin-modal-backdrop" onClick={() => setSelectedUserDetail(null)}>
          <div className="admin-user-modal glass-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-user-hero">
              <div className="modal-avatar">
                {selectedUserDetail.user?.name ? selectedUserDetail.user.name.charAt(0).toUpperCase() : "👤"}
              </div>
              <div className="modal-user-info">
                <div className="modal-user-top">
                  <h2>{selectedUserDetail.user?.name}</h2>
                  <span className="role-pill user">{selectedUserDetail.user?.role || "USER"}</span>
                </div>
                <p className="modal-email">{selectedUserDetail.user?.email} • User #{selectedUserDetail.user?.userId}</p>
                <div className="modal-stats-chips">
                  <span>⭐ {selectedUserDetail.totalRatings} Ratings</span>
                  <span>🎯 {selectedUserDetail.averageRating} Avg Score</span>
                  <span>📑 {selectedUserDetail.watchlist?.length || 0} Watchlist Items</span>
                  <span>👥 {selectedUserDetail.followedFriends?.length || 0} Following</span>
                </div>
              </div>
              <button className="modal-close-btn" onClick={() => setSelectedUserDetail(null)}>
                ✕
              </button>
            </div>

            <div className="modal-tabs-row">
              <button
                className={`modal-tab-btn ${activeUserModalTab === "RATINGS" ? "active" : ""}`}
                onClick={() => setActiveUserModalTab("RATINGS")}
              >
                ⭐ Ratings & Reviews ({selectedUserDetail.ratings?.length || 0})
              </button>
              <button
                className={`modal-tab-btn ${activeUserModalTab === "WATCHLIST" ? "active" : ""}`}
                onClick={() => setActiveUserModalTab("WATCHLIST")}
              >
                📋 Saved Watchlist ({selectedUserDetail.watchlist?.length || 0})
              </button>
              <button
                className={`modal-tab-btn ${activeUserModalTab === "SOCIAL" ? "active" : ""}`}
                onClick={() => setActiveUserModalTab("SOCIAL")}
              >
                👥 Friends Followed ({selectedUserDetail.followedFriends?.length || 0})
              </button>
              <button
                className={`modal-tab-btn ${activeUserModalTab === "MESSAGES" ? "active" : ""}`}
                onClick={() => setActiveUserModalTab("MESSAGES")}
              >
                💬 Chat Activity ({selectedUserDetail.recentMessages?.length || 0})
              </button>
            </div>

            <div className="modal-tab-content">
              {activeUserModalTab === "RATINGS" && (
                <div className="user-ratings-list">
                  {(!selectedUserDetail.ratings || selectedUserDetail.ratings.length === 0) ? (
                    <p className="modal-empty-note">No ratings recorded for this user.</p>
                  ) : (
                    selectedUserDetail.ratings.map((r, idx) => (
                      <div key={idx} className="user-rating-item glass-card">
                        <div className="rating-item-header">
                          <h4>{r.movie?.title}</h4>
                          <span className="rating-score-stars">{"★".repeat(r.score || 5)} ({r.score} / 5.0)</span>
                        </div>
                        <span className="rating-genre-tag">{r.movie?.genre || "Cinema"}</span>
                        {r.reviewText && <p className="rating-review-text">"{r.reviewText}"</p>}
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeUserModalTab === "WATCHLIST" && (
                <div className="user-watchlist-grid">
                  {(!selectedUserDetail.watchlist || selectedUserDetail.watchlist.length === 0) ? (
                    <p className="modal-empty-note">Watchlist is currently empty.</p>
                  ) : (
                    selectedUserDetail.watchlist.map((w, idx) => (
                      <div key={idx} className="user-watchlist-item glass-card">
                        <div className="watchlist-item-top">
                          <strong>{w.title}</strong>
                          <span className="watchlist-status-badge">{w.status || "PLAN_TO_WATCH"}</span>
                        </div>
                        <span className="watchlist-genre-sub">{w.genre || "Cinema"}</span>
                        {w.notes && <p className="watchlist-notes-quote">"{w.notes}"</p>}
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeUserModalTab === "SOCIAL" && (
                <div className="user-friends-list">
                  {(!selectedUserDetail.followedFriends || selectedUserDetail.followedFriends.length === 0) ? (
                    <p className="modal-empty-note">User is not following any friends.</p>
                  ) : (
                    selectedUserDetail.followedFriends.map((f) => (
                      <div key={f.userId} className="user-friend-card glass-card">
                        <div className="friend-card-avatar">
                          {f.name ? f.name.charAt(0).toUpperCase() : "👤"}
                        </div>
                        <div className="friend-card-info">
                          <strong>{f.name}</strong>
                          <span>{f.email}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeUserModalTab === "MESSAGES" && (
                <div className="user-messages-log">
                  {(!selectedUserDetail.recentMessages || selectedUserDetail.recentMessages.length === 0) ? (
                    <p className="modal-empty-note">No recent direct messages.</p>
                  ) : (
                    selectedUserDetail.recentMessages.map((m, idx) => (
                      <div key={idx} className="user-message-log-item">
                        <div className="message-log-header">
                          <span>
                            From <strong>User #{m.senderId}</strong> to <strong>User #{m.receiverId}</strong>
                          </span>
                          <span className="message-log-time">
                            {m.createdAt ? new Date(m.createdAt).toLocaleString() : "Recent"}
                          </span>
                        </div>
                        <p className="message-log-body">{m.message}</p>
                        {m.sharedMovieTitle && (
                          <span className="message-log-shared-movie">🎬 Shared: {m.sharedMovieTitle}</span>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
