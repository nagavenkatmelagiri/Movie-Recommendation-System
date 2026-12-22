"""
Downloads MovieLens 1M from GroupLens into a folder: python fetch_movielens.py FOLDER

Used while building the image for free hosting, which has no disk to mount the dataset from (see
Dockerfile). The licence does not allow redistribution: never publish an image built this way.
"""
import hashlib
import io
import sys
import urllib.request
import zipfile
from pathlib import Path

URL = "https://files.grouplens.org/datasets/movielens/ml-1m.zip"
SHA256 = "a6898adb50b9ca05aa231689da44c217cb524e7ebd39d264c56e2832f2c54e20"
MAX_BYTES = 20_000_000
FILES = ("movies.dat", "ratings.dat")


def fetch(folder: Path, url: str = URL, sha256: str = SHA256) -> None:
    with urllib.request.urlopen(url, timeout=60) as response:
        data = response.read(MAX_BYTES)
    if hashlib.sha256(data).hexdigest() != sha256:
        raise SystemExit("The downloaded file is not the expected MovieLens 1M archive. Nothing was saved.")
    folder.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        for name in FILES:
            (folder / name).write_bytes(archive.read(f"ml-1m/{name}"))
    print(f"Saved {', '.join(FILES)} in {folder}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    fetch(Path(sys.argv[1]))
