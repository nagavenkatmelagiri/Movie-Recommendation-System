#!/bin/sh
# Starts Django on free hosting, which has no shell or job to prepare the database with.
set -e
python manage.py migrate --noinput
python manage.py import_movielens --download --if-empty || echo "The movies were not imported. The next start tries again."
exec gunicorn config.wsgi:application
