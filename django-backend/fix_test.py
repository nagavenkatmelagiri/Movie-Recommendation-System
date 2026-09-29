
import os
with open('test_api.py', 'r') as f:
    content = f.read()
content = content.replace('is_superuser BOOLEAN', 'is_superuser BOOLEAN,\n            last_login DATETIME')
with open('test_api.py', 'w') as f:
    f.write(content)
