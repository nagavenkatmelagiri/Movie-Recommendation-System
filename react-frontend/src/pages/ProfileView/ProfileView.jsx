import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Picture } from "../../components/Common/Avatar";
import LoadError from "../../components/Common/LoadError";
import MovieCard from "../../components/Common/MovieCard";
import PasswordField from "../../components/Common/PasswordField";
import MovieDetailModal from "../../components/MovieDetailModal/MovieDetailModal";
import PictureDialog from "../../components/PictureDialog/PictureDialog";
import { extractApiErrorMessage } from "../../services/apiConfig";
import { changePassword, fetchCurrentUser, fetchMyActivity, updateName } from "../../services/authService";

const plural = (count, one, many) => (count === 1 ? one : many);

function Result({ result }) {
  return (
    <div role="status">
      {result && <p className={`notice ${result.failed ? "notice-error" : ""}`}>{result.text}</p>}
    </div>
  );
}

function Stats({ activity }) {
  const stats = [
    [activity.filmsRated, plural(activity.filmsRated, "film rated", "films rated"), "#rated"],
    [activity.reviews, plural(activity.reviews, "review", "reviews"), "#rated"],
    [activity.watchlist, "on your watchlist", "/watchlist"],
    [activity.followers, plural(activity.followers, "follower", "followers"), "/friends"],
    [activity.following, "following", "/friends"],
  ];
  return (
    <ul className="profile-stats" aria-label="Your numbers">
      {stats.map(([count, label, to]) => {
        const content = (
          <>
            <strong>{count}</strong> {label}
          </>
        );
        return <li key={label}>{to.startsWith("#") ? <a href={to}>{content}</a> : <Link to={to}>{content}</Link>}</li>;
      })}
    </ul>
  );
}

export function Taste({ activity }) {
  const { taste, tasteNeeds, filmsRated } = activity;
  if (!taste) {
    const missing = tasteNeeds - filmsRated;
    return (
      <p className="notice">
        Rate {missing} more {plural(missing, "film", "films")} to see your favorite genres here.{" "}
        <Link to="/movies">Find films to rate</Link>
      </p>
    );
  }
  const most = taste.topGenres[0]?.count;
  return (
    <div className="profile-taste">
      <p className="profile-average">
        <strong>{taste.averageRating.toFixed(1)}</strong>
        <span className="muted">stars is your average rating</span>
      </p>
      {most ? (
        <div>
          <ul className="profile-genres">
            {taste.topGenres.map(({ name, count }) => (
              <li key={name}>
                <span>{name}</span>
                <span className="profile-bar" aria-hidden="true">
                  <span style={{ width: `${(100 * count) / most}%` }} />
                </span>
                <span className="muted">
                  {count} {plural(count, "film", "films")}
                </span>
              </li>
            ))}
          </ul>
          <p className="card-meta muted profile-genres-note">
            {taste.likedCount === 1 ? "From the film you gave 4 or 5 stars." : `From the ${taste.likedCount} films you gave 4 or 5 stars.`}
          </p>
        </div>
      ) : (
        <p className="muted">Give a film 4 or 5 stars to see your favorite genres here.</p>
      )}
    </div>
  );
}

function Shelf({ id, title, movies, empty, link, onOpen }) {
  return (
    <section className="dashboard-section" id={id} aria-labelledby={`${id}-title`}>
      <div className="shelf-head">
        <h2 id={`${id}-title`}>{title}</h2>
        {movies.length > 0 && link}
      </div>
      {movies.length > 0 ? (
        <div className="profile-shelf">
          {movies.map((movie) => (
            <MovieCard key={movie.movieId} movie={movie} myScore={movie.myScore} onOpen={onOpen} />
          ))}
        </div>
      ) : (
        <p className="notice">
          {empty} <Link to="/movies">Browse the catalog</Link>
        </p>
      )}
    </section>
  );
}

function AccountSettings({ profile, onProfile, nameInput }) {
  const [name, setName] = useState(profile.name || "");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [saving, setSaving] = useState("");
  const [nameResult, setNameResult] = useState(null);
  const [passwordResult, setPasswordResult] = useState(null);

  const save = async (form, setResult, action, done) => {
    setSaving(form);
    setResult(null);
    try {
      await action();
      setResult({ text: done });
    } catch (err) {
      setResult({ failed: true, text: extractApiErrorMessage(err, "This could not be saved.") });
    } finally {
      setSaving("");
    }
  };

  const saveName = (e) => {
    e.preventDefault();
    save("name", setNameResult, async () => {
      const me = await updateName(name.trim());
      onProfile(me);
      setName(me.name);
    }, "Your name is saved.");
  };

  const closePassword = () => {
    setCurrent("");
    setNext("");
    setPasswordOpen(false);
  };

  const savePassword = (e) => {
    e.preventDefault();
    save("password", setPasswordResult, async () => {
      await changePassword({ currentPassword: current, newPassword: next });
      closePassword();
    }, "Your password is changed. Other devices have to sign in again within 15 minutes.");
  };

  return (
    <section className="dashboard-section" aria-labelledby="account-title">
      <h2 id="account-title">Account settings</h2>
      <div className="profile-settings">
        <div>
          <h3>Your details</h3>
          <form className="form" onSubmit={saveName}>
            <label className="field">
              Name
              <input
                ref={nameInput}
                className="input"
                autoComplete="name"
                maxLength={255}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
              <small className="muted">Other members see this name.</small>
            </label>
            <div className="field">
              Email address
              <p className="profile-email">{profile.email}</p>
              <small className="muted">Other members never see it. It cannot be changed here.</small>
            </div>
            <button type="submit" className="btn btn-primary" disabled={!!saving || !name.trim() || name.trim() === profile.name}>
              {saving === "name" ? "Saving..." : "Save name"}
            </button>
          </form>
          <Result result={nameResult} />
        </div>

        <div>
          <h3>Password</h3>
          {passwordOpen ? (
            <form className="form" onSubmit={savePassword}>
              {/* Tells password managers which account this is */}
              <input type="text" autoComplete="username" value={profile.email} readOnly hidden />
              <PasswordField id="current-password" label="Current password" value={current} onChange={setCurrent} />
              <PasswordField id="new-password" label="New password" value={next} onChange={setNext} isNew />
              <div className="button-row">
                <button type="submit" className="btn btn-primary" disabled={!!saving}>
                  {saving === "password" ? "Saving..." : "Save new password"}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={!!saving}
                  onClick={() => {
                    closePassword();
                    setPasswordResult(null);
                  }}
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              className="btn"
              onClick={() => {
                setPasswordResult(null);
                setPasswordOpen(true);
                setTimeout(() => document.getElementById("current-password")?.focus());
              }}
            >
              Change password
            </button>
          )}
          <Result result={passwordResult} />
        </div>
      </div>
    </section>
  );
}

export default function ProfileView({ onWatchlistAdded, onProfileChange }) {
  const [profile, setProfile] = useState(null);
  const [activity, setActivity] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [activityError, setActivityError] = useState("");
  const [selectedMovie, setSelectedMovie] = useState(null);
  const [pictureOpen, setPictureOpen] = useState(false);
  const nameInput = useRef(null);

  const load = () => {
    setLoadError("");
    fetchCurrentUser()
      .then(setProfile)
      .catch((err) => setLoadError(extractApiErrorMessage(err, "Your profile could not be loaded.")));
  };
  const loadActivity = () => {
    setActivityError("");
    fetchMyActivity()
      .then(setActivity)
      .catch((err) => setActivityError(extractApiErrorMessage(err, "Your films could not be loaded.")));
  };
  const saveProfile = (next) => {
    setProfile(next);
    onProfileChange?.(next);
  };
  useEffect(() => {
    load();
    loadActivity();
  }, []);

  if (!profile) {
    return (
      <main className="page">
        <h1 className="display page-title">Your profile</h1>
        {loadError ? <LoadError message={loadError} onRetry={load} /> : <p role="status">Loading your profile...</p>}
      </main>
    );
  }

  const name = profile.name || "Member";
  return (
    <main className="page profile-page">
      <header className="profile-head">
        <div className="film-art profile-card" data-tone="marigold" data-shape="3" aria-hidden="true">
          <Picture name={name} picture={profile.picture} />
        </div>
        <div className="profile-intro">
          <p className="kicker">Your profile</p>
          <h1 className={`display profile-name ${name.length > 20 ? "is-long" : ""}`}>{name}</h1>
          <div className="button-row">
            <button type="button" className="btn btn-primary" onClick={() => setPictureOpen(true)}>
              Change picture
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                nameInput.current.focus({ preventScroll: true });
                nameInput.current.scrollIntoView({ block: "center" });
              }}
            >
              Edit profile
            </button>
          </div>
        </div>
        {activity && <Stats activity={activity} />}
      </header>

      {activityError && (
        <div className="dashboard-section">
          <LoadError message={activityError} onRetry={loadActivity} />
        </div>
      )}
      {!activity && !activityError && (
        <p className="dashboard-section" role="status">
          Loading your films...
        </p>
      )}
      {activity && (
        <>
          {activity.filmsRated > 0 && (
            <section className="dashboard-section" aria-labelledby="taste-title">
              <h2 id="taste-title">Your taste</h2>
              <Taste activity={activity} />
            </section>
          )}
          <Shelf
            id="rated"
            title="Recently rated"
            movies={activity.recentlyRated}
            empty={`You haven't rated any films yet. Rate ${activity.tasteNeeds} to see your favorite genres here.`}
            onOpen={setSelectedMovie}
          />
          <Shelf
            id="favorites"
            title="Your favorites"
            movies={activity.favorites}
            empty={'Set a film on your watchlist to "Favorite" to keep it here.'}
            link={<Link to="/watchlist">Open your watchlist</Link>}
            onOpen={setSelectedMovie}
          />
        </>
      )}

      <AccountSettings profile={profile} onProfile={saveProfile} nameInput={nameInput} />

      {pictureOpen && (
        <PictureDialog profile={profile} onProfile={saveProfile} onClose={() => setPictureOpen(false)} />
      )}

      {selectedMovie && (
        <MovieDetailModal
          movie={selectedMovie}
          userId={profile.userId}
          onWatchlistAdded={onWatchlistAdded}
          onClose={() => {
            setSelectedMovie(null);
            loadActivity();
          }}
        />
      )}
    </main>
  );
}
