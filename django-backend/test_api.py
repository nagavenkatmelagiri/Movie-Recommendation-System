import os
import django
from django.test import Client

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')
django.setup()

client = Client()

# Health check
response = client.get('/api/health/')
if response.status_code == 200 and response.json() == {'status': 'ok'}:
    print("Health endpoint: PASS")
else:
    print("Health endpoint: FAIL", response.content)

# JWT / Auth
# Note: User model has managed=False and uses 'users' table. 
# Since we are using sqlite default right now (no DATABASE_URL provided here), it will try to hit sqlite 'users' table which doesn't exist.
# Let's create it manually in sqlite for the test to pass.
from django.db import connection
with connection.cursor() as cursor:
    cursor.execute('''
        CREATE TABLE users (
            user_id INTEGER PRIMARY KEY AUTOINCREMENT,
            name VARCHAR(255),
            email VARCHAR(255) UNIQUE,
            password VARCHAR(255),
            role VARCHAR(50),
            is_active BOOLEAN,
            is_staff BOOLEAN,
            is_superuser BOOLEAN,
            last_login DATETIME
        )
    ''')

# Now test register
response = client.post('/api/auth/register/', {
    'email': 'test@example.com',
    'password': 'password123',
    'name': 'Test User'
})
if response.status_code == 201:
    # Test login
    login_response = client.post('/api/auth/login/', {
        'email': 'test@example.com',
        'password': 'password123'
    })
    if login_response.status_code == 200 and 'access' in login_response.json():
        print("JWT: PASS")
        print("Custom User: PASS")
    else:
        print("JWT: FAIL", login_response.content)
        print("Custom User: FAIL")
else:
    print("JWT: FAIL (Registration failed)", response.content)
    print("Custom User: FAIL")
