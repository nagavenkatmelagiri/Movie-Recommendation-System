import os
from getpass import getpass
from pathlib import Path

from django.conf import settings
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError

from apps.movies import tmdb
from apps.movies.management.commands.import_movielens import DEFAULT_DATASET_DIR

NAME = 'TMDB_API_KEY'


def save_key(path, key):
    """Puts the key in the .env file and leaves every other byte of it as it is."""
    text = path.read_bytes() if path.exists() else b''
    newline = b'\r\n' if b'\r\n' in text else b'\n'
    line = f'{NAME}={key}'.encode()
    lines = text.split(newline)
    mine = [i for i, old in enumerate(lines) if old.split(b'=')[0].strip() == NAME.encode()]
    if mine:
        lines[mine[-1]] = line
        text = newline.join(lines)
    else:
        text += (newline if text and not text.endswith(newline) else b'') + line + newline
    new = path.with_name(path.name + '.new')  # .gitignore has .env.*
    new.write_bytes(text)
    os.replace(new, path)


class Command(BaseCommand):
    help = 'Ask for a TMDB key without showing it, save it in .env, and get the posters and trailers.'
    env_file = Path(settings.BASE_DIR) / '.env'

    def ask(self):
        self.stdout.write(
            '\nPaste your TMDB "API Key" and press Enter.\n'
            'To paste, click the right mouse button in this window. The key stays invisible; that is normal.\n'
        )
        for _ in range(3):
            key = getpass('Key: ').strip()
            try:
                tmdb.check_key(key)
                return key
            except tmdb.TmdbKeyRefused as error:
                self.stdout.write(f'{error} Nothing was saved. Copy it again and try once more.')
        raise CommandError('No working key was entered. Start this again when you have it.')

    def handle(self, *args, **options):
        key = settings.TMDB_API_KEY
        try:
            if key:
                try:
                    tmdb.check_key(key)
                    self.stdout.write('Using the key that is already saved.')
                except tmdb.TmdbKeyRefused:
                    self.stdout.write('TMDB no longer accepts the saved key.')
                    key = ''
            if not key:
                key = self.ask()
                save_key(self.env_file, key)
                self.stdout.write('The key works. It is saved in django-backend/.env, which is never put on GitHub.')
        except tmdb.TmdbError as error:
            raise CommandError(f'{error} Check your internet connection and try again.') from None
        except (KeyboardInterrupt, EOFError):
            raise CommandError('Stopped. Nothing was saved.') from None
        settings.TMDB_API_KEY = key
        if (DEFAULT_DATASET_DIR / 'movies.csv').is_file():
            self.stdout.write('\nLooking up which film is which on TMDB...')
            call_command('import_movielens', stdout=self.stdout, stderr=self.stderr)
        self.stdout.write('')
        call_command('fetch_posters', stdout=self.stdout, stderr=self.stderr)
