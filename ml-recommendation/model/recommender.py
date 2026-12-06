import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity


class ModelUnavailableError(RuntimeError):
    """Raised when required ML dataset artifacts cannot be loaded."""


@dataclass
class RecommenderArtifacts:
    ratings: pd.DataFrame
    movies: pd.DataFrame
    movie_average_ratings: pd.Series
    movie_rating_counts: pd.Series
    user_movie_filled: pd.DataFrame
    user_similarity_df: pd.DataFrame
    genre_similarity: Any


_MODEL_LOCK = threading.Lock()
_MODEL_STATE: RecommenderArtifacts | None = None


def _default_dataset_dir() -> Path:
    base_dir = Path(__file__).resolve().parents[1]
    return base_dir / "dataset" / "ml-1m"


def _load_artifacts(dataset_dir: Path | None = None) -> RecommenderArtifacts:
    target_dir = dataset_dir or _default_dataset_dir()
    ratings_path = target_dir / "ratings.dat"
    movies_path = target_dir / "movies.dat"

    if not ratings_path.is_file() or not movies_path.is_file():
        raise ModelUnavailableError("Required recommendation dataset artifacts are unavailable.")

    ratings = pd.read_csv(
        ratings_path,
        sep="::",
        engine="python",
        names=["userId", "movieId", "rating", "timestamp"],
        encoding="latin1",
    )

    movies = pd.read_csv(
        movies_path,
        sep="::",
        engine="python",
        names=["movieId", "title", "genres"],
        encoding="latin1",
    )

    movies["genres"] = movies["genres"].str.split("|")
    movies["genres_str"] = movies["genres"].apply(lambda x: " ".join(x))
    movies["releaseYear"] = (
        movies["title"]
        .str.extract(r"\((\d{4})\)\s*$", expand=False)
        .fillna("0")
        .astype(int)
    )

    movie_average_ratings = ratings.groupby("movieId")["rating"].mean().round(1)
    movie_rating_counts = ratings.groupby("movieId")["rating"].count()

    # User-based collaborative filtering matrix (loaded once per process)
    user_movie_matrix = ratings.pivot_table(
        index="userId",
        columns="movieId",
        values="rating",
    )
    user_movie_filled = user_movie_matrix.fillna(0)
    user_similarity = cosine_similarity(user_movie_filled)
    user_similarity_df = pd.DataFrame(
        user_similarity,
        index=user_movie_matrix.index,
        columns=user_movie_matrix.index,
    )

    # Content similarity
    tfidf = TfidfVectorizer()
    genre_matrix = tfidf.fit_transform(movies["genres_str"])
    genre_similarity = cosine_similarity(genre_matrix)

    return RecommenderArtifacts(
        ratings=ratings,
        movies=movies,
        movie_average_ratings=movie_average_ratings,
        movie_rating_counts=movie_rating_counts,
        user_movie_filled=user_movie_filled,
        user_similarity_df=user_similarity_df,
        genre_similarity=genre_similarity,
    )


def get_model_state(dataset_dir: Path | None = None) -> RecommenderArtifacts:
    """Return the singleton RecommenderArtifacts, loading it lazily on first use."""
    global _MODEL_STATE
    if _MODEL_STATE is not None:
        return _MODEL_STATE

    with _MODEL_LOCK:
        if _MODEL_STATE is None:
            _MODEL_STATE = _load_artifacts(dataset_dir=dataset_dir)
        return _MODEL_STATE


def is_model_ready() -> bool:
    """Return True only when the recommendation model artifacts are loaded in memory."""
    return _MODEL_STATE is not None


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


def _merge_hybrid_scores(
    cf: pd.DataFrame,
    content: pd.DataFrame,
    excluded_movie_ids: set[int] | pd.Series,
    movies: pd.DataFrame,
    movie_average_ratings: pd.Series,
    top_n: int,
) -> list[dict[str, Any]]:
    hybrid = pd.merge(cf, content, on="movieId", how="outer").fillna(0)
    if hybrid.empty:
        return []

    cf_max = hybrid["cf_score"].max()
    content_max = hybrid["content_score"].max()

    hybrid["cf_score"] = 0 if pd.isna(cf_max) or cf_max == 0 else hybrid["cf_score"] / cf_max
    hybrid["content_score"] = 0 if pd.isna(content_max) or content_max == 0 else hybrid["content_score"] / content_max
    hybrid["final_score"] = 0.7 * hybrid["cf_score"] + 0.3 * hybrid["content_score"]

    hybrid = hybrid[~hybrid["movieId"].isin(excluded_movie_ids)]
    hybrid = hybrid[hybrid["final_score"] > 0]
    if hybrid.empty:
        return []

    hybrid = hybrid.sort_values(["final_score", "movieId"], ascending=[False, True])

    result = pd.merge(
        hybrid.head(top_n),
        movies[["movieId", "title", "genres", "releaseYear"]],
        on="movieId",
    )
    result["averageRating"] = result["movieId"].map(movie_average_ratings).fillna(0.0).round(1)
    return result[["movieId", "title", "genres", "releaseYear", "averageRating"]].to_dict(orient="records")


def hybrid_recommend(user_id: int, top_n: int = 10) -> list[dict[str, Any]]:
    """Legacy MovieLens-1M dataset user recommendation by ML-1M userId."""
    state = get_model_state()
    ratings = state.ratings
    movies = state.movies
    user_similarity_df = state.user_similarity_df
    genre_similarity = state.genre_similarity
    movie_average_ratings = state.movie_average_ratings

    if user_id not in user_similarity_df.index:
        return []

    # Collaborative
    similar_users = user_similarity_df[user_id].sort_values(ascending=False)[1:11]
    similar_user_ids = similar_users.index
    movies_rated = ratings[ratings["userId"].isin(similar_user_ids)]

    movie_scores: dict[int, float] = {}
    for _, row in movies_rated.iterrows():
        movie_id = int(row["movieId"])
        rating = float(row["rating"])
        sim_user = row["userId"]
        similarity = float(user_similarity_df.loc[user_id, sim_user])
        movie_scores[movie_id] = movie_scores.get(movie_id, 0.0) + similarity * rating

    cf = pd.DataFrame(movie_scores.items(), columns=["movieId", "cf_score"])

    # Content
    user_movies = ratings[ratings["userId"] == user_id]
    liked_ids = user_movies[user_movies["rating"] >= 4]["movieId"].values

    content_scores: dict[int, float] = {}
    for movie_id in liked_ids:
        movie_rows = movies[movies["movieId"] == movie_id]
        if movie_rows.empty:
            continue
        idx = movie_rows.index[0]
        for i, score in enumerate(genre_similarity[idx]):
            target_movie_id = int(movies.iloc[i]["movieId"])
            content_scores[target_movie_id] = content_scores.get(target_movie_id, 0.0) + float(score)

    content = pd.DataFrame(content_scores.items(), columns=["movieId", "content_score"])
    rated = ratings[ratings["userId"] == user_id]["movieId"]

    return _merge_hybrid_scores(
        cf=cf,
        content=content,
        excluded_movie_ids=rated,
        movies=movies,
        movie_average_ratings=movie_average_ratings,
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
    ratings = state.ratings
    movies = state.movies
    user_movie_filled = state.user_movie_filled
    genre_similarity = state.genre_similarity
    movie_average_ratings = state.movie_average_ratings

    # Normalize & deduplicate supplied ratings
    profile_map: dict[int, float] = {}
    for item in user_ratings:
        mid = int(item["movieId"])
        score = float(item["rating"])
        profile_map[mid] = score

    if not profile_map:
        return []

    excluded_ids = set(profile_map.keys())

    # 1. Collaborative filtering against ML-1M user_movie_filled
    movie_scores: dict[int, float] = {}
    known_cols = [mid for mid in profile_map if mid in user_movie_filled.columns]
    if known_cols:
        profile_vec = pd.Series(0.0, index=user_movie_filled.columns)
        for mid in known_cols:
            profile_vec[mid] = profile_map[mid]

        sims = cosine_similarity([profile_vec.values], user_movie_filled.values).flatten()
        sim_series = pd.Series(sims, index=user_movie_filled.index)
        top_similar = sim_series[sim_series > 0].sort_values(ascending=False).head(10)

        if not top_similar.empty:
            movies_rated = ratings[ratings["userId"].isin(top_similar.index)]
            for _, row in movies_rated.iterrows():
                mid = int(row["movieId"])
                if mid in excluded_ids:
                    continue
                sim_val = float(top_similar.loc[row["userId"]])
                movie_scores[mid] = movie_scores.get(mid, 0.0) + sim_val * float(row["rating"])

    cf = pd.DataFrame(movie_scores.items(), columns=["movieId", "cf_score"])

    # 2. Content similarity from liked movies (rating >= 4)
    content_scores: dict[int, float] = {}
    liked_ids = [mid for mid, score in profile_map.items() if score >= 4.0]
    for mid in liked_ids:
        movie_rows = movies[movies["movieId"] == mid]
        if movie_rows.empty:
            continue
        idx = movie_rows.index[0]
        for i, score in enumerate(genre_similarity[idx]):
            target_mid = int(movies.iloc[i]["movieId"])
            if target_mid in excluded_ids:
                continue
            content_scores[target_mid] = content_scores.get(target_mid, 0.0) + float(score)

    content = pd.DataFrame(content_scores.items(), columns=["movieId", "content_score"])

    return _merge_hybrid_scores(
        cf=cf,
        content=content,
        excluded_movie_ids=excluded_ids,
        movies=movies,
        movie_average_ratings=movie_average_ratings,
        top_n=top_n,
    )


def search_movies(query: str, limit: int = 30) -> list[dict[str, Any]]:
    normalized_query = str(query or "").strip().lower()
    if not normalized_query:
        return []

    state = get_model_state()
    movies = state.movies
    movie_average_ratings = state.movie_average_ratings

    title_match = movies["title"].str.lower().str.contains(normalized_query, na=False, regex=False)
    genre_match = movies["genres_str"].str.lower().str.contains(normalized_query, na=False, regex=False)

    results = movies[title_match | genre_match][["movieId", "title", "genres", "releaseYear"]].head(limit).copy()
    results["averageRating"] = results["movieId"].map(movie_average_ratings).fillna(0.0).round(1)
    return results.to_dict(orient="records")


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
    movies = state.movies
    movie_rating_counts = state.movie_rating_counts
    movie_average_ratings = state.movie_average_ratings

    corpus = [query] + (movies["title"] + " " + movies["genres_str"]).tolist()
    vectorizer = TfidfVectorizer()
    tfidf_matrix = vectorizer.fit_transform(corpus)

    similarities = cosine_similarity(tfidf_matrix[0:1], tfidf_matrix[1:]).flatten()

    df = movies.copy()
    df["raw_sim"] = similarities
    df["rating_count"] = df["movieId"].map(movie_rating_counts).fillna(0)

    max_count = df["rating_count"].max() or 1
    df["pop_norm"] = df["rating_count"] / max_count
    df["final_rank_score"] = df["raw_sim"] * 0.75 + df["pop_norm"] * 0.25

    scored_df = df.sort_values(by=["final_rank_score", "movieId"], ascending=[False, True]).head(top_n).copy()

    # Honest matchScore directly from TF-IDF cosine similarity (0..100, 0 when no match)
    scored_df["matchScore"] = scored_df["raw_sim"].apply(
        lambda s: max(0, min(100, int(round(float(s) * 100))))
    )

    short_prompt = query[:30] + ("..." if len(query) > 30 else "")
    scored_df["rationale"] = scored_df["raw_sim"].apply(
        lambda s: (
            f'Matches prompt keywords (TF-IDF): "{short_prompt}"'
            if float(s) > 0.0
            else f'Popularity-ranked fallback (no keyword match for "{short_prompt}")'
        )
    )
    scored_df["averageRating"] = scored_df["movieId"].map(movie_average_ratings).fillna(0.0).round(1)

    return scored_df[["movieId", "title", "genres", "releaseYear", "averageRating", "matchScore", "rationale"]].to_dict(
        orient="records"
    )
