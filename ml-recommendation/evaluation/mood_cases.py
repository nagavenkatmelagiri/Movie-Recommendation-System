"""
Fixed moods for judging mood search. Every group lists genres of which a good result has at
least one, so [["Romance"], ["Comedy"]] means a film that is both. Do not tune the cases to
the results: add new ones instead.
"""

# The two requests that failed in the project audit
AUDIT_CASES = {
    "heartwarming feel-good comedy": [["Comedy", "Children's", "Animation", "Romance", "Musical"]],
    "charming romantic comedy": [["Romance"], ["Comedy"]],
}

# The buttons in react-frontend/src/components/AiMoodRecommender/AiMoodRecommender.jsx
PRESET_CASES = {
    "mind-bending sci-fi thriller with plot twists": [["Sci-Fi", "Mystery"]],
    "heartwarming feel-good comedy for a relaxed evening": [["Comedy", "Children's", "Animation", "Romance", "Musical"]],
    "classic 90s action adventure or animation": [["Action", "Adventure", "Animation"]],
    "dark psychological crime mystery with suspense": [["Crime", "Mystery", "Thriller", "Film-Noir"]],
    "charming romantic comedy or emotional drama": [["Romance", "Drama"]],
}

OTHER_CASES = {
    "Fast-paced sci-fi heist movie with high stakes": [["Sci-Fi", "Crime", "Action"]],
    "something funny to cheer me up": [["Comedy"]],
    "really scary movie with ghosts": [["Horror"]],
    "a sad story that will make me cry": [["Drama"]],
    "fun cartoon for the kids": [["Animation", "Children's"]],
    "epic battle film about soldiers": [["War"]],
    "cowboys and gunfights": [["Western"]],
    "detective solving a murder": [["Mystery", "Crime", "Film-Noir", "Thriller"]],
    "magical world with dragons": [["Fantasy"]],
    "singing and dancing": [["Musical"]],
    "good romantic movie for date night": [["Romance"]],
    "space aliens": [["Sci-Fi"]],
}

MOOD_CASES = {**AUDIT_CASES, **PRESET_CASES, **OTHER_CASES}


def fits(genres, groups):
    return all(any(genre in genres for genre in group) for group in groups)


def share_that_fits(results, groups):
    """Share of the results with an expected genre, or 0.0 when there are none."""
    return sum(fits(item["genres"], groups) for item in results) / len(results) if results else 0.0
