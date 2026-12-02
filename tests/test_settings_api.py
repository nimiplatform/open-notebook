"""GET/PUT /api/settings for the Docling vision endpoint fields (#1561)."""

from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

VISION_URL = "http://192.168.1.20:1234/v1/chat/completions"


@pytest.fixture
def client():
    """Create test client after environment variables have been cleared by conftest."""
    from api.main import app

    return TestClient(app, headers={"X-Notebook-Process": "notebook-test-process"})


def _stored_settings(**overrides):
    """A ContentSettings stand-in whose update() keeps the assigned values."""
    fields = {
        "default_content_processing_engine_doc": "docling",
        "default_content_processing_engine_url": "auto",
        "default_embedding_option": "ask",
        "auto_delete_files": "yes",
        "docling_ocr": True,
        "docling_formulas": False,
        "docling_vision": True,
        "docling_vision_url": None,
        "docling_vision_model": None,
        "docling_vision_prompt": None,
        "youtube_preferred_languages": ["en"],
    }
    settings = SimpleNamespace(**{**fields, **overrides})
    settings.update = AsyncMock(return_value=settings)
    return settings


def _patch_settings(settings):
    """Serve `settings` from ContentSettings.get_instance in the router."""
    return patch(
        "api.routers.settings.ContentSettings.get_instance",
        new=AsyncMock(return_value=settings),
    )


class TestPictureSettings:
    def test_read_and_update_prompt_preserves_retired_endpoint(self, client):
        settings = _stored_settings(docling_vision_url=VISION_URL)
        with _patch_settings(settings):
            response = client.put(
                "/api/settings", json={"docling_vision_prompt": " Read labels "}
            )
            assert response.status_code == 200
            assert response.json()["docling_vision_prompt"] == "Read labels"
            assert "docling_vision_url" not in client.get("/api/settings").json()
        assert settings.docling_vision_url == VISION_URL

    def test_endpoint_override_is_rejected(self, client):
        assert (
            client.put(
                "/api/settings", json={"docling_vision_url": VISION_URL}
            ).status_code
            == 422
        )
