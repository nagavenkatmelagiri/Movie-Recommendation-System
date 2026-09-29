import os
import django
from django.db import connections
from django.db.utils import OperationalError

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')
django.setup()

db_conn = connections['default']
try:
    c = db_conn.cursor()
    print("PostgreSQL connection: PASS")
except OperationalError as e:
    print("PostgreSQL connection: FAIL")
    print(e)
except Exception as e:
    print("PostgreSQL connection: NOT AVAILABLE")
    print(e)
