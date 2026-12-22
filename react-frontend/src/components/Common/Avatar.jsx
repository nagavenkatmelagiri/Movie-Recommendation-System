import React from "react";

export default function Avatar({ name }) {
  return (
    <span className="avatar" aria-hidden="true">
      {(name || "?").charAt(0).toUpperCase()}
    </span>
  );
}
