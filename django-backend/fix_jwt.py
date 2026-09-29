import os
with open('config/settings.py', 'r') as f:
    content = f.read()
content = content.replace("'AUTH_HEADER_TYPES': ('Bearer',),", "'AUTH_HEADER_TYPES': ('Bearer',),\n    'USER_ID_FIELD': 'user_id',\n    'USER_ID_CLAIM': 'user_id',")
with open('config/settings.py', 'w') as f:
    f.write(content)
