import React from "react";

export default function Pager({ page, pageCount, onChange, disabled = false }) {
  if (pageCount <= 1) return null;
  return (
    <nav className="catalog-pager" aria-label="Pages">
      <button type="button" className="secondary-glass-btn" disabled={disabled || page <= 1} onClick={() => onChange(page - 1)}>
        ← Previous
      </button>
      <span>
        Page {page} of {pageCount}
      </span>
      <button type="button" className="secondary-glass-btn" disabled={disabled || page >= pageCount} onClick={() => onChange(page + 1)}>
        Next →
      </button>
    </nav>
  );
}
