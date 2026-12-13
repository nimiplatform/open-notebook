"""Describe source figures through the notebook's configured Nimi research model."""

import base64
from io import BytesIO
from pathlib import Path

import pdfplumber
from PIL import Image

from open_notebook.nimi.channel import request

PICTURE_TYPES = {"image/png", "image/jpeg", "image/tiff", "image/bmp"}
DEFAULT_PROMPT = (
    "Describe the pictures and charts for a source-grounded research notebook. "
    "Preserve visible labels, axis units and values. Do not invent missing values."
)


async def describe_picture(image: Image.Image, prompt: str) -> str:
    image.thumbnail((2048, 2048))
    buffer = BytesIO()
    image.convert("RGB").save(buffer, format="PNG")
    answer = await request(
        "sources.describePicture",
        {
            "image": base64.b64encode(buffer.getvalue()).decode("ascii"),
            "prompt": prompt or DEFAULT_PROMPT,
        },
    )
    return answer["text"]


async def picture_descriptions(path: str, mime: str, prompt: str) -> str:
    if mime in PICTURE_TYPES:
        with Image.open(path) as image:
            return await describe_picture(image, prompt)

    descriptions = []
    with pdfplumber.open(Path(path)) as document:
        for page in document.pages:
            if page.images or page.curves or page.rects or page.lines:
                width = max(1, round(2048 * page.width / max(page.width, page.height)))
                page_image = page.to_image(width=width).original
                description = await describe_picture(page_image, prompt)
                descriptions.append(f"Page {page.page_number}\n{description}")
            page.close()
    return "\n\n".join(descriptions)
