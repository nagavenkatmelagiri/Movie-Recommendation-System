#!/bin/sh
# Starts Django on free hosting, which has no shell or job to prepare the database with.
set -e
python manage.py migrate --noinput
# The first start gets the movies from the recommendation service, which may still be building or asleep.
(
  tries=0
  until python manage.py import_movielens --from-ml-service --if-empty; do
    tries=$((tries + 1))
    [ "$tries" -ge 40 ] && echo "The movies were not imported. The next start tries again." && break
    sleep 30
  done
) &
exec gunicorn config.wsgi:application
