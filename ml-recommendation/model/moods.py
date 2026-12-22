"""
What the words of a mood request mean in terms of the MovieLens genres.

This is a plain word list, not a language model. To teach mood search a new word, add it to
MOODS with a weight per genre: 1 is a full match, less is a weaker one. Phrases are written
with spaces; hyphens in a request count as spaces ("feel-good" is "feel good").
"""
import re
from dataclasses import dataclass, field

_GENRE_GROUPS = [
    # The genres themselves, under the names people use
    ("action", {"Action": 1}),
    ("adventure adventures adventurous", {"Adventure": 1}),
    ("animation animated anime cartoon cartoons", {"Animation": 1}),
    ("children child kid kids family|family friendly", {"Children": 1, "Animation": 0.8}),
    ("comedy comedies comedic", {"Comedy": 1}),
    ("crime crimes criminal criminals", {"Crime": 1}),
    ("documentary documentaries|true story|real life", {"Documentary": 1}),
    ("drama dramas dramatic", {"Drama": 1}),
    ("fantasy fantasies magic magical fairytale fairytales wizard wizards dragon dragons|fairy tale", {"Fantasy": 1}),
    ("noir|film noir", {"Film-Noir": 1}),
    ("horror", {"Horror": 1}),
    ("musical musicals singing dancing songs broadway", {"Musical": 1}),
    ("mystery mysteries mysterious whodunit", {"Mystery": 1}),
    ("romance romances romantic love lovers|love story|date night", {"Romance": 1}),
    ("scifi|sci fi|science fiction", {"Sci-Fi": 1}),
    ("thriller thrillers thrilling", {"Thriller": 1}),
    ("war wars wartime soldier soldiers military battle battles battlefield", {"War": 1}),
    ("western westerns cowboy cowboys gunfight gunfights gunslinger|wild west", {"Western": 1}),
    # Moods
    ("funny hilarious humor humour laugh laughs laughing silly witty goofy|laugh out loud", {"Comedy": 1}),
    ("romcom romcoms|rom com", {"Romance": 1, "Comedy": 1}),
    ("charming", {"Romance": 1, "Comedy": 0.8}),
    ("heartwarming cozy cosy uplifting wholesome sweet|heart warming",
     {"Children": 1, "Animation": 1, "Romance": 0.9, "Musical": 0.8, "Comedy": 0.6}),
    ("feelgood cheerful happy joyful lighthearted fun|feel good|light hearted|cheer me up",
     {"Comedy": 1, "Musical": 0.8, "Animation": 0.8, "Children": 0.8, "Romance": 0.6}),
    ("sad emotional moving touching tearjerker cry crying tragic heartbreaking|tear jerker", {"Drama": 1, "Romance": 0.4}),
    ("scary creepy spooky terrifying frightening haunted ghost ghosts zombie zombies vampire vampires monster monsters slasher",
     {"Horror": 1}),
    ("dark gritty", {"Film-Noir": 1, "Crime": 0.9, "Thriller": 0.9, "Horror": 0.6, "Mystery": 0.6}),
    ("suspense suspenseful tense gripping|edge of my seat|edge of your seat", {"Thriller": 1, "Mystery": 0.8}),
    ("psychological", {"Thriller": 1, "Mystery": 0.8}),
    ("mindbending|mind bending|plot twist|plot twists", {"Mystery": 1, "Sci-Fi": 0.8, "Thriller": 0.8}),
    ("detective detectives murder murders", {"Mystery": 1, "Crime": 0.9, "Film-Noir": 0.9, "Thriller": 0.6}),
    ("heist heists robbery gangster gangsters mafia mob", {"Crime": 1}),
    ("space alien aliens robot robots futuristic future spaceship|time travel|outer space", {"Sci-Fi": 1}),
    ("exciting explosive explosions chase|fast paced|high stakes", {"Action": 1, "Thriller": 0.7, "Adventure": 0.7}),
    ("epic", {"Adventure": 1, "Action": 0.8, "War": 0.8}),
]

# Genres that spoil a mood, so films with them come later
_SPOILERS = {"Horror", "Thriller", "Crime", "War", "Film-Noir"}
_GENTLE_WORDS = {
    "heartwarming", "heart warming", "cozy", "cosy", "uplifting", "wholesome", "sweet", "feelgood", "feel good",
    "cheerful", "happy", "joyful", "lighthearted", "light hearted", "cheer me up", "children", "child", "kid",
    "kids", "family", "family friendly",
}

# Words that say nothing about the film. They never match titles.
GENERIC_WORDS = frozenset(
    """
    a about after all also an and any are as at be been but by can classic could do else evening ever feel
    feeling film films find for friday friend friends from get give good great have high i if in into is it
    just let like long looking low make makes maybe me mood more most movie movies my nice night of old on one
    or our out perfect picture please popular put really recommend relax relaxed relaxing saturday see show
    some someone something stakes story stories suggest sunday tale tales than that the their them then there
    these they thing things this to today tonight too top tv two up us very want watch watching way we
    weekend what when which who will with world would year years you your best better bad big new fast paced
    lots lot full kind sort type time s t bit little part
    """.split()
)
_NEGATIONS = {"no", "not", "without", "never", "nothing", "isn", "don", "avoid"}
_DECADES = {
    "twenties": 1920, "thirties": 1930, "forties": 1940, "fifties": 1950, "sixties": 1960, "seventies": 1970,
    "eighties": 1980, "nineties": 1990,
}

MOODS: dict[str, dict[str, float]] = {}
for _names, _genres in _GENRE_GROUPS:
    _single, *_phrases = _names.split("|")
    for _name in [*_single.split(), *_phrases]:
        MOODS[_name] = _genres

_LONGEST_PHRASE = max(len(name.split()) for name in MOODS)


@dataclass
class MoodRequest:
    # One entry per meaningful word: its genre weights, or None if only a title can match it
    terms: list[tuple[str, dict[str, float] | None]] = field(default_factory=list)
    spoilers: set[str] = field(default_factory=set)
    unwanted: set[str] = field(default_factory=set)
    decade: int | None = None


def words_of(text: str) -> list[str]:
    return re.findall(r"[^\W_]+", text.lower().replace("'s", ""))


def _decade_of(word: str) -> int | None:
    if word in _DECADES:
        return _DECADES[word]
    match = re.fullmatch(r"(19|20)?(\d0)s", word)
    if not match:
        return None
    # "90s" is 1990 and "10s" is 2010
    century = int(match[1] or (19 if match[2] >= "20" else 20))
    return century * 100 + int(match[2])


def read_request(prompt: str) -> MoodRequest:
    words = words_of(prompt)
    request = MoodRequest()
    seen = set()
    negated = False
    i = 0
    while i < len(words):
        for size in range(min(_LONGEST_PHRASE, len(words) - i), 0, -1):
            term = " ".join(words[i:i + size])
            if term in MOODS:
                break
        i += size
        genres = MOODS.get(term)

        if term in _NEGATIONS:
            negated = True
        elif decade := _decade_of(term):
            request.decade = decade
        elif genres is None and term in GENERIC_WORDS:
            continue
        elif negated:
            # "not scary": leave out what the word stands for most
            request.unwanted |= {genre for genre, weight in (genres or {}).items() if weight == 1}
            negated = False
        elif term not in seen:
            seen.add(term)
            request.terms.append((term, genres))
            if term in _GENTLE_WORDS:
                request.spoilers |= _SPOILERS

    wanted = {genre for _, genres in request.terms for genre in genres or {}}
    # A genre someone asks for by name does not spoil the mood
    request.spoilers -= {genre for _, genres in request.terms if genres and len(genres) == 1 for genre in genres}
    request.unwanted -= {genre for _, genres in request.terms if genres and len(genres) == 1 for genre in genres}
    if not wanted:
        request.spoilers = set()
    return request
