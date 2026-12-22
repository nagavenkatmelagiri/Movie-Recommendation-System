import tempfile
import threading
import time
from pathlib import Path
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from api.app import app
from model import recommender


TEST_API_KEY = "test-internal-ml-service-key-12345"


@pytest.fixture(autouse=True)
def reset_state_and_env(monkeypatch):
    recommender.reset_model_state()
    monkeypatch.setenv("ML_SERVICE_API_KEY", TEST_API_KEY)
    yield
    recommender.reset_model_state()


@pytest.fixture
def sample_model_state():
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp_path = Path(tmpdir)
        (tmp_path / "movies.csv").write_text(
            "movieId,title,genres\n"
            "1,Toy Story (1995),Animation|Children|Comedy\n"
            "2,Jumanji (1995),Adventure|Children|Fantasy\n"
            "3,Heat (1995),Action|Crime|Thriller\n"
            "4,Blade Runner (1982),Sci-Fi|Thriller\n"
            "5,Unrated Indie Film (1999),Drama\n"
        )
        (tmp_path / "ratings.csv").write_text("userId,movieId,rating\n1,1,5\n1,2,4\n2,1,5\n2,3,5\n2,4,4\n")
        state = recommender._load_artifacts(dataset_dir=tmp_path)
        recommender.set_model_state(state)
        yield state


@pytest.fixture
def client():
    return TestClient(app)


def _auth_headers(key: str = TEST_API_KEY) -> dict[str, str]:
    return {"X-ML-Service-Key": key}


def test_health_endpoint_does_not_load_model(client):
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}
    assert not recommender.is_model_ready()


def test_ready_endpoint_reflects_model_state_without_exposing_paths(client, sample_model_state):
    recommender.reset_model_state()
    not_ready = client.get("/ready", headers=_auth_headers())
    assert not_ready.status_code == 503
    assert not_ready.json() == {"status": "not_ready", "model_loaded": False}

    recommender.set_model_state(sample_model_state)
    ready = client.get("/ready", headers=_auth_headers())
    assert ready.status_code == 200
    assert ready.json() == {"status": "ready", "model_loaded": True}


def test_missing_server_api_key_config_fails_closed(client, monkeypatch):
    monkeypatch.delenv("ML_SERVICE_API_KEY", raising=False)
    resp = client.get("/recommend/1", headers=_auth_headers())
    assert resp.status_code == 503


def test_missing_or_invalid_service_key_rejected(client, sample_model_state):
    assert client.get("/recommend/1").status_code == 401
    assert client.get("/recommend/1", headers=_auth_headers("wrong-key")).status_code == 401
    assert client.get("/search?q=Toy").status_code == 401
    assert client.post("/ai-recommend", json={"prompt": "sci-fi"}).status_code == 401


def test_valid_recommendation_request(client, sample_model_state):
    resp = client.get("/recommend/1", headers=_auth_headers())
    assert resp.status_code == 200
    data = resp.json()
    assert isinstance(data, list)
    assert len(data) >= 1
    assert {"movieId", "title", "genres", "releaseYear", "averageRating"}.issubset(data[0].keys())
    # User 1 already rated movies 1 and 2, so recommendations should exclude them
    returned_ids = {item["movieId"] for item in data}
    assert 1 not in returned_ids
    assert 2 not in returned_ids


def test_invalid_user_id_rejected(client, sample_model_state):
    assert client.get("/recommend/0", headers=_auth_headers()).status_code == 422
    assert client.get("/recommend/-5", headers=_auth_headers()).status_code == 422
    assert client.get("/recommend/abc", headers=_auth_headers()).status_code == 422


def test_empty_recommendation_output_for_unknown_user(client, sample_model_state):
    resp = client.get("/recommend/999999", headers=_auth_headers())
    assert resp.status_code == 200
    assert resp.json() == []


def test_invalid_model_output_returns_502(client, sample_model_state):
    with patch("api.app.hybrid_recommend", return_value=[{"movieId": -1, "title": "Bad"}]):
        resp = client.get("/recommend/1", headers=_auth_headers())
    assert resp.status_code == 502


def test_model_unavailable_returns_503(client):
    with patch("api.app.get_model_state", side_effect=recommender.ModelUnavailableError("missing")), \
         patch("api.app.hybrid_recommend", side_effect=recommender.ModelUnavailableError("missing")):
        resp = client.get("/recommend/1", headers=_auth_headers())
    assert resp.status_code == 503


def test_search_query_validation_and_results(client, sample_model_state):
    assert client.get("/search", headers=_auth_headers()).status_code == 422
    assert client.get("/search?q=", headers=_auth_headers()).status_code == 422
    assert client.get("/search?q=%20%20%20", headers=_auth_headers()).status_code == 400
    assert client.get(f"/search?q={'a' * 201}", headers=_auth_headers()).status_code == 422
    assert client.get("/search?q=Toy&limit=0", headers=_auth_headers()).status_code == 422

    resp = client.get("/search?q=Sci-Fi", headers=_auth_headers())
    assert resp.status_code == 200
    data = resp.json()
    assert len(data) == 1
    assert data[0]["movieId"] == 4


def test_ai_recommendation_validation_and_results(client, sample_model_state):
    assert client.post("/ai-recommend", json={}, headers=_auth_headers()).status_code == 422
    assert client.post("/ai-recommend", json={"prompt": "   "}, headers=_auth_headers()).status_code == 422
    assert client.post("/ai-recommend", json={"prompt": "x" * 501}, headers=_auth_headers()).status_code == 422
    assert client.post("/ai-recommend", json={"prompt": "thriller", "top_n": 0}, headers=_auth_headers()).status_code == 422

    resp = client.post("/ai-recommend", json={"prompt": "sci-fi thriller", "top_n": 2}, headers=_auth_headers())
    assert resp.status_code == 200
    data = resp.json()
    assert len(data) == 2
    assert "matchScore" in data[0]
    assert "rationale" in data[0]
    assert data[0]["matchScore"] > 0


def test_profile_recommendation_validation_and_exclusions(client, sample_model_state):
    assert client.post("/recommend/profile", json={}, headers=_auth_headers()).status_code == 422
    assert client.post("/recommend/profile", json={"ratings": []}, headers=_auth_headers()).status_code == 422
    assert client.post(
        "/recommend/profile",
        json={"ratings": [{"movieId": 0, "rating": 5.0}]},
        headers=_auth_headers(),
    ).status_code == 422
    assert client.post(
        "/recommend/profile",
        json={"ratings": [{"movieId": 1, "rating": 6.0}]},
        headers=_auth_headers(),
    ).status_code == 422
    assert client.post(
        "/recommend/profile",
        json={"ratings": [{"movieId": True, "rating": 4.0}]},
        headers=_auth_headers(),
    ).status_code == 422

    # Profile liking Toy Story (1) should exclude 1 and recommend unrated matches
    resp1 = client.post(
        "/recommend/profile",
        json={"ratings": [{"movieId": 1, "rating": 5.0}], "top_n": 5},
        headers=_auth_headers(),
    )
    assert resp1.status_code == 200
    data1 = resp1.json()
    assert len(data1) >= 1
    ids1 = [item["movieId"] for item in data1]
    assert 1 not in ids1

    # Different profile liking Heat (3) and Blade Runner (4) excludes 3 and 4
    resp2 = client.post(
        "/recommend/profile",
        json={"ratings": [{"movieId": 3, "rating": 5.0}, {"movieId": 4, "rating": 5.0}], "top_n": 5},
        headers=_auth_headers(),
    )
    assert resp2.status_code == 200
    data2 = resp2.json()
    ids2 = [item["movieId"] for item in data2]
    assert 3 not in ids2
    assert 4 not in ids2
    assert ids1 != ids2


def test_profile_recommendation_model_unavailable_returns_503(client):
    with patch("api.app.recommend_for_profile", side_effect=recommender.ModelUnavailableError("missing")):
        resp = client.post(
            "/recommend/profile",
            json={"ratings": [{"movieId": 1, "rating": 5.0}]},
            headers=_auth_headers(),
        )
    assert resp.status_code == 503


def test_ai_recommend_zero_similarity_and_missing_ratings_integrity(client, sample_model_state):
    # Query with zero textual overlap against all movies
    zero_resp = client.post(
        "/ai-recommend",
        json={"prompt": "zzzzunrelatedtokenxyz", "top_n": 5},
        headers=_auth_headers(),
    )
    assert zero_resp.status_code == 200
    zero_data = zero_resp.json()
    assert len(zero_data) == 5
    for item in zero_data:
        assert item["matchScore"] == 0
        assert item["rationale"].startswith("Popular pick")
        # Movie 5 has no ratings -> must be 0.0, never fabricated 4.2
        if item["movieId"] == 5:
            assert item["averageRating"] == 0.0

    # Consistency: same positive prompt produces identical matchScore across calls
    pos_1 = client.post("/ai-recommend", json={"prompt": "Blade Runner", "top_n": 2}, headers=_auth_headers()).json()
    pos_2 = client.post("/ai-recommend", json={"prompt": "Blade Runner", "top_n": 2}, headers=_auth_headers()).json()
    assert pos_1[0]["movieId"] == 4
    assert pos_1[0]["matchScore"] > 0
    assert pos_1[0]["matchScore"] == pos_2[0]["matchScore"]


def test_model_loads_in_background_at_startup(sample_model_state, monkeypatch):
    recommender.reset_model_state()
    release = threading.Event()

    def slow_load(dataset_dir=None):
        assert release.wait(10)
        return sample_model_state

    monkeypatch.delenv("ML_LOAD_ON_STARTUP", raising=False)
    monkeypatch.setattr(recommender, "_load_artifacts", slow_load)
    with TestClient(app) as started:
        # While loading: alive, honestly not ready, and requests answer at once instead of waiting
        assert started.get("/health").status_code == 200
        ready = started.get("/ready", headers=_auth_headers())
        assert ready.status_code == 503
        assert ready.json() == {"status": "loading", "model_loaded": False}
        for resp in (
            started.post("/recommend/profile", json={"ratings": [{"movieId": 1, "rating": 5}]}, headers=_auth_headers()),
            started.post("/ai-recommend", json={"prompt": "toy"}, headers=_auth_headers()),
            started.get("/search?q=toy", headers=_auth_headers()),
            started.get("/recommend/1", headers=_auth_headers()),
        ):
            assert resp.status_code == 503
            assert resp.headers["X-ML-Model-State"] == "loading"

        release.set()
        deadline = time.monotonic() + 10
        while started.get("/ready", headers=_auth_headers()).status_code != 200 and time.monotonic() < deadline:
            time.sleep(0.01)
        assert started.get("/ready", headers=_auth_headers()).json() == {"status": "ready", "model_loaded": True}


@pytest.mark.parametrize("ratings", [None, "not a ratings file"])
def test_missing_or_damaged_dataset_is_reported_as_unavailable(client, tmp_path, monkeypatch, ratings):
    (tmp_path / "movies.csv").write_text("movieId,title,genres\n1,Toy Story (1995),Comedy\n")
    if ratings:
        (tmp_path / "ratings.csv").write_text(ratings)
    monkeypatch.setenv("ML_DATASET_DIR", str(tmp_path))
    resp = client.get("/search?q=toy", headers=_auth_headers())
    assert resp.status_code == 503
    assert "X-ML-Model-State" not in resp.headers
    assert client.get("/ready", headers=_auth_headers()).json() == {"status": "not_ready", "model_loaded": False}
    assert client.get("/health").status_code == 200


def test_only_the_health_check_works_without_the_key(client):
    for route in app.routes:
        path = route.path.replace("{user_id}", "1")
        for method in route.methods - {"HEAD", "OPTIONS"}:
            expected = 200 if path == "/health" else 401
            assert client.request(method, path).status_code == expected, path
    for path in ("/docs", "/redoc", "/openapi.json"):
        assert client.get(path, headers=_auth_headers()).status_code == 404


def test_catalog_lists_every_movie_of_the_model(client, sample_model_state):
    assert client.get("/catalog").status_code == 401
    resp = client.get("/catalog", headers=_auth_headers())
    assert resp.status_code == 200
    assert [movie["movieId"] for movie in resp.json()] == [1, 2, 3, 4, 5]
    assert resp.json()[0]["genres"] == ["Animation", "Children", "Comedy"]
    assert resp.json()[0]["tmdbId"] is None  # this dataset has no such column


def test_catalog_without_a_model_is_unavailable(client, monkeypatch, tmp_path):
    monkeypatch.setenv("ML_DATASET_DIR", str(tmp_path))
    assert client.get("/catalog", headers=_auth_headers()).status_code == 503
