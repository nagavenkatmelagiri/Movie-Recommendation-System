"""Reads films from TMDB. Its terms: https://www.themoviedb.org/api-terms-of-use"""
import json
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

API = 'https://api.themoviedb.org/3'
# TMDB says that its limit is somewhere around 40 requests a second
REQUESTS_PER_SECOND = 20
TRIES = 5
POSTER_PATH = re.compile(r'/[\w.-]+\.(?:jpg|jpeg|png)', re.ASCII)
YOUTUBE_KEY = re.compile(r'[\w-]{11}', re.ASCII)
KEY = re.compile(r'[A-Za-z0-9._-]{20,1000}', re.ASCII)


class TmdbError(Exception):
    """TMDB cannot be reached or gave no usable answer. The texts never hold the key or an address with it."""


class TmdbKeyRefused(TmdbError):
    pass


class _Pace:
    """Lets a request start at most every 1 / REQUESTS_PER_SECOND seconds, over all threads."""

    def __init__(self):
        self.lock = threading.Lock()
        self.next = 0.0

    def wait(self, pause=0.0):
        with self.lock:
            now = time.monotonic()
            start = max(now, self.next)
            self.next = start + 1 / REQUESTS_PER_SECOND
            if pause:  # everyone waits after a 429
                self.next = max(self.next, now + pause)
        time.sleep(max(0.0, start - now))


_pace = _Pace()


def _open(request):
    # Answers take under 2 seconds, but now and then a connection never opens. Trying again soon is quicker.
    return urllib.request.urlopen(request, timeout=6)


def _get(path, key, **parameters):
    """The JSON of an address, or None if TMDB does not have it."""
    headers = {'Accept': 'application/json'}
    if '.' in key:  # the long "API Read Access Token"; the short "API Key" has no dots
        headers['Authorization'] = f'Bearer {key}'
    else:
        parameters['api_key'] = key
    request = urllib.request.Request(f'{API}{path}?{urllib.parse.urlencode(parameters)}', headers=headers)
    problem = ''
    for attempt in range(TRIES):
        if attempt:
            time.sleep(2 ** (attempt - 1))
        _pace.wait()
        try:
            with _open(request) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            if error.code == 404:
                return None
            if error.code == 401:
                raise TmdbKeyRefused('TMDB does not accept this key.') from None
            problem = f'it answered with error {error.code}'
            if error.code == 429:
                after = (error.headers or {}).get('Retry-After', '')
                _pace.wait(pause=min(int(after), 60) if after.isdigit() else 5)
            elif error.code < 500:
                break
        except (OSError, ValueError):
            problem = 'it cannot be reached, or the answer was damaged'
    raise TmdbError(f'TMDB did not answer: {problem}.') from None


def check_key(key):
    """Raises TmdbKeyRefused if TMDB does not know the key."""
    if not KEY.fullmatch(key):
        raise TmdbKeyRefused('This does not look like a TMDB key.')
    _get('/authentication', key)


def _trailer(videos):
    trailers = [
        video for video in videos
        if video.get('site') == 'YouTube' and video.get('type') == 'Trailer' and YOUTUBE_KEY.fullmatch(video.get('key') or '')
    ]
    trailers.sort(key=lambda video: not video.get('official'))
    return trailers[0]['key'] if trailers else None


def get_film(tmdb_id, key):
    """What the site shows of a film. Everything is None if TMDB no longer has it."""
    film = _get(f'/movie/{int(tmdb_id)}', key, append_to_response='videos') or {}
    try:
        poster = film.get('poster_path') or ''
        return {
            'tmdb_poster_path': poster if POSTER_PATH.fullmatch(poster) and len(poster) <= 100 else None,
            'tmdb_overview': (film.get('overview') or '').strip() or None,
            'tmdb_trailer_key': _trailer((film.get('videos') or {}).get('results') or []),
        }
    except (AttributeError, TypeError):
        raise TmdbError('TMDB sent an answer in an unknown format.') from None
