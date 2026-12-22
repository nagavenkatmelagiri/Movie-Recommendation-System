import React, { useEffect, useState } from "react";
import { extractApiErrorMessage } from "../../services/apiConfig";
import Avatar from "../../components/Common/Avatar";
import Dialog, { ConfirmDialog } from "../../components/Common/Dialog";
import Icon from "../../components/Common/Icon";
import LoadError from "../../components/Common/LoadError";
import Pager from "../../components/Common/Pager";
import Toast from "../../components/Common/Toast";
import useMovieSearch from "../../hooks/useMovieSearch";
import { displayTitleWithYear, splitGenres, STATUS_LABELS } from "../../services/displayHelpers";
import SystemHealth from "./SystemHealth.jsx";
import {
  createAdminMovie,
  deleteAdminMovie,
  deleteAdminUser,
  getAdminStats,
  getAdminUserDetail,
  getAdminUsers,
  removeAdminUserPicture,
  updateAdminUserRole,
} from "../../services/adminService";

export function MessageCounts({ sent, received }) {
  return (
    <div>
      <p>
        Messages sent: <strong>{sent}</strong>
      </p>
      <p>
        Messages received: <strong>{received}</strong>
      </p>
      <p className="muted">Messages are private. Admins can see only how many there are.</p>
    </div>
  );
}

function DetailList({ items, empty, render }) {
  if (!items?.length) return <p className="muted">{empty}</p>;
  return (
    <ul className="film-list">
      {items.map((item, index) => (
        <li key={index}>
          <div className="film-list-open">{render(item)}</div>
        </li>
      ))}
    </ul>
  );
}

export default function AdminView() {
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [activeAdminTab, setActiveAdminTab] = useState("USERS"); // "USERS", "MOVIES", "SYSTEM"
  
  // User Management State
  const [searchTerm, setSearchTerm] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [selectedUserDetail, setSelectedUserDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [activeUserModalTab, setActiveUserModalTab] = useState("RATINGS");

  // Movie Management State
  const [movieSearchTerm, setMovieSearchTerm] = useState("");
  const catalog = useMovieSearch({ keyword: movieSearchTerm.trim() }, { pageSize: 50 });
  const [showAddMovieModal, setShowAddMovieModal] = useState(false);
  const [newMovieTitle, setNewMovieTitle] = useState("");
  const [newMovieGenre, setNewMovieGenre] = useState("Sci-Fi|Action");
  const [newMovieYear, setNewMovieYear] = useState(new Date().getFullYear());
  const [newMovieLensId, setNewMovieLensId] = useState("");

  // { user } or { movie } while asking for confirmation
  const [toDelete, setToDelete] = useState(null);

  const [notification, setNotification] = useState("");

  const showToast = (msg) => {
    setNotification(msg);
    setTimeout(() => setNotification(""), 3000);
  };

  const fetchAdminData = async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [statsData, usersData] = await Promise.all([
        getAdminStats(),
        getAdminUsers(),
      ]);
      setStats(statsData);
      setUsers(usersData);
    } catch (err) {
      setLoadError(extractApiErrorMessage(err, "Failed to load admin data."));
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

  const handleRemovePicture = async ({ userId, name }) => {
    try {
      await removeAdminUserPicture(userId);
      setUsers((prev) => prev.map((u) => (u.userId === userId ? { ...u, picture: null } : u)));
      setSelectedUserDetail((prev) => prev && { ...prev, user: { ...prev.user, picture: null } });
      showToast(`Picture of ${name} removed.`);
    } catch (err) {
      showToast(extractApiErrorMessage(err, "The picture could not be removed."));
    }
  };

  const handleDeleteUser = async (targetUserId) => {
    setToDelete(null);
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
        movielensId: newMovieLensId || null,
      });
      catalog.reload();
      setShowAddMovieModal(false);
      setNewMovieTitle("");
      setNewMovieLensId("");
      showToast(`Added "${created.title}" to movie database!`);
      fetchAdminData();
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Failed to add movie."));
    }
  };

  const handleDeleteMovie = async (movieId, movieTitle) => {
    setToDelete(null);
    try {
      await deleteAdminMovie(movieId);
      catalog.reload();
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
      catalogCount: stats?.totalMovies ?? null,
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

  const figures = stats && [
    ["Users", stats.totalUsers],
    ["Movies", stats.totalMovies],
    ["Ratings", stats.totalRatings],
    ["Watchlist items", stats.totalWatchlistEntries],
    ["Messages", stats.totalMessages],
    ["Average rating", stats.systemAverageRating],
  ];
  const detail = selectedUserDetail;

  return (
    <main className="page">
      <Toast message={notification} />

      <div className="page-head">
        <h1 className="display page-title">Admin</h1>
        <div className="button-row">
          <button
            type="button"
            className="btn"
            onClick={() => {
              fetchAdminData();
              catalog.reload();
            }}
          >
            <Icon name="refresh" /> Refresh
          </button>
          <button type="button" className="btn" onClick={handleExportJSON} disabled={!stats || Boolean(loadError)}>
            <Icon name="download" /> Export JSON
          </button>
        </div>
      </div>

      {figures && (
        <dl className="figures">
          {figures.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="tabs" role="group" aria-label="Admin sections">
        {[
          ["USERS", "User Accounts"],
          ["MOVIES", "Movie Catalog Manager"],
          ["SYSTEM", "Server & Diagnostics"],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            className="tab"
            aria-pressed={activeAdminTab === id}
            onClick={() => setActiveAdminTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {activeAdminTab === "USERS" && (
        <section aria-label="User accounts">
          <div className="toolbar">
            <input
              type="search"
              className="input"
              aria-label="Search users"
              placeholder="Search by name, email, or ID"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            <select
              className="input"
              aria-label="Role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
            >
              <option value="ALL">All roles</option>
              <option value="USER">Users</option>
              <option value="ADMIN">Admins</option>
            </select>
          </div>

          {loading ? (
            <p className="notice">Loading users...</p>
          ) : loadError ? (
            <LoadError message={loadError} onRetry={fetchAdminData} />
          ) : filteredUsers.length === 0 ? (
            <p className="notice">No matching users found.</p>
          ) : (
            <div className="admin-table-scroller" tabIndex="0" role="region" aria-label="Users table">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th className="number">Ratings</th>
                    <th className="number">Average</th>
                    <th className="number">Watchlist</th>
                    <th className="number">Following</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map((u) => (
                    <tr key={u.userId}>
                      <td className="muted">{u.userId}</td>
                      <td>
                        <span className="person">
                          <Avatar name={u.name} picture={u.picture} small />
                          <strong>{u.name || "User"}</strong>
                        </span>
                      </td>
                      <td>{u.email}</td>
                      <td className={u.role === "ADMIN" ? "accent" : undefined}>{u.role || "USER"}</td>
                      <td className="number">{u.ratingsCount}</td>
                      <td className="number">{u.averageRatingGiven > 0 ? u.averageRatingGiven : "–"}</td>
                      <td className="number">{u.watchlistCount}</td>
                      <td className="number">{u.followingCount}</td>
                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => handleInspectUser(u.userId)}
                            disabled={loadingDetail}
                          >
                            Inspect
                          </button>
                          <button type="button" className="btn btn-sm" onClick={() => handleToggleRole(u)}>
                            {u.role === "ADMIN" ? "Demote" : "Make Admin"}
                          </button>
                          <button
                            type="button"
                            className="btn btn-icon btn-danger"
                            aria-label={`Delete ${u.name || "user"}`}
                            onClick={() => setToDelete({ user: u })}
                          >
                            <Icon name="trash" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {activeAdminTab === "MOVIES" && (
        <section aria-label="Movie catalog">
          <div className="toolbar">
            <input
              type="search"
              className="input"
              aria-label="Search catalog movies"
              placeholder="Search catalog movies..."
              value={movieSearchTerm}
              onChange={(e) => setMovieSearchTerm(e.target.value)}
            />
            <button type="button" className="btn btn-primary" onClick={() => setShowAddMovieModal(true)}>
              <Icon name="plus" /> Add New Movie
            </button>
          </div>

          {catalog.error ? (
            <LoadError message={catalog.error} onRetry={catalog.reload} />
          ) : !catalog.loading && catalog.count === 0 ? (
            <p className="notice">No matching movies found.</p>
          ) : (
            <div className="admin-table-scroller" tabIndex="0" role="region" aria-label="Movies table">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Title</th>
                    <th>Genre</th>
                    <th>Year</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {catalog.movies.map((m) => (
                    <tr key={m.movieId}>
                      <td className="muted">{m.movieId}</td>
                      <td>
                        <strong>{m.title}</strong>
                      </td>
                      <td>{splitGenres(m).join(", ") || "–"}</td>
                      <td>{m.releaseYear || "–"}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-icon btn-danger"
                          aria-label={`Delete ${m.title}`}
                          onClick={() => setToDelete({ movie: m })}
                        >
                          <Icon name="trash" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager page={catalog.page} pageCount={catalog.pageCount} onChange={catalog.setPage} disabled={catalog.loading} />
        </section>
      )}

      {activeAdminTab === "SYSTEM" && <SystemHealth />}

      {toDelete?.user && (
        <ConfirmDialog
          title={`Delete ${toDelete.user.name || `user #${toDelete.user.userId}`}?`}
          action="Delete user"
          onConfirm={() => handleDeleteUser(toDelete.user.userId)}
          onCancel={() => setToDelete(null)}
        >
          This permanently deletes the account ({toDelete.user.email}) with its ratings, watchlist and follows. Their
          chat messages are kept.
        </ConfirmDialog>
      )}
      {toDelete?.movie && (
        <ConfirmDialog
          title={`Delete ${toDelete.movie.title}?`}
          action="Delete movie"
          onConfirm={() => handleDeleteMovie(toDelete.movie.movieId, toDelete.movie.title)}
          onCancel={() => setToDelete(null)}
        >
          This also permanently deletes every rating and watchlist entry for this movie.
        </ConfirmDialog>
      )}

      {showAddMovieModal && (
        <Dialog labelledBy="add-movie-title" className="dialog-small" onClose={() => setShowAddMovieModal(false)}>
          <form className="dialog-body form" onSubmit={handleAddMovie}>
            <h2 id="add-movie-title">Add a movie</h2>
            <label className="field">
              Title
              <input
                type="text"
                className="input"
                placeholder="e.g. Oppenheimer"
                value={newMovieTitle}
                onChange={(e) => setNewMovieTitle(e.target.value)}
                required
              />
            </label>
            <label className="field">
              Genres, separated by |
              <input
                type="text"
                className="input"
                placeholder="e.g. Drama|History"
                value={newMovieGenre}
                onChange={(e) => setNewMovieGenre(e.target.value)}
                required
              />
            </label>
            <label className="field">
              Release year
              <input
                type="number"
                className="input"
                value={newMovieYear}
                onChange={(e) => setNewMovieYear(e.target.value)}
                required
              />
            </label>
            <label className="field">
              MovieLens ID (optional)
              <input
                type="number"
                min="1"
                max="2147483647"
                step="1"
                className="input"
                placeholder="Needed for this movie to be recommended"
                value={newMovieLensId}
                onChange={(e) => setNewMovieLensId(e.target.value)}
              />
            </label>
            <div className="button-row">
              <button type="submit" className="btn btn-primary">
                Save Movie
              </button>
              <button type="button" className="btn" onClick={() => setShowAddMovieModal(false)}>
                Cancel
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {detail && (
        <Dialog labelledBy="user-dialog-title" className="admin-user-modal" onClose={() => setSelectedUserDetail(null)}>
          <div className="dialog-body">
            <h2 id="user-dialog-title" className="person">
              <Avatar name={detail.user?.name} picture={detail.user?.picture} />
              {detail.user?.name}
            </h2>
            <p className="film-facts">
              <span>{detail.user?.email}</span>
              <span>User {detail.user?.userId}</span>
              <span>{detail.user?.role || "USER"}</span>
              <span>Average rating {detail.averageRating}</span>
            </p>
            {detail.user?.picture && (
              <button type="button" className="btn btn-sm btn-danger" onClick={() => handleRemovePicture(detail.user)}>
                Remove picture
              </button>
            )}
            <div className="tabs" role="group" aria-label="User data">
              {[
                ["RATINGS", `Ratings (${detail.ratings?.length || 0})`],
                ["WATCHLIST", `Watchlist (${detail.watchlist?.length || 0})`],
                ["SOCIAL", `Following (${detail.followedFriends?.length || 0})`],
                ["MESSAGES", "Message counts"],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className="tab"
                  aria-pressed={activeUserModalTab === id}
                  onClick={() => setActiveUserModalTab(id)}
                >
                  {label}
                </button>
              ))}
            </div>

            {activeUserModalTab === "RATINGS" && (
              <DetailList
                items={detail.ratings}
                empty="No ratings yet."
                render={(r) => (
                  <>
                    <strong>{displayTitleWithYear(r.movie?.title)}</strong>
                    <span className="rating">★ {r.score} / 5</span>
                    {r.reviewText && <span>{r.reviewText}</span>}
                  </>
                )}
              />
            )}
            {activeUserModalTab === "WATCHLIST" && (
              <DetailList
                items={detail.watchlist}
                empty="The watchlist is empty."
                render={(w) => (
                  <>
                    <strong>{displayTitleWithYear(w.title)}</strong>
                    <span>{STATUS_LABELS[w.status] || STATUS_LABELS.PLAN_TO_WATCH}</span>
                  </>
                )}
              />
            )}
            {activeUserModalTab === "SOCIAL" && (
              <DetailList
                items={detail.followedFriends}
                empty="Not following anyone."
                render={(f) => (
                  <>
                    <strong className="person">
                      <Avatar name={f.name} picture={f.picture} small />
                      {f.name}
                    </strong>
                    <span>{f.email}</span>
                  </>
                )}
              />
            )}
            {activeUserModalTab === "MESSAGES" && (
              <MessageCounts sent={detail.messagesSent} received={detail.messagesReceived} />
            )}
          </div>
        </Dialog>
      )}
    </main>
  );
}
