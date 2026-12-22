import logging
import os
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from scipy import sparse
from sklearn.feature_extraction.text import CountVectorizer, TfidfVectorizer

from model.moods import GENERIC_WORDS, MoodRequest, read_request, words_of

logger = logging.getLogger("ml_service.model")

NEIGHBOURS = 10
NO_GENRES = "(no genres listed)"


class ModelUnavailableError(RuntimeError):
    """Raised when required ML dataset artifacts cannot be loaded."""


class ModelLoadingError(RuntimeError):
    """Raised while another thread is still loading the model. Worth retrying shortly."""


@dataclass
class RecommenderArtifacts:
    # Every matrix below uses the row order of `movies` for its movie axis.
    movies: pd.DataFrame
    movie_ids: np.ndarray
    movie_average_ratings: pd.Series
    popularity: np.ndarray
    user_ids: np.ndarray
    user_ratings: sparse.csr_matrix
    user_norms: np.ndarray
    genre_matrix: sparse.csr_matrix
    genre_flags: dict[str, np.ndarray]
    title_vectorizer: CountVectorizer
    title_words: sparse.csc_matrix


_MODEL_LOCK = threading.Lock()
_MODEL_STATE: RecommenderArtifacts | None = None


def _default_dataset_dir() -> Path:
    configured = os.environ.get("ML_DATASET_DIR", "").strip()
    if configured:
        return Path(configured)
    base_dir = Path(__file__).resolve().parents[1]
    return base_dir / "dataset" / "movielens-32m-selection"


def _load_artifacts(dataset_dir: Path | None = None) -> RecommenderArtifacts:
    target_dir = dataset_dir or _default_dataset_dir()
    ratings_path = target_dir / "ratings.csv"
    movies_path = target_dir / "movies.csv"

    if not ratings_path.is_file() or not movies_path.is_file():
        raise ModelUnavailableError("Required recommendation dataset artifacts are unavailable.")

    try:
        return _build_artifacts(ratings_path, movies_path)
    except Exception as exc:
        logger.exception("The recommendation dataset could not be processed.")
        raise ModelUnavailableError("Recommendation dataset artifacts could not be processed.") from exc


def _build_artifacts(ratings_path: Path, movies_path: Path) -> RecommenderArtifacts:
    # keep_default_na: a film may be called "Null" or "NaN"
    movies = pd.read_csv(movies_path, usecols=lambda name: name in {"movieId", "title", "genres", "tmdbId"}, keep_default_na=False)
    tmdb_ids = movies["tmdbId"] if "tmdbId" in movies else pd.Series(0, index=movies.index)
    movies["tmdbId"] = pd.to_numeric(tmdb_ids, errors="coerce").fillna(0).astype(np.int32)
    movies["genres"] = movies["genres"].map(lambda names: [g for g in names.split("|") if g and g != NO_GENRES])
    movies["genres_str"] = movies["genres"].str.join(" ")
    movies["releaseYear"] = (
        movies["title"]
        .str.extract(r"\((\d{4})\)\s*$", expand=False)
        .fillna("0")
        .astype(int)
    )
    movie_ids = movies["movieId"].to_numpy()

    ratings = pd.read_csv(
        ratings_path,
        usecols=["userId", "movieId", "rating"],
        dtype={"userId": np.int32, "movieId": np.int32, "rating": np.float64},
    )

    by_movie = ratings.groupby("movieId")["rating"]
    movie_average_ratings = by_movie.mean().round(1)
    rating_counts = movies["movieId"].map(by_movie.count()).fillna(0).to_numpy(dtype=float)

    # One row per MovieLens user, one column per movie; only real ratings are stored.
    columns = pd.Index(movie_ids).get_indexer(ratings["movieId"])
    known = columns >= 0
    user_ids, rows = np.unique(ratings["userId"].to_numpy()[known], return_inverse=True)
    user_ratings = sparse.csr_matrix(
        (ratings["rating"].to_numpy()[known], (rows, columns[known])),
        shape=(len(user_ids), len(movie_ids)),
    )

    # Rows are L2-normalised, so a dot product is a cosine similarity.
    genre_matrix = TfidfVectorizer().fit_transform(movies["genres_str"])

    # Mood search looks up genres and title words
    genre_flags = {
        genre: movies["genres"].map(lambda genres: genre in genres).to_numpy(dtype=float)
        for genre in sorted({genre for genres in movies["genres"] for genre in genres})
    }
    title_vectorizer = CountVectorizer(analyzer=words_of, binary=True)
    title_words = title_vectorizer.fit_transform(movies["title"]).tocsc()

    return RecommenderArtifacts(
        movies=movies,
        movie_ids=movie_ids,
        movie_average_ratings=movie_average_ratings,
        popularity=rating_counts / (rating_counts.max() or 1),
        user_ids=user_ids,
        user_ratings=user_ratings,
        user_norms=np.sqrt(user_ratings.multiply(user_ratings).sum(axis=1)).A1,
        genre_matrix=genre_matrix,
        genre_flags=genre_flags,
        title_vectorizer=title_vectorizer,
        title_words=title_words,
    )


def get_model_state(dataset_dir: Path | None = None) -> RecommenderArtifacts:
    """
    Return the singleton RecommenderArtifacts, loading it on first use.
    Raises ModelLoadingError instead of waiting when another thread is loading it.
    """
    global _MODEL_STATE
    if _MODEL_STATE is not None:
        return _MODEL_STATE

    if not _MODEL_LOCK.acquire(blocking=False):
        raise ModelLoadingError("The recommendation model is still loading.")
    try:
        if _MODEL_STATE is None:
            _MODEL_STATE = _load_artifacts(dataset_dir=dataset_dir)
        return _MODEL_STATE
    finally:
        _MODEL_LOCK.release()


def is_model_ready() -> bool:
    """Return True only when the recommendation model artifacts are loaded in memory."""
    return _MODEL_STATE is not None


def is_model_loading() -> bool:
    return _MODEL_STATE is None and _MODEL_LOCK.locked()


def reset_model_state() -> None:
    """Clear the cached singleton state (intended for testing)."""
    global _MODEL_STATE
    with _MODEL_LOCK:
        _MODEL_STATE = None


def set_model_state(state: RecommenderArtifacts | None) -> None:
    """Inject a pre-built RecommenderArtifacts instance (intended for testing)."""
    global _MODEL_STATE
    with _MODEL_LOCK:
        _MODEL_STATE = state


def _user_similarities(state: RecommenderArtifacts, profile: np.ndarray) -> np.ndarray:
    """Cosine similarity between one rating profile and every MovieLens user."""
    norms = state.user_norms * np.linalg.norm(profile)
    dots = state.user_ratings @ profile
    # Rounding makes equal similarities compare equal, so ties go to the lowest user ID.
    return np.round(np.divide(dots, norms, out=np.zeros_like(dots), where=norms > 0), 12)


def _collaborative_scores(state: RecommenderArtifacts, similarities: np.ndarray) -> np.ndarray:
    """Similarity-weighted sum of the ratings given by the most similar users."""
    nearest = np.argsort(-similarities, kind="stable")[:NEIGHBOURS]
    nearest = nearest[similarities[nearest] > 0]
    return state.user_ratings[nearest].T @ similarities[nearest]


def _content_scores(state: RecommenderArtifacts, liked: np.ndarray) -> np.ndarray:
    """Sum of each movie's genre similarity to every liked movie."""
    liked_genres = state.genre_matrix[liked].sum(axis=0).A1
    return state.genre_matrix @ liked_genres


def _rank_hybrid(
    state: RecommenderArtifacts,
    cf: np.ndarray,
    content: np.ndarray,
    excluded: np.ndarray,
    top_n: int,
) -> list[dict[str, Any]]:
    final = 0.7 * cf / (cf.max(initial=0) or 1) + 0.3 * content / (content.max(initial=0) or 1)
    final = np.round(final, 12)
    final[excluded] = 0

    ranked = np.lexsort((state.movie_ids, -final))[:top_n]
    return _movie_records(state, ranked[final[ranked] > 0])


def _movie_records(state: RecommenderArtifacts, positions: Any) -> list[dict[str, Any]]:
    result = state.movies.iloc[positions][["movieId", "title", "genres", "releaseYear"]].copy()
    result["averageRating"] = result["movieId"].map(state.movie_average_ratings).fillna(0.0).round(1)
    return result.to_dict(orient="records")


def all_movies() -> list[dict[str, Any]]:
    """Every movie that can be recommended. Django can fill its catalog from this."""
    state = get_model_state()
    records = _movie_records(state, np.arange(len(state.movie_ids)))
    for record, tmdb_id in zip(records, state.movies["tmdbId"].tolist()):
        record["tmdbId"] = tmdb_id or None
    return records


def hybrid_recommend(user_id: int, top_n: int = 10) -> list[dict[str, Any]]:
    """Recommendations for a user of the MovieLens dataset (not an application user)."""
    state = get_model_state()
    row = int(np.searchsorted(state.user_ids, user_id))
    if row == len(state.user_ids) or state.user_ids[row] != user_id:
        return []

    profile = state.user_ratings[row].toarray().ravel()
    similarities = _user_similarities(state, profile)
    similarities[row] = 0  # a user is not their own neighbour

    return _rank_hybrid(
        state,
        cf=_collaborative_scores(state, similarities),
        content=_content_scores(state, np.flatnonzero(profile >= 4)),
        excluded=np.flatnonzero(profile),
        top_n=top_n,
    )


def recommend_for_profile(user_ratings: list[dict[str, Any]], top_n: int = 10) -> list[dict[str, Any]]:
    """
    Compute personalized hybrid recommendations from an application user's
    explicit MovieLens-linked rating history: [{"movieId": int, "rating": float}, ...].
    """
    if not user_ratings:
        return []

    state = get_model_state()

    # The last rating wins if a movie is supplied twice; unknown movies are ignored
    supplied = {int(item["movieId"]): float(item["rating"]) for item in user_ratings}
    positions = pd.Index(state.movie_ids).get_indexer(list(supplied))
    known = positions >= 0
    rated = positions[known]
    profile = np.zeros(len(state.movie_ids))
    profile[rated] = np.array(list(supplied.values()))[known]

    cf = _collaborative_scores(state, _user_similarities(state, profile))
    content = _content_scores(state, np.flatnonzero(profile >= 4))
    # Rated movies are left out before the scores are scaled to their maximum
    cf[rated] = 0
    content[rated] = 0
    return _rank_hybrid(state, cf=cf, content=content, excluded=rated, top_n=top_n)


def search_movies(query: str, limit: int = 30) -> list[dict[str, Any]]:
    normalized_query = str(query or "").strip().lower()
    if not normalized_query:
        return []

    state = get_model_state()
    movies = state.movies

    title_match = movies["title"].str.lower().str.contains(normalized_query, na=False, regex=False)
    genre_match = movies["genres_str"].str.lower().str.contains(normalized_query, na=False, regex=False)

    return _movie_records(state, np.flatnonzero(title_match | genre_match)[:limit])


def _title_has(state: RecommenderArtifacts, word: str) -> np.ndarray:
    """1.0 for each movie with the word, or its plural or singular, in the title."""
    found = np.zeros(len(state.movies))
    for form in {word, f"{word}s", word[:-1] if len(word) > 3 and word.endswith("s") else word}:
        column = state.title_vectorizer.vocabulary_.get(form)
        if column is not None:
            found = np.maximum(found, state.title_words[:, [column]].toarray().ravel())
    return found


def _mood_matches(state: RecommenderArtifacts, request: MoodRequest) -> np.ndarray:
    """
    How much of the request each movie satisfies, from 0 to 1: the average over its meaningful
    words. A word is satisfied by a genre it stands for, or by appearing in the title.
    """
    matches = np.zeros(len(state.movies))
    if not request.terms and request.decade is not None:
        matches += 1  # "90s movies": the decade below is the whole request
    for term, genres in request.terms:
        satisfied = np.zeros(len(state.movies))
        for genre, weight in (genres or {}).items():
            satisfied = np.maximum(satisfied, weight * state.genre_flags.get(genre, 0))
        if genres is None:
            satisfied = _title_has(state, term)
        matches += satisfied / len(request.terms)

    # A title word alone does not make a film fit the mood that was asked for
    wanted = {genre for _, genres in request.terms for genre in genres or {}}
    if wanted:
        matches *= np.maximum.reduce([state.genre_flags.get(g, np.zeros(len(matches))) for g in sorted(wanted)])
    for genre in request.spoilers:
        matches *= 1 - 0.5 * state.genre_flags.get(genre, 0)
    matches *= _wanted_only(state, request)
    if request.decade is not None:
        years = state.movies["releaseYear"].to_numpy()
        matches *= (years >= request.decade) & (years < request.decade + 10)
    return matches


def _wanted_only(state: RecommenderArtifacts, request: MoodRequest) -> np.ndarray:
    """0.0 for each movie with a genre the request rules out ("not scary"), otherwise 1.0."""
    keep = np.ones(len(state.movies))
    for genre in request.unwanted:
        keep *= 1 - state.genre_flags.get(genre, 0)
    return keep


def _title_matches(state: RecommenderArtifacts, prompt: str) -> np.ndarray:
    """1.0 for each movie whose title contains the whole request, such as "star wars"."""
    words = words_of(prompt)
    phrase = f" {' '.join(words)} "
    if len(words) < 2 or GENERIC_WORDS.issuperset(words):
        return np.zeros(len(state.movies))
    return np.array([phrase in f" {' '.join(words_of(title))} " for title in state.movies["title"]], dtype=float)


def recommend_by_prompt(prompt: str, top_n: int = 8) -> list[dict[str, Any]]:
    """
    Movies for a mood, from the word list in model/moods.py (no language model).
    matchScore (0..100) is the share of the request that the movie satisfies. Movies that
    satisfy none of it are left out, so there may be fewer than top_n. Only when no movie
    matches at all are popular movies returned, labelled as such with matchScore 0.
    """
    query = str(prompt or "").strip()
    if not query:
        return []

    state = get_model_state()
    request = read_request(query)
    matches = np.maximum(_mood_matches(state, request), _title_matches(state, query))
    matched = bool(matches.any())

    # Popularity orders movies that fit about equally well
    rank_scores = np.round(matches * 0.85 + np.sqrt(state.popularity) * 0.15, 12)
    ranked = np.lexsort((state.movie_ids, -rank_scores))
    allowed = matches if matched else _wanted_only(state, request)
    ranked = ranked[allowed[ranked] > 0][:top_n]

    short_prompt = query[:30] + ("..." if len(query) > 30 else "")
    results = _movie_records(state, ranked)
    for item, match in zip(results, matches[ranked]):
        item["matchScore"] = max(1, int(round(float(match) * 100))) if matched else 0
        item["rationale"] = (
            _reasons(item, request) if matched else f'Popular pick: no movie matched "{short_prompt}"'
        )
    return results


def _reasons(item: dict[str, Any], request: MoodRequest) -> str:
    title = set(words_of(item["title"]))
    genres = [g for g in item["genres"] if any(g in (wanted or {}) for _, wanted in request.terms)]
    words = [t for t, wanted in request.terms if wanted is None and title & {t, f"{t}s", t.removesuffix("s")}]
    parts = []
    if genres:
        parts.append(f"Fits your mood: {', '.join(genres)}")
    if words:
        parts.append(f"Title has: {', '.join(words)}")
    if request.decade is not None:
        parts.append(f"From the {request.decade}s")
    return ". ".join(parts) or "Title matches your search"
