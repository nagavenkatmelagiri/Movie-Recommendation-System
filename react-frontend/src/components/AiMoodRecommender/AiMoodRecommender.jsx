import React, { useState } from "react";
import { extractApiErrorMessage } from "../../services/apiConfig";
import { formatMatchBadge } from "../../services/displayHelpers";
import { getAiRecommendations } from "../../services/recommendationService";
import MovieCard from "../Common/MovieCard";

const MOOD_PRESETS = [
  { id: "scifi", label: "Mind-bending sci-fi", prompt: "mind-bending sci-fi thriller with plot twists" },
  { id: "feelgood", label: "Cosy and feel-good", prompt: "heartwarming feel-good comedy for a relaxed evening" },
  { id: "nostalgia", label: "90s nostalgia", prompt: "classic 90s action adventure or animation" },
  { id: "dark", label: "Dark mystery", prompt: "dark psychological crime mystery with suspense" },
  { id: "romance", label: "Romance", prompt: "charming romantic comedy or emotional drama" },
];

export default function AiMoodRecommender({ onSelectMovie }) {
  const [prompt, setPrompt] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [aiMatches, setAiMatches] = useState([]);
  const [aiError, setAiError] = useState("");
  const [activePreset, setActivePreset] = useState(null);

  const search = async (text) => {
    const query = text.trim();
    if (!query) return;
    setIsSearching(true);
    setAiError("");
    try {
      setAiMatches(await getAiRecommendations(query, 8));
    } catch (err) {
      setAiMatches([]);
      setAiError(extractApiErrorMessage(err, "Recommendation service is currently unavailable."));
    } finally {
      setIsSearching(false);
    }
  };

  const choosePreset = (preset) => {
    setActivePreset(preset.id);
    setPrompt(preset.prompt);
    search(preset.prompt);
  };

  return (
    <div className="mood">
      <h2 id="mood-title">What are you in the mood for?</h2>
      <form
        className="mood-form"
        onSubmit={(e) => {
          e.preventDefault();
          search(prompt);
        }}
      >
        <input
          type="text"
          className="input"
          aria-labelledby="mood-title"
          placeholder="e.g., Fast-paced sci-fi heist movie with high stakes..."
          value={prompt}
          onChange={(e) => {
            setPrompt(e.target.value);
            setActivePreset(null);
          }}
        />
        <button type="submit" className="btn btn-primary" disabled={isSearching}>
          {isSearching ? "Finding Movies..." : "Find Movies"}
        </button>
      </form>
      <div className="chips">
        {MOOD_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className="chip"
            aria-pressed={activePreset === preset.id}
            onClick={() => choosePreset(preset)}
          >
            {preset.label}
          </button>
        ))}
      </div>

      {aiMatches.length > 0 && (
        <div className="mood-results">
          <h3>
            {aiMatches.every((movie) => movie.matchScore === 0)
              ? "No film matched your request. Popular picks instead"
              : "Films for your mood"}
          </h3>
          <div className="movie-grid ai-results-grid">
            {aiMatches.map((movie) => (
              <MovieCard
                key={movie.movieId}
                movie={movie}
                className="ai-movie-card"
                onOpen={onSelectMovie}
                badge={<span className="card-badge ai-match-badge">{formatMatchBadge(movie)}</span>}
              >
                {movie.rationale && (
                  <p className="card-note">{movie.rationale.replace(/^Matches prompt keywords \(TF-IDF\):/, "Matches")}</p>
                )}
              </MovieCard>
            ))}
          </div>
        </div>
      )}
      {aiError && (
        <p className="notice notice-error" role="alert">
          {aiError}
        </p>
      )}
    </div>
  );
}
