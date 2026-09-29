import React, { useState } from "react";

const LABELS = {
  1: "1 Star — Disliked it",
  2: "2 Stars — It was ok",
  3: "3 Stars — Good movie",
  4: "4 Stars — Great film!",
  5: "5 Stars — Masterpiece!",
};

export default function StarRating({
  value = 0,
  onChange,
  readOnly = false,
  size = "md",
  showLabel = true,
}) {
  const [hoverRating, setHoverRating] = useState(0);

  const displayRating = hoverRating || value;

  const handleStarClick = (score) => {
    if (!readOnly && onChange) {
      onChange(score);
    }
  };

  return (
    <div className={`star-rating-container star-rating-${size}`}>
      <div className="star-rating-stars">
        {[1, 2, 3, 4, 5].map((star) => {
          const isActive = star <= displayRating;
          const isHovered = hoverRating > 0 && star <= hoverRating;

          return (
            <button
              key={star}
              type="button"
              disabled={readOnly}
              className={`interactive-star-btn ${isActive ? "active" : ""} ${
                isHovered ? "hovered" : ""
              }`}
              onMouseEnter={() => !readOnly && setHoverRating(star)}
              onMouseLeave={() => !readOnly && setHoverRating(0)}
              onClick={() => handleStarClick(star)}
              title={LABELS[star]}
            >
              ★
            </button>
          );
        })}
      </div>
      {showLabel && !readOnly && (
        <span className="star-rating-text-label">
          {displayRating > 0 ? LABELS[displayRating] : "Click stars to rate"}
        </span>
      )}
    </div>
  );
}
