import React, { useState } from "react";

const LABELS = {
  1: "1 Star — Disliked it",
  2: "2 Stars — It was ok",
  3: "3 Stars — Good movie",
  4: "4 Stars — Great film!",
  5: "5 Stars — Masterpiece!",
};

export default function StarRating({ value = 0, onChange }) {
  const [hovered, setHovered] = useState(0);
  const shown = hovered || value;

  return (
    <div className="star-rating">
      <div onMouseLeave={() => setHovered(0)}>
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            className={star <= shown ? "active" : undefined}
            aria-pressed={star === value}
            onMouseEnter={() => setHovered(star)}
            onClick={() => onChange(star)}
            aria-label={LABELS[star]}
            title={LABELS[star]}
          >
            ★
          </button>
        ))}
      </div>
      <span>{LABELS[shown] || "Choose 1 to 5 stars"}</span>
    </div>
  );
}
