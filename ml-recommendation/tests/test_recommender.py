"""Checks the sparse implementation against direct, unoptimised calculations."""
import numpy as np
import pytest
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from model import recommender

GENRES = ["Action", "Comedy", "Drama", "Sci-Fi", "Children", "Film-Noir"]


@pytest.fixture(scope="module")
def dataset(tmp_path_factory):
    folder = tmp_path_factory.mktemp("ml")
    rng = np.random.default_rng(1)
    movies = {
        mid: (f"Film {mid} of the {rng.choice(['Moon', 'Sea', 'War'])} ({1950 + mid % 50})",
              "|".join(rng.choice(GENRES, rng.integers(1, 4), replace=False)))
        for mid in range(3, 243, 3)
    }
    ratings = {
        uid: {int(m): int(rng.integers(1, 11)) / 2 for m in rng.choice(list(movies)[:-5], 25, replace=False)}
        for uid in range(1, 41)
    }
    (folder / "movies.csv").write_text("movieId,title,genres\n" + "".join(f"{m},{t},{g}\n" for m, (t, g) in movies.items()))
    (folder / "ratings.csv").write_text(
        "userId,movieId,rating\n" + "".join(f"{u},{m},{r}\n" for u, given in ratings.items() for m, r in given.items())
    )
    recommender.set_model_state(recommender._load_artifacts(folder))
    yield movies, ratings
    recommender.reset_model_state()


def expected_ids(movies, ratings, profile, top_n, exclude_first):
    ids = list(movies)
    row = lambda given: np.array([given.get(m, 0) for m in ids], dtype=float)
    mine = row(profile)
    sims = {u: float(row(g) @ mine / np.linalg.norm(row(g)) / np.linalg.norm(mine)) for u, g in ratings.items()}
    nearest = sorted((u for u in sims if sims[u] > 0), key=lambda u: (-round(sims[u], 12), u))[:10]
    genres = TfidfVectorizer().fit_transform([movies[m][1].replace("|", " ") for m in ids])
    genre_sims = cosine_similarity(genres)
    cf = {m: sum(sims[u] * ratings[u].get(m, 0) for u in nearest) for m in ids}
    content = {m: sum(genre_sims[ids.index(liked), i] for liked, r in profile.items() if r >= 4) for i, m in enumerate(ids)}
    scaled = [m for m in ids if not (exclude_first and m in profile)]
    cf_max = max(cf[m] for m in scaled) or 1
    content_max = max(content[m] for m in scaled) or 1
    final = {m: round(0.7 * cf[m] / cf_max + 0.3 * content[m] / content_max, 12) for m in ids if m not in profile}
    return sorted((m for m in final if final[m] > 0), key=lambda m: (-final[m], m))[:top_n]


@pytest.mark.parametrize("size", [1, 5, 20, 60])
def test_profile_recommendations_match_direct_calculation(dataset, size):
    movies, ratings = dataset
    rng = np.random.default_rng(size)
    profile = {int(m): int(rng.integers(1, 6)) for m in rng.choice(list(movies), size, replace=False)}
    got = recommender.recommend_for_profile(
        [{"movieId": 999, "rating": 5.0}] + [{"movieId": m, "rating": float(r)} for m, r in profile.items()], top_n=15
    )
    assert [item["movieId"] for item in got] == expected_ids(movies, ratings, profile, 15, exclude_first=True)


def test_legacy_user_recommendations_match_direct_calculation(dataset):
    movies, ratings = dataset
    for uid in (1, 17, 40):
        others = {u: g for u, g in ratings.items() if u != uid}
        got = [item["movieId"] for item in recommender.hybrid_recommend(uid, top_n=10)]
        assert got == expected_ids(movies, others, ratings[uid], 10, exclude_first=False)
    assert recommender.hybrid_recommend(41) == []


def test_mood_search_does_not_refit_the_text_model(dataset, monkeypatch):
    def refuse(*args, **kwargs):
        raise AssertionError("the text model was fitted during a request")

    for vectorizer in (recommender.CountVectorizer, recommender.TfidfVectorizer):
        monkeypatch.setattr(vectorizer, "fit", refuse)
        monkeypatch.setattr(vectorizer, "fit_transform", refuse)
    assert len(recommender.recommend_by_prompt("comedy", 5)) == 5


def test_unusual_movies_are_read_as_they_are(tmp_path):
    (tmp_path / "movies.csv").write_text(
        'movieId,title,genres\n1,"Null, The ""Best"" of 서울 (2023)",(no genres listed)\n2,NaN,Sci-Fi|Children\n', encoding="utf-8"
    )
    (tmp_path / "ratings.csv").write_text("userId,movieId,rating\n7,1,0.5\n7,2,4.5\n8,2,4.0\n")
    state = recommender._load_artifacts(tmp_path)
    assert state.movies["title"].tolist() == ['Null, The "Best" of 서울 (2023)', "NaN"]
    assert state.movies["genres"].tolist() == [[], ["Sci-Fi", "Children"]]
    assert state.movies["releaseYear"].tolist() == [2023, 0]
    assert list(state.genre_flags) == ["Children", "Sci-Fi"]
    assert state.user_ratings.toarray().tolist() == [[0.5, 4.5], [0, 4]]


def test_no_dense_similarity_matrix_is_kept(dataset):
    state = recommender.get_model_state()
    for name, value in vars(state).items():
        assert not (isinstance(value, np.ndarray) and value.ndim > 1), name
