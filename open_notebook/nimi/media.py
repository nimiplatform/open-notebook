"""App-owned decoding and segmentation; Nimi owns recognition and synthesis."""

import asyncio
import base64
import tempfile
from pathlib import Path
from urllib.parse import urlparse

import content_core as cc
import imageio_ffmpeg
from content_core import ContentCoreConfig, extract_content
from content_core.common import ExtractionOutput
from content_core.common.http import guarded_request_url, guarded_session
from content_core.content.identification import get_file_type
from content_core.processors.url import detect_remote_mime
from content_core.processors.url.reddit import is_reddit_post

from open_notebook.exceptions import (
    ConfigurationError,
    ExternalServiceError,
    IncompleteGenerationError,
)
from open_notebook.nimi.channel import request
from open_notebook.nimi.pictures import PICTURE_TYPES, picture_descriptions


async def ffmpeg(*args):
    process = await asyncio.create_subprocess_exec(
        imageio_ffmpeg.get_ffmpeg_exe(),
        "-nostdin",
        "-v",
        "error",
        *map(str, args),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    try:
        _, errors = await process.communicate()
        if process.returncode:
            raise ValueError(
                f"Audio processing failed: {errors.decode('utf-8', errors='replace')[-1500:]}"
            )
    finally:
        if process.returncode is None:
            process.kill()
            await process.wait()


async def transcribe(path: str) -> ExtractionOutput:
    try:
        plan = await request("sources.transcriptionPlan", {})
    except (ExternalServiceError, TimeoutError) as error:
        raise ConfigurationError(f"Cannot start transcription: {error}") from error
    with tempfile.TemporaryDirectory() as directory:
        # 240-second mono WAV clips fit the finite Nimi transcription contract.
        await ffmpeg(
            "-i",
            path,
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-c:a",
            "pcm_s16le",
            "-f",
            "segment",
            "-segment_time",
            "240",
            Path(directory) / "%06d.wav",
        )
        texts = []
        try:
            for clip in sorted(Path(directory).glob("*.wav")):
                result = await request(
                    "sources.transcribe",
                    {
                        "audio": base64.b64encode(clip.read_bytes()).decode("ascii"),
                        "version": plan["version"],
                    },
                )
                if result["status"] == "transcribed":
                    texts.append(result["text"])
        except (ExternalServiceError, TimeoutError) as error:
            # The source worker retries database conflicts. A new attempt here
            # could repeat paid clips and silently pick up a different model.
            raise IncompleteGenerationError(
                f"Transcription stopped: {error}. Review the source before retrying."
            ) from error
        if not texts:
            raise ValueError("No speech was found in this source")
        return ExtractionOutput(
            content="\n".join(texts),
            title=Path(path).stem,
            source_type="file",
            identified_type="audio/wav",
        )


async def extract_notebook_content(
    *, url=None, file_path=None, content=None, config=None
):
    cfg = config or ContentCoreConfig(docling_vision=False)
    vision = cfg.docling_vision
    # The extractor handles parsing and OCR. All picture inference is routed
    # through the App's configured model, including for legacy stored settings.
    parser = cfg.model_copy(update={"docling_vision": False})
    is_youtube = url and urlparse(url).hostname in {
        "youtube.com",
        "www.youtube.com",
        "m.youtube.com",
        "youtu.be",
    }
    if url and vision and not is_youtube and not is_reddit_post(url):
        mime = await detect_remote_mime(url)
        if mime in PICTURE_TYPES or mime == "application/pdf":
            with tempfile.TemporaryDirectory() as directory:
                local = Path(directory) / (Path(urlparse(url).path).name or "source")
                async with guarded_session() as session:
                    async with session.get(guarded_request_url(url)) as response:
                        response.raise_for_status()
                        with local.open("wb") as out:
                            async for chunk in response.content.iter_chunked(65536):
                                out.write(chunk)
                result = await extract_notebook_content(
                    file_path=str(local), config=cfg
                )
                result.source_type = "url"
                return result
    if file_path:
        mime = await get_file_type(file_path)
        if vision and mime in PICTURE_TYPES:
            return ExtractionOutput(
                content=await picture_descriptions(
                    file_path, mime, cfg.docling_vision_prompt or ""
                ),
                title=Path(file_path).name,
                source_type="file",
                identified_type=mime,
            )
        if mime.startswith(("audio/", "video/")):
            return await transcribe(file_path)
    try:
        result = await extract_content(
            url=url, file_path=file_path, content=content, config=parser
        )
    except cc.NoTranscriptFound:
        if not is_youtube:
            raise
        result = None
    if vision and file_path and mime == "application/pdf":
        descriptions = await picture_descriptions(
            file_path, mime, cfg.docling_vision_prompt or ""
        )
        if descriptions:
            result.content = "\n\n".join(filter(None, (result.content, descriptions)))
    if is_youtube and (result is None or not result.content.strip()):
        from pytubefix import YouTube

        with tempfile.TemporaryDirectory() as directory:

            def download():
                stream = YouTube(url).streams.filter(only_audio=True).first()
                if stream is None:
                    raise ValueError(
                        "This video has neither captions nor downloadable audio"
                    )
                return stream.download(output_path=directory)

            audio_path = await asyncio.to_thread(download)
            result = await transcribe(audio_path)
            result.source_type = "url"
    return result
