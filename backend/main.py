"""FastAPI application and orchestration for the transcription workflow."""

import asyncio
import logging
import os
import tempfile
from contextlib import asynccontextmanager
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from time import perf_counter

import av
import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, File, Request, UploadFile
from fastapi.exceptions import HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.errors import api_error
from app.schemas import Segment, TranscriptionResponse
from app.services.audio import cleanup_stale_files as _cleanup_stale_files, inspect_audio as _inspect_audio
from app.services.deepseek import classify_roles
from app.services.whisper_service import get_model, transcribe_audio as _run_whisper

load_dotenv(Path(__file__).resolve().parent / ".env")

logger = logging.getLogger("ruach")
_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="ruach-cpu")
MAX_BYTES = int(os.getenv("MAX_UPLOAD_MB", "25")) * 1024 * 1024
MAX_SECONDS = int(os.getenv("MAX_AUDIO_SECONDS", "300"))
STALE_FILE_SECONDS = int(os.getenv("STALE_FILE_SECONDS", "3600"))
DURATION_TOLERANCE = 5
TMP_DIR = Path(tempfile.gettempdir()) / "ruach-transcriptions"
TMP_DIR.mkdir(parents=True, exist_ok=True)


def cleanup_stale_files() -> None:
    _cleanup_stale_files(TMP_DIR, STALE_FILE_SECONDS)


async def _periodic_cleanup() -> None:
    while True:
        await asyncio.sleep(STALE_FILE_SECONDS / 2)
        cleanup_stale_files()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    loop = asyncio.get_running_loop()
    await loop.run_in_executor(_executor, get_model)
    cleanup_stale_files()
    cleanup_task = asyncio.create_task(_periodic_cleanup())
    deepseek_client = httpx.AsyncClient(
        timeout=httpx.Timeout(45.0, connect=10.0),
        limits=httpx.Limits(max_connections=10, max_keepalive_connections=5),
    )
    app.state.deepseek_client = deepseek_client
    try:
        yield
    finally:
        cleanup_task.cancel()
        try:
            await cleanup_task
        except asyncio.CancelledError:
            pass
        await deepseek_client.aclose()


app = FastAPI(lifespan=lifespan)
raw_origins = os.getenv(
    "FRONTEND_ORIGIN",
    os.getenv("FRONTEND_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"),
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in raw_origins.split(",") if origin.strip()],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException) -> JSONResponse:
    detail = exc.detail
    if isinstance(detail, dict) and "code" in detail:
        content = {"error": detail}
    else:
        content = {"error": {"code": "INTERNAL_ERROR", "message": str(detail) if detail else "An error occurred."}}
    return JSONResponse(status_code=exc.status_code, content=content)


@app.exception_handler(Exception)
async def unhandled_exception_handler(_request: Request, exc: Exception) -> JSONResponse:
    logger.error("Unhandled API exception", exc_info=exc)
    return JSONResponse(
        status_code=500,
        content={"error": {"code": "INTERNAL_ERROR", "message": "An unexpected error occurred."}},
    )


@app.middleware("http")
async def request_timing(request: Request, call_next):
    started = perf_counter()
    response = await call_next(request)
    if request.url.path == "/api/transcriptions":
        logger.info(
            "pipeline stage=response_serialization_and_total seconds=%.3f status=%d",
            perf_counter() - started,
            response.status_code,
        )
    return response


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/transcriptions", response_model=TranscriptionResponse)
async def transcribe(file: UploadFile = File(...)) -> TranscriptionResponse:
    endpoint_started = perf_counter()
    if not file.content_type or not file.content_type.startswith("audio/"):
        raise api_error(415, "UNSUPPORTED_MEDIA", "Upload a supported audio recording (audio/webm, audio/ogg, audio/mp4, etc.).")

    raw_path: Path | None = None
    loop = asyncio.get_running_loop()
    try:
        upload_started = perf_counter()
        suffix = Path(file.filename or "audio").suffix[:10] or ".bin"
        upload_bytes = 0
        with tempfile.NamedTemporaryFile(dir=TMP_DIR, suffix=suffix, delete=False) as tmp:
            raw_path = Path(tmp.name)
            while chunk := await file.read(1024 * 1024):
                upload_bytes += len(chunk)
                if upload_bytes > MAX_BYTES:
                    max_mb = MAX_BYTES // (1024 * 1024)
                    raise api_error(413, "FILE_TOO_LARGE", f"Recording exceeds the {max_mb} MB upload limit.")
                tmp.write(chunk)
        logger.info("pipeline stage=upload_to_temp seconds=%.3f bytes=%d", perf_counter() - upload_started, upload_bytes)
        if upload_bytes == 0:
            raise api_error(400, "INVALID_AUDIO", "The recording is empty. Please record audio and try again.")

        validation_started = perf_counter()
        try:
            duration = await loop.run_in_executor(_executor, _inspect_audio, raw_path)
        except (OSError, ValueError, av.error.FFmpegError) as exc:
            logger.info("Audio validation rejected upload error_type=%s", type(exc).__name__)
            raise api_error(400, "INVALID_AUDIO", "The file does not contain a readable audio stream.")
        logger.info("pipeline stage=file_validation_and_duration seconds=%.3f", perf_counter() - validation_started)

        limit_minutes = MAX_SECONDS // 60
        if duration > MAX_SECONDS + DURATION_TOLERANCE:
            raise api_error(413, "AUDIO_TOO_LONG", f"Recording exceeds the {limit_minutes}-minute limit. Please record a shorter consultation.")

        transcription_started = perf_counter()
        try:
            result = await loop.run_in_executor(_executor, _run_whisper, raw_path)
        except Exception:
            logger.exception("Whisper transcription failed")
            raise api_error(502, "TRANSCRIPTION_FAILED", "Transcription failed. Please retry.")
        logger.info("pipeline stage=transcription seconds=%.3f", perf_counter() - transcription_started)

        source = [
            {
                "id": f"s{index + 1}",
                "start_seconds": float(segment["start"]),
                "end_seconds": float(segment["end"]),
                "text": segment["text"].strip(),
            }
            for index, segment in enumerate(result.get("segments", []))
            if segment.get("text", "").strip()
        ]
        if not source:
            raise api_error(422, "NO_SPEECH", "No speech was detected. Please retry with a clearer recording.")

        classification_started = perf_counter()
        warnings = ["Speaker labels are AI-inferred and may be inaccurate."]
        try:
            roles = await classify_roles(source, client=getattr(app.state, "deepseek_client", None))
        except HTTPException as exc:
            logger.warning("Speaker classification unavailable; returning unknown roles (status=%d)", exc.status_code)
            roles = ["unknown"] * len(source)
            warnings.append("Speaker roles could not be classified; all labels are unknown.")
        logger.info("pipeline stage=classification seconds=%.3f", perf_counter() - classification_started)

        validation_started = perf_counter()
        response = TranscriptionResponse(
            language=result.get("language", "unknown"),
            duration_seconds=min(duration, float(MAX_SECONDS)),
            segments=[Segment(**segment, speaker_role=role) for segment, role in zip(source, roles, strict=True)],
            warnings=warnings,
        )
        logger.info("pipeline stage=transcript_validation seconds=%.3f", perf_counter() - validation_started)
        logger.info("pipeline stage=endpoint_work_total seconds=%.3f", perf_counter() - endpoint_started)
        return response
    finally:
        await file.close()
        if raw_path:
            raw_path.unlink(missing_ok=True)
