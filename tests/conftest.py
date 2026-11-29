import os
import sys
import tempfile
from pathlib import Path

# Окрема тимчасова база для тестів — до імпорту app.
_tmp = tempfile.mkdtemp(prefix="dash_test_")
os.environ["DASH_DATA_DIR"] = _tmp
os.environ["DASH_PBKDF2_ITER"] = "1000"
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db.models import Base  # noqa: E402
from app.db.session import engine  # noqa: E402
from app.main import create_app  # noqa: E402


@pytest.fixture()
def client():
    """Свіжа база з тестовими даними для кожного тесту."""
    Base.metadata.drop_all(engine)
    app = create_app(background=False)
    with TestClient(app) as c:
        yield c


def login(c, who="admin", pw=None):
    pw = pw or ("admin" if who == "admin" else "1234")
    r = c.post("/api/auth/login", json={"login": who, "password": pw})
    assert r.status_code == 200, r.text
    return r.json()
