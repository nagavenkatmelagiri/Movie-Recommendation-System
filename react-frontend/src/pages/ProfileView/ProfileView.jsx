import React, { useEffect, useState } from "react";
import PasswordField from "../../components/Common/PasswordField";
import { extractApiErrorMessage } from "../../services/apiConfig";
import { changePassword, fetchCurrentUser, updateName } from "../../services/authService";

function Result({ result }) {
  return (
    <div role="status">
      {result && <p className={`notice ${result.failed ? "notice-error" : ""}`}>{result.text}</p>}
    </div>
  );
}

export default function ProfileView() {
  const [profile, setProfile] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [name, setName] = useState("");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [saving, setSaving] = useState("");
  const [nameResult, setNameResult] = useState(null);
  const [passwordResult, setPasswordResult] = useState(null);

  const load = () => {
    setLoadError("");
    fetchCurrentUser()
      .then((me) => {
        setProfile(me);
        setName(me.name || "");
      })
      .catch((err) => setLoadError(extractApiErrorMessage(err, "Your profile could not be loaded.")));
  };
  useEffect(load, []);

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
      setProfile(me);
      setName(me.name);
    }, "Your name is saved.");
  };

  const savePassword = (e) => {
    e.preventDefault();
    save("password", setPasswordResult, async () => {
      await changePassword({ currentPassword: current, newPassword: next });
      setCurrent("");
      setNext("");
    }, "Your password is changed. Other devices have to sign in again within 15 minutes.");
  };

  return (
    <main className="page profile-page">
      <h1 className="display page-title">Your profile</h1>
      {loadError && (
        <div className="notice notice-error" role="alert">
          <p>{loadError}</p>
          <button type="button" className="btn btn-sm" onClick={load}>
            Try again
          </button>
        </div>
      )}
      {!profile && !loadError && <p role="status">Loading your profile...</p>}
      {profile && (
        <div className="profile-forms">
          <section aria-labelledby="profile-details">
            <h2 id="profile-details">Your details</h2>
            <form className="form" onSubmit={saveName}>
              <label className="field">
                Name
                <input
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
          </section>

          <section aria-labelledby="profile-password">
            <h2 id="profile-password">Change password</h2>
            <form className="form" onSubmit={savePassword}>
              {/* Tells password managers which account this is */}
              <input type="text" autoComplete="username" value={profile.email} readOnly hidden />
              <PasswordField id="current-password" label="Current password" value={current} onChange={setCurrent} />
              <PasswordField id="new-password" label="New password" value={next} onChange={setNext} isNew />
              <button type="submit" className="btn btn-primary" disabled={!!saving}>
                {saving === "password" ? "Saving..." : "Change password"}
              </button>
            </form>
            <Result result={passwordResult} />
          </section>
        </div>
      )}
    </main>
  );
}
