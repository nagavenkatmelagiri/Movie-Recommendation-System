import hashlib
import io
import zipfile

import pytest

import fetch_movielens


def test_only_the_expected_archive_is_saved(tmp_path):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name in ("movies.dat", "ratings.dat", "users.dat"):
            archive.writestr(f"ml-1m/{name}", name)
    source = tmp_path / "source.zip"
    source.write_bytes(buffer.getvalue())
    target = tmp_path / "ml-1m"

    with pytest.raises(SystemExit, match="not the expected"):
        fetch_movielens.fetch(target, source.as_uri())
    assert not target.exists()

    fetch_movielens.fetch(target, source.as_uri(), hashlib.sha256(buffer.getvalue()).hexdigest())
    assert sorted(path.name for path in target.iterdir()) == ["movies.dat", "ratings.dat"]
    assert (target / "movies.dat").read_text() == "movies.dat"
