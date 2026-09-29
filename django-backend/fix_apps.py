import os
for app in ['accounts', 'movies', 'ratings', 'watchlist', 'social', 'chat', 'admin_api']:
    apps_file = f'apps/{app}/apps.py'
    if os.path.exists(apps_file):
        with open(apps_file, 'r') as f:
            content = f.read()
        content = content.replace(f"name = '{app}'", f"name = 'apps.{app}'")
        with open(apps_file, 'w') as f:
            f.write(content)
