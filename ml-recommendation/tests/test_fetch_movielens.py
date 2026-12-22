"""The selection on a small archive with the layout of ml-32m.zip."""
import zipfile

import pandas as pd
import pytest

import fetch_movielens

OLD, NEW = 1_500_000_000, 1_670_000_000  # 2017 and 2022


@pytest.fixture
def archive(tmp_path, monkeypatch):
    monkeypatch.setattr(fetch_movielens, "MIN_FILM_RATINGS", 5)
    monkeypatch.setattr(fetch_movielens, "MIN_USER_RATINGS", 2)
    monkeypatch.setattr(fetch_movielens, "MAX_USER_RATINGS", 4)
    monkeypatch.setattr(fetch_movielens, "TARGET_RATINGS", 12)
    monkeypatch.setattr(fetch_movielens, "CHUNK", 7)
    movies = [
        (1, "Toy Story (1995)", "Animation|Children"),
        (2, "Dune (2021) ", "Action|Sci-Fi|IMAX"),
        (3, '"Quoted", The (서울) (2019)', "(no genres listed)"),
        (4, "Series Without Year", "Drama"),
        (5, "War of the Worlds (2005)", "Action"),
        (6, "War of the Worlds (2005)", "Sci-Fi"),
        (7, "Hardly Rated (2020)", "Drama"),
        (8, "Fifth (2000)", "Drama"),
        (9, "Sixth (2001)", "Drama"),
    ]
    ratings = []
    for user in range(1, 21):
        # Users 1 to 5 stopped in 2017, and users 6 and 7 rated too few or too many of the films
        films = {6: [1, 4], 7: [1, 2, 3, 6, 8, 9]}.get(user, [1, 2, 3, 4, 6] if user % 2 else [1, 2, 3, 5 if user < 12 else 6])
        ratings += [(user, film, film % 5 + 0.5, OLD if user <= 5 else NEW) for film in films]
    ratings += [(user, film, 3.0, OLD) for user in (30, 31, 32, 33, 34) for film in (5, 6, 8, 9)] + [(8, 7, 3.0, NEW)]
    path = tmp_path / "ml-32m.zip"
    with zipfile.ZipFile(path, "w") as out:
        out.writestr("ml-32m/movies.csv", pd.DataFrame(movies, columns=["movieId", "title", "genres"]).to_csv(index=False))
        out.writestr("ml-32m/ratings.csv", pd.DataFrame(
            sorted(ratings), columns=["userId", "movieId", "rating", "timestamp"]).to_csv(index=False))
        out.writestr("ml-32m/links.csv", "movieId,imdbId,tmdbId\n1,0114709,862\n2,1160419,438631\n3,0000001,\n6,0407304,74\n8,1,9\n")
        out.writestr("ml-32m/README.txt", "The licence")
    return path


def test_the_rules_choose_films_and_users(archive, tmp_path):
    summary = fetch_movielens.select(archive, tmp_path / "out")
    movies = pd.read_csv(tmp_path / "out/movies.csv", keep_default_na=False)
    ratings = pd.read_csv(tmp_path / "out/ratings.csv")

    # No film without a year, with too few ratings, or that is there twice (the one with fewer ratings)
    assert movies["movieId"].tolist() == [1, 2, 3, 6, 8, 9]
    assert movies["title"].tolist()[1:3] == ["Dune (2021)", '"Quoted", The (서울) (2019)']
    assert movies["genres"].tolist()[1:3] == ["Action|Sci-Fi", "(no genres listed)"]
    assert movies["tmdbId"].tolist() == ["862", "438631", "", "74", "9", ""]
    assert set(ratings["movieId"]) <= set(movies["movieId"])
    assert ratings["rating"].isin([0.5, 1.5, 2.5, 3.5, 4.5]).all()
    users = ratings["userId"].unique()
    assert set(users) <= set(range(8, 21))
    assert ratings.groupby("userId").size().between(2, 4).all()
    assert 12 <= len(ratings) < 12 + 4
    assert (summary["films"], summary["users"], summary["ratings"]) == (6, len(users), len(ratings))
    assert (summary["first_year"], summary["last_year"]) == (1995, 2021)
    assert (tmp_path / "out/README.txt").read_text() == "The licence"


def test_the_same_archive_gives_the_same_files(archive, tmp_path):
    for name in ("a", "b"):
        fetch_movielens.select(archive, tmp_path / name)
    for file in ("movies.csv", "ratings.csv", "selection.json"):
        assert (tmp_path / "a" / file).read_bytes() == (tmp_path / "b" / file).read_bytes()


def test_only_the_expected_archive_is_used(archive, tmp_path, monkeypatch):
    monkeypatch.setattr("sys.argv", ["fetch_movielens.py", str(tmp_path / "out"), "--zip", str(archive)])
    with pytest.raises(SystemExit, match="not the expected"):
        fetch_movielens.main()
    assert not (tmp_path / "out").exists()
