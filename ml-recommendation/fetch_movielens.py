"""
Builds the dataset of this project from MovieLens 32M: python fetch_movielens.py [FOLDER]

Downloads the official archive (239 MB) from GroupLens, or reads it with --zip, and writes a
selection of about one million ratings that fits free hosting:

- Films with a year in the title and at least MIN_FILM_RATINGS ratings among all 32 million. Of films
  with the same title and year, only the one with more ratings is kept.
- Users who were still rating in 2022 or later, because only they know the newest films, with
  MIN_USER_RATINGS to MAX_USER_RATINGS ratings of those films. They are drawn at random with a fixed
  seed until there are TARGET_RATINGS ratings. All their ratings of those films are kept.

No film or user is picked by hand, and the same archive always gives the same files. The only changes
to the data are that the timestamps, the unused user IDs and "IMAX", which is not a genre, are left out.

The licence allows sharing the data, also changed, under the same conditions, so its text is saved
next to the files. Each film also gets its TMDB ID from links.csv, for posters. The licence forbids commercial use without permission.
"""
import argparse
import csv
import hashlib
import json
import ssl
import tempfile
import urllib.request
import zipfile
from datetime import datetime, timezone
from pathlib import Path

import certifi
import numpy as np
import pandas as pd

URL = "https://files.grouplens.org/datasets/movielens/ml-32m.zip"
# Of the archive whose MD5 is the one GroupLens publishes in ml-32m.zip.md5
SHA256 = "e4a68655d7386b8f95f2f2424b2ff975dfdd15ffd59e0d864a14dca43e99d6ee"
FOLDER = Path(__file__).parent / "dataset" / "movielens-32m-selection"

MIN_FILM_RATINGS = 200
ACTIVE_SINCE = datetime(2022, 1, 1, tzinfo=timezone.utc).timestamp()
MIN_USER_RATINGS = 50
MAX_USER_RATINGS = 500
TARGET_RATINGS = 1_000_000
SEED = 42
CHUNK = 4_000_000


def download(target: Path, url: str = URL) -> None:
    # certifi's list of authorities, because an older Windows does not know the one GroupLens uses
    context = ssl.create_default_context(cafile=certifi.where())
    with urllib.request.urlopen(url, timeout=60, context=context) as response, target.open("wb") as out:
        while block := response.read(1 << 20):
            out.write(block)


def check(path: Path, sha256: str = SHA256) -> None:
    with path.open("rb") as file:
        if hashlib.file_digest(file, "sha256").hexdigest() != sha256:
            raise SystemExit("The file is not the expected MovieLens 32M archive. Nothing was saved.")


def _ratings(archive: zipfile.ZipFile):
    """The ratings in parts, so that the 900 MB never have to fit in memory."""
    types = {"userId": np.int32, "movieId": np.int32, "rating": np.float32, "timestamp": np.int64}
    with archive.open("ml-32m/ratings.csv") as file:
        yield from pd.read_csv(file, dtype=types, chunksize=CHUNK)


def _add_counts(total: np.ndarray, values: np.ndarray) -> np.ndarray:
    counts = np.bincount(values, minlength=len(total))
    counts[:len(total)] += total
    return counts


def select(archive_path: Path, folder: Path) -> dict:
    with zipfile.ZipFile(archive_path) as archive:
        with archive.open("ml-32m/movies.csv") as file:
            films = pd.read_csv(file, keep_default_na=False)
        with archive.open("ml-32m/links.csv") as file:
            links = pd.read_csv(file, usecols=["movieId", "tmdbId"], dtype={"tmdbId": "Int64"})
        films = films.merge(links, on="movieId", how="left")
        licence = archive.read("ml-32m/README.txt")

        film_counts = np.zeros(films["movieId"].max() + 1, dtype=np.int64)
        last_rating = np.zeros(1, dtype=np.int64)
        for part in _ratings(archive):
            film_counts = _add_counts(film_counts, part["movieId"].to_numpy())
            newest = part.groupby("userId")["timestamp"].max()
            if newest.index.max() >= len(last_rating):
                last_rating = np.concatenate([last_rating, np.zeros(newest.index.max() + 1 - len(last_rating), np.int64)])
            last_rating[newest.index] = np.maximum(last_rating[newest.index], newest)

        films["title"] = films["title"].str.strip()
        films["count"] = film_counts[films["movieId"]]
        films = films[(films["count"] >= MIN_FILM_RATINGS) & films["title"].str.contains(r"\(\d{4}\)$")]
        films = films.sort_values(["count", "movieId"], ascending=[False, True]).drop_duplicates("title")
        films = films.sort_values("movieId")
        films["genres"] = films["genres"].map(lambda names: "|".join(g for g in names.split("|") if g != "IMAX"))
        is_chosen_film = np.zeros(len(film_counts), dtype=bool)
        is_chosen_film[films["movieId"]] = True

        user_counts = np.zeros(len(last_rating), dtype=np.int64)
        for part in _ratings(archive):
            chosen = is_chosen_film[part["movieId"].to_numpy()]
            user_counts = _add_counts(user_counts, part["userId"].to_numpy()[chosen])
        suitable = np.flatnonzero(
            (last_rating >= ACTIVE_SINCE) & (user_counts >= MIN_USER_RATINGS) & (user_counts <= MAX_USER_RATINGS)
        )
        users = np.random.default_rng(SEED).permutation(suitable)
        users = users[:np.searchsorted(np.cumsum(user_counts[users]), TARGET_RATINGS) + 1]
        is_chosen_user = np.zeros(len(user_counts), dtype=bool)
        is_chosen_user[users] = True

        ratings = pd.concat(
            part.loc[
                is_chosen_film[part["movieId"].to_numpy()] & is_chosen_user[part["userId"].to_numpy()],
                ["userId", "movieId", "rating"],
            ]
            for part in _ratings(archive)
        )

    years = films["title"].str[-5:-1].astype(int)
    summary = {
        "source": URL,
        "films": len(films),
        "users": len(users),
        "suitable_users": len(suitable),
        "ratings": len(ratings),
        "first_year": int(years.min()),
        "last_year": int(years.max()),
        "films_per_decade": {f"{decade}s": int(n) for decade, n in (years // 10 * 10).value_counts().sort_index().items()},
    }
    folder.mkdir(parents=True, exist_ok=True)
    films[["movieId", "title", "genres", "tmdbId"]].to_csv(
        folder / "movies.csv", index=False, encoding="utf-8", lineterminator="\n", quoting=csv.QUOTE_MINIMAL
    )
    ratings.to_csv(folder / "ratings.csv", index=False, lineterminator="\n")
    (folder / "README.txt").write_bytes(licence)
    (folder / "selection.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("folder", nargs="?", type=Path, default=FOLDER, help="where to save (default: %(default)s)")
    parser.add_argument("--zip", type=Path, help="an ml-32m.zip that is already downloaded")
    options = parser.parse_args()
    with tempfile.TemporaryDirectory() as temporary:
        source = options.zip
        if source is None:
            source = Path(temporary) / "ml-32m.zip"
            print("Downloading 239 MB from GroupLens...", flush=True)
            download(source)
        check(source)
        print(json.dumps(select(source, options.folder), indent=2))
    print(f"Saved in {options.folder}")


if __name__ == "__main__":
    main()
