import os
import tempfile

# Configure an isolated database before the app/settings are imported.
_TMP_DIR = tempfile.mkdtemp(prefix="paisa-tests-")
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP_DIR}/test.db"
os.environ["UPLOADS_DIR"] = f"{_TMP_DIR}/uploads"
os.environ["SEED_DEMO"] = "false"
os.environ["JWT_SECRET"] = "test-secret-key-that-is-long-enough-for-hs256-tests"
os.environ["FRONTEND_DIST"] = f"{_TMP_DIR}/dist"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db import Base, engine  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture()
def client():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture()
def register(client):
    def _register(
        email: str = "test@example.com",
        name: str = "Test User",
        password: str = "password123",
    ) -> dict[str, str]:
        response = client.post(
            "/api/auth/register",
            json={"name": name, "email": email, "password": password},
        )
        assert response.status_code == 201, response.text
        return {"Authorization": f"Bearer {response.json()['access_token']}"}

    return _register
