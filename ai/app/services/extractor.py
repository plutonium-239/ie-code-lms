import base64
import os
import subprocess
import tempfile

import boto3
from openai import OpenAI
from sarvamai import AsyncSarvamAI

from app.config import TERRA_MODEL, settings
from app.logging import logger

MIME_TYPES = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".bmp": "image/bmp",
}

EXTRACTED_TEXT_S3_PREFIX = "media/extracted-text"


def read_text_object(s3_key: str) -> str | None:
    """Read a persisted UTF-8 text object from S3 (e.g. previously-extracted content text).

    Lets consumers (e.g. question generation) reuse persisted extracted text instead
    of re-extracting the source file. Raises on S3/read errors — callers decide
    whether to fall back to live extraction.
    """
    logger.debug(f"Reading persisted text object from S3 — key={s3_key}")
    s3_client = boto3.client("s3")
    response = s3_client.get_object(Bucket=settings.s3_bucket_name, Key=s3_key)
    text = response["Body"].read().decode("utf-8")
    logger.debug(f"Read persisted text object — key={s3_key}, length={len(text)}")
    return text or None


def _persist_text_object(content_id: str, text: str) -> str | None:
    """Upload extracted text to S3 and return the S3 key.

    The key follows the pattern: extracted-text/{content_id}.txt
    Returns None if the upload fails.
    """
    s3_key = f"{EXTRACTED_TEXT_S3_PREFIX}/{content_id}.txt"
    logger.debug(f"Persisting extracted text to S3 — key={s3_key}, length={len(text)}")
    try:
        s3_client = boto3.client("s3")
        s3_client.put_object(
            Bucket=settings.s3_bucket_name,
            Key=s3_key,
            Body=text.encode("utf-8"),
            ContentType="text/plain; charset=utf-8",
        )
        logger.success(f"Persisted extracted text to S3 — key={s3_key}")
        return s3_key
    except Exception as e:
        logger.error(f"Failed to persist extracted text to S3 — key={s3_key}: {e}")
        return None


async def _update_extracted_text_key(content_id: str, s3_key: str) -> None:
    """Write the extracted_text_s3_key back to the contents table."""
    from app.services.db import get_pool

    pool = await get_pool()
    await pool.execute(
        "UPDATE contents SET extracted_text_s3_key = $1 WHERE id = $2",
        s3_key,
        content_id,
    )
    logger.debug(f"Updated extracted_text_s3_key in DB — content_id={content_id}, key={s3_key}")


async def extract_and_persist(content_id: str, content_type: str, s3_key: str) -> str | None:
    """Extract text from S3, persist it back to S3, and update the DB with the key.

    This is the main entry point for auto-tagging and question generation.
    If a persisted text already exists in the DB (extracted_text_s3_key), it is
    read directly from S3 instead of re-extracting.
    """
    # Check for previously persisted text
    from app.services.db import get_pool

    pool = await get_pool()
    row = await pool.fetchrow(
        "SELECT extracted_text_s3_key FROM contents WHERE id = $1",
        content_id,
    )
    existing_key = row["extracted_text_s3_key"] if row else None

    if existing_key:
        try:
            text = read_text_object(existing_key)
            if text:
                logger.debug(f"Using persisted extracted text — content_id={content_id}, key={existing_key}")
                return text
        except Exception as e:
            logger.error(
                f"Failed to read persisted text — content_id={content_id}, key={existing_key}: {e}; "
                "falling back to live extraction"
            )

    # Live extraction
    text = await extract_content(content_type, s3_key)
    if text:
        persisted_key = _persist_text_object(content_id, text)
        if persisted_key:
            await _update_extracted_text_key(content_id, persisted_key)

    return text


async def extract_content(content_type: str, s3_key: str) -> str | None:
    logger.debug(f"Routing extraction — content_type={content_type}, s3_key={s3_key}")
    if content_type == "PDF":
        return _extract_pdf(s3_key)
    elif content_type == "Document":
        return _extract_document(s3_key)
    elif content_type == "Presentation":
        return _extract_presentation(s3_key)
    elif content_type == "Spreadsheet":
        return _extract_spreadsheet(s3_key)
    elif content_type == "Image":
        return _extract_image(s3_key)
    elif content_type == "Video":
        return await _extract_video(s3_key)
    logger.error(f"Unsupported content_type={content_type} for s3_key={s3_key}")
    return None


def _download_from_s3(s3_key: str) -> str:
    logger.debug(f"Downloading file from S3 — bucket={settings.s3_bucket_name}, key={s3_key}")
    suffix = os.path.splitext(s3_key)[1]
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=suffix, dir="/tmp")
    s3_client = boto3.client("s3")
    s3_client.download_fileobj(settings.s3_bucket_name, s3_key, tmp)
    tmp.close()
    logger.debug(f"S3 download complete — saved to {tmp.name}")
    return tmp.name


def _cleanup(path: str) -> None:
    if os.path.exists(path):
        os.unlink(path)
        logger.debug(f"Cleaned up temporary file — path={path}")


def _extract_pdf(s3_key: str) -> str | None:
    from PyPDF2 import PdfReader

    logger.debug(f"Extracting PDF — s3_key={s3_key}")
    tmp_path = _download_from_s3(s3_key)

    try:
        logger.debug(f"Reading PDF file — {tmp_path}")
        reader = PdfReader(tmp_path)
        text = "\n".join(page.extract_text() or "" for page in reader.pages)
        result = text.strip() or None
        if result:
            logger.success(
                f"PDF extraction successful — s3_key={s3_key}, pages={len(reader.pages)}, length={len(result)}"
            )
        else:
            logger.error(f"PDF extraction returned empty text — s3_key={s3_key}")
        return result
    finally:
        _cleanup(tmp_path)


def _extract_document(s3_key: str) -> str | None:
    ext = os.path.splitext(s3_key)[1].lower()
    logger.debug(f"Extracting document — s3_key={s3_key}, extension={ext}")
    tmp_path = _download_from_s3(s3_key)

    try:
        if ext in (".docx", ".doc"):
            from docx import Document

            logger.debug(f"Reading Word document — {tmp_path}")
            doc = Document(tmp_path)
            text = "\n".join(p.text for p in doc.paragraphs)
            result = text.strip() or None
            if result:
                logger.success(
                    f"Word document extraction successful — s3_key={s3_key}, paragraphs={len(doc.paragraphs)}, length={len(result)}"
                )
            else:
                logger.error(f"Word document extraction returned empty text — s3_key={s3_key}")
            return result

        elif ext in (".txt", ".md"):
            logger.debug(f"Reading text file — {tmp_path}")
            with open(tmp_path, "r", encoding="utf-8") as f:
                text = f.read()
            result = text.strip() or None
            if result:
                logger.success(f"Text file extraction successful — s3_key={s3_key}, length={len(result)}")
            else:
                logger.error(f"Text file extraction returned empty text — s3_key={s3_key}")
            return result

        logger.error(f"Unsupported document extension={ext} for s3_key={s3_key}")
        return None
    finally:
        _cleanup(tmp_path)


def _extract_presentation(s3_key: str) -> str | None:
    from pptx import Presentation

    logger.debug(f"Extracting presentation — s3_key={s3_key}")
    tmp_path = _download_from_s3(s3_key)

    try:
        prs = Presentation(tmp_path)
        slides_text: list[str] = []

        for i, slide in enumerate(prs.slides, start=1):
            texts: list[str] = []
            for shape in slide.shapes:
                if shape.has_text_frame:
                    for paragraph in shape.text_frame.paragraphs:
                        text = paragraph.text.strip()
                        if text:
                            texts.append(text)
            if texts:
                slides_text.append(f"Slide {i}:\n" + "\n".join(texts))

        result = "\n\n".join(slides_text) or None
        if result:
            logger.success(
                f"Presentation extraction successful — s3_key={s3_key}, slides_with_text={len(slides_text)}, length={len(result)}"
            )
        else:
            logger.error(f"Presentation extraction returned empty text — s3_key={s3_key}")
        return result
    finally:
        _cleanup(tmp_path)


def _extract_spreadsheet(s3_key: str) -> str | None:
    from openpyxl import load_workbook

    logger.debug(f"Extracting spreadsheet — s3_key={s3_key}")
    tmp_path = _download_from_s3(s3_key)

    try:
        wb = load_workbook(tmp_path, read_only=True, data_only=True)
        parts: list[str] = []

        for sheet_name in wb.sheetnames:
            logger.debug(f"Processing sheet — name={sheet_name}")
            ws = wb[sheet_name]
            rows_text: list[str] = []
            for row in ws.iter_rows(values_only=True):
                line = " | ".join(str(cell) for cell in row if cell is not None)
                if line.strip():
                    rows_text.append(line)
            if rows_text:
                parts.append(f"Sheet: {sheet_name}\n" + "\n".join(rows_text))

        wb.close()
        result = "\n\n".join(parts) or None
        if result:
            logger.success(
                f"Spreadsheet extraction successful — s3_key={s3_key}, sheets_with_data={len(parts)}, length={len(result)}"
            )
        else:
            logger.error(f"Spreadsheet extraction returned empty text — s3_key={s3_key}")
        return result
    finally:
        _cleanup(tmp_path)


def _extract_image(s3_key: str) -> str | None:
    logger.debug(f"Extracting image description — s3_key={s3_key}")
    tmp_path = _download_from_s3(s3_key)

    try:
        logger.debug(f"Encoding image to base64 — {tmp_path}")
        with open(tmp_path, "rb") as f:
            b64 = base64.b64encode(f.read()).decode()

        ext = os.path.splitext(s3_key)[1].lower()
        mime = MIME_TYPES.get(ext, "image/png")
        logger.debug(f"Image MIME type resolved — mime={mime}")

        logger.debug(f"Sending image to OpenAI for description (model={TERRA_MODEL})")
        client = OpenAI(api_key=settings.openai_api_key)
        response = client.chat.completions.create(
            model=TERRA_MODEL,
            reasoning_effort="xhigh",
            messages=[
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "text",
                            "text": (
                                "Describe this image in detail. Include any visible text, "
                                "topics, themes, and subjects. This description will be "
                                "used to tag the content."
                            ),
                        },
                        {
                            "type": "image_url",
                            "image_url": {
                                "url": f"data:{mime};base64,{b64}",
                            },
                        },
                    ],
                }
            ],
        )

        result = response.choices[0].message.content or None
        if result:
            logger.success(f"Image description extraction successful — s3_key={s3_key}, length={len(result)}")
        else:
            logger.error(f"Image description extraction returned empty — s3_key={s3_key}")
        return result
    finally:
        _cleanup(tmp_path)


S3_VIDEO_CHUNK_SIZE_BYTES = 32 * 1024 * 1024  # 32 MB chunks from S3
AUDIO_CHUNK_SIZE_BYTES = 64 * 1024  # 64 KB audio chunks to send to Sarvam


async def _extract_video(s3_key: str) -> str | None:
    """
    Transcribe video using Sarvam AI WebSocket streaming API.
    Flow: S3 video stream → ffmpeg (extract audio) → stream chunks to Sarvam → flush when done.

    All three stages run concurrently from ffmpeg start: feeding S3 video to ffmpeg's
    stdin, draining ffmpeg's audio stdout to Sarvam, and receiving transcripts back.
    Blocking subprocess I/O is offloaded via asyncio.to_thread so the event loop stays
    responsive for Sarvam WebSocket awaits (prevents pipe-buffer deadlock).
    """
    import asyncio

    logger.debug(f"Starting video transcription — s3_key={s3_key}")

    logger.debug(f"Fetching video from S3 — bucket={settings.s3_bucket_name}, key={s3_key}")
    s3_client = boto3.client("s3")
    s3_get_object_response = s3_client.get_object(Bucket=settings.s3_bucket_name, Key=s3_key)
    s3_streaming_body = s3_get_object_response["Body"]

    # ffmpeg extracts audio from video, reading from stdin and writing to stdout
    logger.debug("Spawning ffmpeg process for audio extraction")
    ffmpeg_audio_extraction_process = subprocess.Popen(
        [
            "ffmpeg",
            "-i",
            "pipe:0",
            "-vn",
            "-acodec",
            "pcm_s16le",
            "-ar",
            "16000",
            "-ac",
            "1",
            "-f",
            "wav",
            "pipe:1",
        ],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
    )

    # Connect to Sarvam WebSocket first so stdout can be drained while stdin is fed
    logger.debug("Connecting to Sarvam AI WebSocket for speech-to-text streaming")
    sarvam_client = AsyncSarvamAI(api_subscription_key=settings.sarvam_api_key)
    collected_transcripts: list[str] = []

    def feed_video_to_ffmpeg() -> int:
        """Blocking: stream S3 video chunks to ffmpeg stdin, then close stdin."""
        logger.debug("Streaming video data from S3 to ffmpeg")
        chunks_fed = 0
        try:
            while True:
                video_chunk_from_s3 = s3_streaming_body.read(S3_VIDEO_CHUNK_SIZE_BYTES)
                if not video_chunk_from_s3:
                    break
                ffmpeg_audio_extraction_process.stdin.write(video_chunk_from_s3)
                chunks_fed += 1
        finally:
            ffmpeg_audio_extraction_process.stdin.close()
            s3_streaming_body.close()
        logger.debug(f"Finished feeding {chunks_fed} video chunks to ffmpeg")
        return chunks_fed

    async with sarvam_client.speech_to_text_streaming.connect(
        model="saaras:v3",
        mode="transcribe",
        language_code="unknown",
        high_vad_sensitivity=True,
        sample_rate="16000",
        input_audio_codec="pcm_s16le",
        flush_signal=True,
    ) as sarvam_websocket_connection:
        logger.debug("Sarvam WebSocket connection established")
        sending_complete = False

        async def send_audio_chunks():
            nonlocal sending_complete
            audio_chunks_sent = 0
            while True:
                audio_chunk_from_ffmpeg = await asyncio.to_thread(
                    ffmpeg_audio_extraction_process.stdout.read, AUDIO_CHUNK_SIZE_BYTES
                )
                if not audio_chunk_from_ffmpeg:
                    logger.debug(f"All audio chunks sent to Sarvam — total={audio_chunks_sent}, flushing")
                    await sarvam_websocket_connection.flush()
                    sending_complete = True
                    break
                audio_chunk_base64 = base64.b64encode(audio_chunk_from_ffmpeg).decode("utf-8")
                await sarvam_websocket_connection.transcribe(audio=audio_chunk_base64)
                audio_chunks_sent += 1

            ffmpeg_audio_extraction_process.stdout.close()
            ffmpeg_audio_extraction_process.wait()
            logger.debug(f"ffmpeg process exited with code={ffmpeg_audio_extraction_process.returncode}")

        async def receive_transcripts():
            while True:
                try:
                    websocket_response = await asyncio.wait_for(sarvam_websocket_connection.recv(), timeout=5.0)
                except asyncio.TimeoutError:
                    if sending_complete:
                        logger.debug("Receive timed out after sending completed — stopping receiver")
                        break
                    continue

                message_type = None
                if hasattr(websocket_response, "type"):
                    message_type = websocket_response.type
                elif isinstance(websocket_response, dict):
                    message_type = websocket_response.get("type")

                if message_type == "data":
                    transcript_text = None
                    if hasattr(websocket_response, "data") and hasattr(websocket_response.data, "transcript"):
                        transcript_text = websocket_response.data.transcript
                    elif isinstance(websocket_response, dict) and "data" in websocket_response:
                        transcript_text = websocket_response["data"].get("transcript")
                    if transcript_text:
                        collected_transcripts.append(transcript_text)
                        logger.debug(f"Received transcript segment — length={len(transcript_text)}")

                elif message_type == "error":
                    logger.error(f"Sarvam WebSocket returned error response — s3_key={s3_key}")
                    break

        await asyncio.gather(
            asyncio.to_thread(feed_video_to_ffmpeg),
            send_audio_chunks(),
            receive_transcripts(),
        )

    result = " ".join(collected_transcripts) if collected_transcripts else None
    if result:
        logger.success(
            f"Video transcription successful — s3_key={s3_key}, segments={len(collected_transcripts)}, length={len(result)}"
        )
    else:
        logger.error(f"Video transcription returned no transcripts — s3_key={s3_key}")
    return result
