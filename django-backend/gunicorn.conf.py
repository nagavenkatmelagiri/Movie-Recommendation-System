"""Gunicorn settings. Gunicorn runs on Linux and macOS, not on Windows."""

bind = '0.0.0.0:8000'

# Rate limits are counted in the memory of one process. With several workers each would count on its
# own, so the limits would multiply. Keep one worker and add threads. More workers or more servers
# need a shared cache (CACHES in settings.py) first.
workers = 1
threads = 8

worker_tmp_dir = '/dev/shm'

# The socket for gunicornc is not used, and the user in the Docker image has no home folder for it
control_socket_disable = True

# Paths without their query strings, which can hold what people searched for
accesslog = '-'
access_log_format = '%(h)s "%(m)s %(U)s" %(s)s %(L)ss'
