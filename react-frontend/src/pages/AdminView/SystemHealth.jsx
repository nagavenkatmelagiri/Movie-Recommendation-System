import React, { useEffect, useState } from "react";
import Icon from "../../components/Common/Icon";
import { getAdminHealth } from "../../services/adminService";
import { API_BASE_URL, extractApiErrorMessage } from "../../services/apiConfig";

const UNKNOWN = { label: "UNKNOWN", detail: "This could not be checked." };

const DATABASE_STATES = {
  ok: { label: "OK", detail: "Answered a test query.", online: true },
  unreachable: { label: "UNREACHABLE", detail: "Did not answer a test query." },
};

const ML_STATES = {
  ready: { label: "READY", detail: "Running with its model loaded.", online: true },
  model_loading: { label: "WARMING UP", detail: "The service is loading its model." },
  model_not_loaded: { label: "RUNNING, MODEL NOT LOADED", detail: "If this lasts, check the service's dataset and log." },
  unreachable: { label: "UNREACHABLE", detail: "The service did not answer." },
  not_configured: { label: "NOT CONFIGURED", detail: "Its address or key is not set in Django." },
};

function HealthCard({ title, state }) {
  return (
    <div className="health-card">
      <h3>{title}</h3>
      <p className={`health-state ${state.online ? "online" : ""}`}>{state.label}</p>
      <p className="muted">{state.detail}</p>
    </div>
  );
}

/** Shows only what the server reported. `health` is null until a check succeeds. */
export function HealthCards({ health }) {
  const api = health?.api?.status === "ok" ? { label: "OK", detail: `Answering at ${API_BASE_URL}`, online: true } : UNKNOWN;
  const withVersion = (name, version) => (version ? `${name} ${version}` : name);

  return (
    <div className="health-grid">
      <HealthCard title={withVersion("Django API", health?.api?.version)} state={api} />
      <HealthCard
        title={withVersion(health?.database?.engine || "Database", health?.database?.version)}
        state={DATABASE_STATES[health?.database?.status] || UNKNOWN}
      />
      <HealthCard title="ML Recommendation Service" state={ML_STATES[health?.mlService?.status] || UNKNOWN} />
      <HealthCard
        title={`React ${React.version} Frontend`}
        state={{ label: "OK", detail: "This page is running in your browser.", online: true }}
      />
    </div>
  );
}

export default function SystemHealth() {
  const [health, setHealth] = useState(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState("");

  const check = async () => {
    setChecking(true);
    setError("");
    try {
      setHealth(await getAdminHealth());
    } catch (err) {
      setHealth(null);
      setError(extractApiErrorMessage(err, "The health check failed."));
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    check();
  }, []);

  return (
    <section aria-label="System health">
      <div className="toolbar">
        <p role="status">
          {checking
            ? "Checking services..."
            : health?.checkedAt
            ? `Checked at ${new Date(health.checkedAt).toLocaleTimeString()}`
            : "Not checked."}
        </p>
        <button type="button" className="btn" onClick={check} disabled={checking}>
          <Icon name="refresh" /> Check again
        </button>
      </div>
      {error && (
        <p className="notice notice-error" role="alert">
          {error}
        </p>
      )}
      <HealthCards health={checking ? null : health} />
    </section>
  );
}
