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

logger = logging.getLogger("ml_service.model")

NEIGHBOURS = 10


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
    text_vectorizer: CountVectorizer
    text_counts: sparse.csc_matrix
    text_document_frequency: np.ndarray
    text_idf: np.ndarray
    text_squared_norms: np.ndarray


_MODEL_LOCK = threading.Lock()
_MODEL_STATE: RecommenderArtifacts | None = None


def _default_dataset_dir() -> Path:
    configured = os.environ.get("ML_DATASET_DIR", "").strip()
    if configured:
        return Path(configured)
    base_dir = Path(__file__).resolve().parents[1]
    return base_dir / "dataset" / "ml-1m"


def _load_artifacts(dataset_dir: Path | None = None) -> RecommenderArtifacts:
    target_dir = dataset_dir or _default_dataset_dir()
    ratings_path = target_dir / "ratings.dat"
    movies_path = target_dir / "movies.dat"

    if not ratings_path.is_file() or not movies_path.is_file():
        raise ModelUnavailableError("Required recommendation dataset artifacts are unavailable.")

    try:
        return _build_artifacts(ratings_path, movies_path)
    except Exception as exc:
        logger.exception("The recommendation dataset could not be processed.")
        raise ModelUnavailableError("Recommendation dataset artifacts could not be processed.") from exc


def _build_artifacts(ratings_path: Path, movies_path: Path) -> RecommenderArtifacts:
    movies = pd.read_csv(
        movies_path,
        sep="::",
        engine="python",
        names=["movieId", "title", "genres"],
        encoding="latin1",
    )
    movies["genres"] = movies["genres"].str.split("|")
    movies["genres_str"] = movies["genres"].str.join(" ")
    movies["releaseYear"] = (
        movies["title"]
        .str.extract(r"\((\d{4})\)\s*$", expand=False)
        .fillna("0")
        .astype(int)
    )
    movie_ids = movies["movieId"].to_numpy()

    # Fields are separated by "::". Splitting on ":" and taking every other column
    # lets pandas use its fast parser, which needs far less memory.
    ratings = pd.read_csv(
        ratings_path,
        sep=":",
        header=None,
        usecols=[0, 2, 4],
        dtype={0: np.int32, 2: np.int32, 4: np.float64},
    )
    ratings.columns = ["userId", "movieId", "rating"]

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

    # Word counts for mood search. The prompt counts as one more document, as it always has,
    # so the number of documents is len(movies) + 1. See _prompt_similarities.
    text_vectorizer = CountVectorizer()
    text_counts = text_vectorizer.fit_transform(movies["title"] + " " + movies["genres_str"]).tocsc()
    document_frequency = np.diff(text_counts.indptr)
    idf = _smooth_idf(document_frequency, len(movies) + 1)

    return RecommenderArtifacts(
        movies=movies,
        movie_ids=movie_ids,
        movie_average_ratings=movie_average_ratings,
        popularity=rating_counts / (rating_counts.max() or 1),
        user_ids=user_ids,
        user_ratings=user_ratings,
        user_norms=np.sqrt(user_ratings.multiply(user_ratings).sum(axis=1)).A1,
        genre_matrix=genre_matrix,
        text_vectorizer=text_vectorizer,
        text_counts=text_counts,
        text_document_frequency=document_frequency,
        text_idf=idf,
        text_squared_norms=text_counts.multiply(text_counts) @ (idf**2),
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


def hybrid_recommend(user_id: int, top_n: int = 10) -> list[dict[str, Any]]:
    """Legacy MovieLens-1M dataset user recommendation by ML-1M userId."""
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


def _smooth_idf(document_frequency: Any, documents: int) -> Any:
    """scikit-learn's default smoothed inverse document frequency."""
    return np.log((1 + documents) / (1 + document_frequency)) + 1


def _prompt_similarities(state: RecommenderArtifacts, query: str) -> np.ndarray:
    """
    TF-IDF cosine similarity between the prompt and every movie. The result equals fitting
    TfidfVectorizer on [prompt] + movies, but only the words in the prompt need updating.
    """
    words, counts = np.unique(state.text_vectorizer.build_analyzer()(query), return_counts=True)
    documents = len(state.movies) + 1
    dots = np.zeros(len(state.movies))
    squared_norms = state.text_squared_norms.copy()
    query_squared_norm = 0.0

    for word, count in zip(words, counts):
        column = state.text_vectorizer.vocabulary_.get(word)
        frequency = 0 if column is None else state.text_document_frequency[column]
        idf = _smooth_idf(frequency + 1, documents)
        query_squared_norm += (count * idf) ** 2
        if column is not None:
            word_counts = state.text_counts[:, [column]].toarray().ravel()
            dots += count * word_counts * idf**2
            squared_norms += word_counts**2 * (idf**2 - state.text_idf[column] ** 2)

    norms = np.sqrt(squared_norms * query_squared_norm)
    return np.divide(dots, norms, out=np.zeros_like(dots), where=dots > 0)


def recommend_by_prompt(prompt: str, top_n: int = 8) -> list[dict[str, Any]]:
    """
    TF-IDF cosine similarity + popularity ranking (non-LLM).
    matchScore is round(tfidf_cosine_similarity * 100) in 0..100 (0 when no textual overlap).
    averageRating is 0.0 when no MovieLens ratings exist for a movie.
    """
    query = str(prompt or "").strip()
    if not query:
        return []

    state = get_model_state()
    similarities = _prompt_similarities(state, query)
    rank_scores = np.round(similarities * 0.75 + state.popularity * 0.25, 12)
    ranked = np.lexsort((state.movie_ids, -rank_scores))[:top_n]

    short_prompt = query[:30] + ("..." if len(query) > 30 else "")
    results = _movie_records(state, ranked)
    for item, similarity in zip(results, similarities[ranked]):
        # Honest matchScore directly from TF-IDF cosine similarity (0..100, 0 when no match)
        item["matchScore"] = max(0, min(100, int(round(float(similarity) * 100))))
        item["rationale"] = (
            f'Matches prompt keywords (TF-IDF): "{short_prompt}"'
            if similarity > 0
            else f'Popularity-ranked fallback (no keyword match for "{short_prompt}")'
        )
    return results
