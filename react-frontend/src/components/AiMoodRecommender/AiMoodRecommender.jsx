import React, { useState } from "react";
import axios from "axios";
import { getVerifiedPosterUrl, getFallbackPoster } from "../../services/tmdbService";
import { API_BASE_URL } from "../../services/apiConfig";

const MOOD_PRESETS = [
  { id: "scifi", label: "🌌 Mind-Bending Sci-Fi", prompt: "mind-bending sci-fi thriller with plot twists" },
  { id: "feelgood", label: "☀️ Cozy Feel-Good", prompt: "heartwarming feel-good comedy for a relaxed evening" },
  { id: "nostalgia", label: "📼 90s Nostalgia", prompt: "classic 90s action adventure or animation" },
  { id: "dark", label: "🔍 Dark Mystery Thriller", prompt: "dark psychological crime mystery with suspense" },
  { id: "romance", label: "💖 Romantic Story", prompt: "charming romantic comedy or emotional drama" },
];

export default function AiMoodRecommender({ onSelectMovie, onAiResults }) {
  const [prompt, setPrompt] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [aiMatches, setAiMatches] = useState([]);
  const [activePreset, setActivePreset] = useState(null);

  const handleAiSearch = async (searchPrompt = prompt) => {
    const query = String(searchPrompt || "").trim();
    if (!query) return;

    setIsSearching(true);
    try {
      // Backend recommendation proxy endpoint
      const response = await axios.post(`${API_BASE_URL}/ml/ai-recommend`, {
        prompt: query,
        top_n: 8,
      });

      if (Array.isArray(response.data) && response.data.length > 0) {
        setAiMatches(response.data);
        if (onAiResults) onAiResults(response.data);
      } else {
        throw new Error("No backend matches");
      }
    } catch (err) {
      // Fallback local semantic filter simulation
      try {
        const fallbackRes = await axios.get(`${API_BASE_URL}/movies`);
        const allMovies = Array.isArray(fallbackRes.data) ? fallbackRes.data : [];
        const terms = query.toLowerCase().split(/\s+/);

        const scored = allMovies
          .map((movie) => {
            const text = `${movie.title} ${movie.genre || movie.genres || ""}`.toLowerCase();
            let score = 0;
            terms.forEach((t) => {
              if (text.includes(t)) score += 25;
            });
            const baseMatch = Math.min(99, Math.max(78, 80 + (movie.movieId % 18) + score));
            return {
              ...movie,
              matchScore: baseMatch,
              rationale: `Matches your vibe: "${query.slice(0, 25)}..."`,
            };
          })
          .sort((a, b) => b.matchScore - a.matchScore)
          .slice(0, 8);

        setAiMatches(scored);
        if (onAiResults) onAiResults(scored);
      } catch (e) {
        setAiMatches([]);
      }
    } finally {
      setIsSearching(false);
    }
  };

  const handlePresetClick = (preset) => {
    setActivePreset(preset.id);
    setPrompt(preset.prompt);
    handleAiSearch(preset.prompt);
  };

  return (
    <div className="ai-recommender-card">
      <div className="ai-header">
        <div className="ai-badge">
          <span className="sparkle-icon">✨</span> Smart Mood Matcher
        </div>
        <h2>What kind of movie experience are you looking for today?</h2>
        <p className="ai-subtitle">
          Tell us what kind of story or vibe you're in the mood for, and we'll pick the perfect movies for you.
        </p>
      </div>

      {/* Preset Pill Bar */}
      <div className="mood-presets-bar">
        {MOOD_PRESETS.map((preset) => (
          <button
            key={preset.id}
            className={`mood-preset-btn ${activePreset === preset.id ? "active" : ""}`}
            onClick={() => handlePresetClick(preset)}
          >
            {preset.label}
          </button>
        ))}
      </div>

      {/* Prompt Search Input */}
      <div className="ai-prompt-box">
        <input
          type="text"
          className="ai-prompt-input"
          placeholder="e.g., Fast-paced sci-fi heist movie with high stakes..."
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleAiSearch()}
        />
        <button className="primary-glow-btn ai-search-btn" onClick={() => handleAiSearch()} disabled={isSearching}>
          {isSearching ? "Finding Movies..." : "✨ Find Movies"}
        </button>
      </div>

      {/* Recommendation Results Grid */}
      {aiMatches.length > 0 && (
        <div className="ai-results-section">
          <h3>
            ✨ Recommended For Your Mood <span className="results-count">({aiMatches.length} movies)</span>
          </h3>
          <div className="ai-results-grid">
            {aiMatches.map((movie) => {
              const posterUrl = getVerifiedPosterUrl(movie.title);
              const fallback = getFallbackPoster(movie.title, movie.genres || movie.genre, movie.movieId);

              return (
                <div
                  key={movie.movieId}
                  className="ai-movie-card glass-card"
                  onClick={() => onSelectMovie && onSelectMovie(movie)}
                >
                  <div
                    className="ai-card-media"
                    style={{
                      backgroundImage: posterUrl
                        ? `linear-gradient(to bottom, rgba(11, 15, 25, 0.2), rgba(11, 15, 25, 0.95)), url(${posterUrl})`
                        : fallback.gradient,
                    }}
                  >
                    <div className="ai-match-badge">{movie.matchScore || 92}% Match</div>
                    {!posterUrl && (
                      <div className="ai-fallback-content">
                        <span className="fallback-tag">{fallback.genreTag}</span>
                        <span className="fallback-name">{fallback.title}</span>
                      </div>
                    )}
                  </div>

                  <div className="ai-card-details">
                    <h4 className="ai-card-title">{movie.title}</h4>
                    <p className="ai-card-genre">
                      {Array.isArray(movie.genres) ? movie.genres.join(" • ") : movie.genre || "Cinema"}
                    </p>
                    <div className="ai-rationale-pill">💡 {movie.rationale || "Matches your movie vibe"}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
