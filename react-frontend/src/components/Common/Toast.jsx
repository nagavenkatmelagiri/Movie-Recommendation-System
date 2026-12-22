import React from "react";

export default function Toast({ message }) {
  return (
    <div className="toast-area" role="status">
      {message && <div className="toast">{message}</div>}
    </div>
  );
}
