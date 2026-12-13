import base64
from io import BytesIO
from unittest.mock import AsyncMock, patch

import pytest
from content_core import ContentCoreConfig
from PIL import Image

from open_notebook.nimi.media import extract_notebook_content


@pytest.mark.asyncio
@pytest.mark.parametrize("extension", ["pdf", "png"])
async def test_picture_enters_notebook_research_with_its_prompt(tmp_path, extension):
    source = tmp_path / f"notice.{extension}"
    Image.new("RGB", (140, 70), "blue").save(source)
    cfg = ContentCoreConfig(
        docling_vision=True, docling_vision_prompt="Describe the notice."
    )
    with patch(
        "open_notebook.nimi.pictures.request",
        new=AsyncMock(return_value={"text": "A blue notice."}),
    ) as call:
        result = await extract_notebook_content(file_path=str(source), config=cfg)
    assert call.await_args is not None
    operation, payload = call.await_args.args
    assert operation == "sources.describePicture"
    assert payload["prompt"] == "Describe the notice."
    with Image.open(BytesIO(base64.b64decode(payload["image"]))) as image:
        assert image.format == "PNG"
    assert "A blue notice." in result.content
    if extension == "pdf":
        assert "Page 1" in result.content
