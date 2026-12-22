"""
Measures recommendation quality on the real MovieLens dataset. Run from ml-recommendation:

    python -m evaluation.quality_check

Personalized recommendations: takes 100 random users with 40 to 150 ratings, hides 20% of the
ratings of each, removes the user from the model, and counts how many of the 10 recommended films
are hidden ones the user rated 4 or 5 (precision@10). The most popular films are the comparison.
The same seed always gives the same result.

Mood search: the share of the top 10 with a genre the mood calls for. The search itself works with
genres, so this shows that the mood is honoured, not that people like the films.
"""
import argparse
from dataclasses import replace

import numpy as np

from evaluation.mood_cases import MOOD_CASES, share_that_fits
from model import recommender

TOP = 10


def check_profiles(state, seed, sample_size):
    rng = np.random.default_rng(seed)
    counts = np.diff(state.user_ratings.indptr)
    rows = rng.choice(np.flatnonzero((counts >= 40) & (counts <= 150)), sample_size, replace=False)
    by_popularity = np.lexsort((state.movie_ids, -state.popularity))
    scores = {"hybrid": [], "popular": []}
    recommended = {"hybrid": set(), "popular": set()}

    for row in rows:
        ratings = state.user_ratings[row]
        movies, values = ratings.indices, ratings.data
        hidden = np.zeros(len(movies), dtype=bool)
        hidden[rng.choice(len(movies), round(len(movies) * 0.2), replace=False)] = True
        liked = set(state.movie_ids[movies[hidden & (values >= 4)]].tolist())
        known = set(movies[~hidden].tolist())

        others = np.arange(len(state.user_ids)) != row
        recommender.set_model_state(replace(
            state, user_ids=state.user_ids[others], user_ratings=state.user_ratings[others],
            user_norms=state.user_norms[others],
        ))
        profile = [
            {"movieId": int(state.movie_ids[movie]), "rating": float(value)}
            for movie, value in zip(movies[~hidden], values[~hidden])
        ]
        results = {
            "hybrid": [item["movieId"] for item in recommender.recommend_for_profile(profile, TOP)],
            "popular": [int(state.movie_ids[m]) for m in by_popularity if m not in known][:TOP],
        }
        for method, ids in results.items():
            scores[method].append(len(liked.intersection(ids)) / TOP)
            recommended[method].update(ids)
    recommender.set_model_state(state)
    return {method: (float(np.mean(scores[method])), len(recommended[method])) for method in scores}


def main():
    parser = argparse.ArgumentParser(description="Measure recommendation quality on the MovieLens dataset.")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--users", type=int, default=100)
    options = parser.parse_args()
    state = recommender.get_model_state()

    print(f"Personalized recommendations ({options.users} users, seed {options.seed})")
    for method, (precision, films) in check_profiles(state, options.seed, options.users).items():
        print(f"  {method:8} precision@{TOP} {precision:.3f}, {films} different films")

    print(f"Mood search (share of the top {TOP} with an expected genre)")
    shares = []
    for prompt, groups in MOOD_CASES.items():
        results = recommender.recommend_by_prompt(prompt, TOP)
        shares.append(share_that_fits(results, groups))
        print(f"  {shares[-1]:4.0%} of {len(results):2}  {prompt}")
    print(f"  {np.mean(shares):4.0%} on average")


if __name__ == "__main__":
    main()
