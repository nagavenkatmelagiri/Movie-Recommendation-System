"""Mood search on a small catalog of real titles, where popular films must not push out fitting ones."""
import re
from pathlib import Path

import pytest

from evaluation.mood_cases import MOOD_CASES, PRESET_CASES, fits, share_that_fits
from model import recommender
from model.moods import MOODS, read_request

# title, genres, number of ratings
CATALOG = [
    ("Star Wars: Episode IV - A New Hope (1977)", "Action|Adventure|Fantasy|Sci-Fi", 40),
    ("Saving Private Ryan (1998)", "Action|Drama|War", 38),
    ("Silence of the Lambs, The (1991)", "Drama|Thriller", 36),
    ("Good Will Hunting (1997)", "Drama", 34),
    ("Few Good Men, A (1992)", "Crime|Drama", 32),
    ("Matrix, The (1999)", "Action|Sci-Fi|Thriller", 30),
    ("Fast Times at Ridgemont High (1982)", "Comedy", 12),
    ("When Harry Met Sally... (1989)", "Comedy|Romance", 10),
    ("Notting Hill (1999)", "Comedy|Romance", 8),
    ("Titanic (1997)", "Drama|Romance", 8),
    ("Toy Story (1995)", "Animation|Children|Comedy", 9),
    ("Mulan (1998)", "Animation|Children", 6),
    ("Shining, The (1980)", "Horror", 9),
    ("Scary Movie (2000)", "Comedy|Horror", 5),
    ("Chinatown (1974)", "Film-Noir|Mystery|Thriller", 7),
    ("Unforgiven (1992)", "Western", 6),
    ("Mary Poppins (1964)", "Children|Comedy|Musical", 6),
    ("Dark Crystal, The (1982)", "Fantasy", 2),
    ("Shakedown (1950)", "Film-Noir", 0),
]


@pytest.fixture(scope="module", autouse=True)
def catalog(tmp_path_factory):
    folder = tmp_path_factory.mktemp("moods")
    movies = [f'{i},"{title}",{genres}\n' for i, (title, genres, _) in enumerate(CATALOG, 1)]
    (folder / "movies.csv").write_text("movieId,title,genres\n" + "".join(movies))
    (folder / "ratings.csv").write_text(
        "userId,movieId,rating\n" + "".join(f"{user},{i},4\n" for i, (_, _, count) in enumerate(CATALOG, 1) for user in range(1, count + 1))
    )
    recommender.set_model_state(recommender._load_artifacts(folder))
    yield
    recommender.reset_model_state()


def titles(prompt, top_n=10):
    return [re.sub(r" \(\d+\)$", "", item["title"]) for item in recommender.recommend_by_prompt(prompt, top_n)]


@pytest.mark.parametrize("prompt", MOOD_CASES)
def test_films_with_a_genre_the_mood_calls_for_come_first(prompt):
    # The catalog has only one or two films for some moods; those must be at the top
    available = sum(fits(genres.split("|"), MOOD_CASES[prompt]) for _, genres, _ in CATALOG)
    assert available
    results = recommender.recommend_by_prompt(prompt, min(3, available))
    assert share_that_fits(results, MOOD_CASES[prompt]) == 1


def test_audit_examples_no_longer_return_popular_films_that_do_not_fit():
    romantic = titles("Charming romantic comedy")
    assert romantic[:2] == ["When Harry Met Sally...", "Notting Hill"]
    gentle = titles("Heartwarming feel-good comedy")
    assert gentle[0] == "Toy Story"
    for unfit in ("Star Wars: Episode IV - A New Hope", "Good Will Hunting", "Few Good Men, A", "Saving Private Ryan"):
        assert unfit not in romantic + gentle


def test_presets_in_the_website_are_the_ones_tested():
    source = Path(__file__).parents[2] / "react-frontend/src/components/AiMoodRecommender/AiMoodRecommender.jsx"
    assert re.findall(r'prompt: "([^"]+)"', source.read_text(encoding="utf8")) == list(PRESET_CASES)


def test_match_score_is_the_share_of_the_request_that_is_met():
    scores = {re.sub(r" \(.*", "", m["title"]): m["matchScore"] for m in recommender.recommend_by_prompt("romantic comedy", 19)}
    assert scores["Notting Hill"] == 100
    assert scores["Titanic"] == scores["Fast Times at Ridgemont High"] == 50
    assert "Matrix, The" not in scores  # nothing asked for: left out, not used as a filler
    # A word nobody understands counts against the score
    assert recommender.recommend_by_prompt("comedy zzzz", 1)[0]["matchScore"] == 50


def test_generic_words_do_not_match_titles():
    assert read_request("something good to watch with friends").terms == []
    results = recommender.recommend_by_prompt("a good fast movie", 5)
    assert [item["matchScore"] for item in results] == [0] * 5
    assert all(item["rationale"].startswith("Popular pick") for item in results)


def test_exclusions_decades_and_titles():
    assert titles("funny but not scary", 19).count("Scary Movie") == 0
    assert "Shining, The" not in titles("nothing scary", 19)
    assert "Scary Movie" in titles("scary comedy", 19)
    assert set(titles("90s romance")) == {"Titanic", "Notting Hill"}
    assert set(titles("1980s movies", 19)) == {
        "Fast Times at Ridgemont High", "When Harry Met Sally...", "Shining, The", "Dark Crystal, The"}
    assert titles("the matrix") == ["Matrix, The"]
    assert titles("Good Will Hunting")[0] == "Good Will Hunting"


@pytest.mark.parametrize("words, decade", [
    ("90s", 1990), ("1920s", 1920), ("20s", 1920), ("2020s", 2020), ("2000s", 2000), ("00s", 2000), ("10s", 2010),
    ("nineties", 1990), ("95s", None), ("2100s", None),
])
def test_decades(words, decade):
    assert read_request(f"{words} comedy").decade == decade


def test_word_list_uses_real_genres():
    genres = {genre for _, names, _ in CATALOG for genre in names.split("|")} | {"Documentary"}
    assert {genre for weights in MOODS.values() for genre in weights} == genres
    assert all(0 < weight <= 1 for weights in MOODS.values() for weight in weights.values())
