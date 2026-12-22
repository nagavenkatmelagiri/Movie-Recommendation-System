import React from "react";

/** A failed request, with a way to try again. Never show an empty list instead of this. */
export default function LoadError({ message, onRetry }) {
  return (
    <div className="empty-state-box" role="alert">
      <p>{message}</p>
      <button type="button" className="secondary-glass-btn" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}
