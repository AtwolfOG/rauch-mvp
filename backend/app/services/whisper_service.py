"""Persistent, hardware-aware faster-whisper transcription service."""

import logging
import os
import tempfile
from pathlib import Path
from threading import Lock
from time import perf_counter

import ctranslate2
from faster_whisper import WhisperModel
from faster_whisper.audio import decode_audio

logger = logging.getLogger("ruach")
_model: WhisperModel | None = None
_model_lock = Lock()
_model_device = "cpu"
_model_compute_type = "int8"


def get_model() -> WhisperModel:
    """Load one process-wide model; never initialize per request."""
    global _model, _model_device, _model_compute_type
    if _model is not None:
        return _model

    with _model_lock:
        if _model is not None:
            return _model

        model_size = os.getenv("WHISPER_MODEL", "small")
        default_cache = Path(__file__).resolve().parents[2] / ".cache" / "whisper-faster"
        cache_setting = os.getenv("WHISPER_CACHE_DIR")
        if cache_setting:
            cache_dir = Path(cache_setting)
        elif os.getenv("VERCEL"):
            cache_dir = Path(tempfile.gettempdir()) / "whisper-faster"
        else:
            cache_dir = default_cache
        if not cache_dir.is_absolute():
            cache_dir = Path(__file__).resolve().parents[2] / cache_dir
        cache_dir.mkdir(parents=True, exist_ok=True)

        device_setting = os.getenv("WHISPER_DEVICE", "auto").lower()
        use_cuda = device_setting == "cuda" or (
            device_setting == "auto" and ctranslate2.get_cuda_device_count() > 0
        )
        requested_device = "cuda" if use_cuda else "cpu"
        compute_override = os.getenv("WHISPER_COMPUTE_TYPE", "auto").lower()
        compute_type = ("float16" if use_cuda else "int8") if compute_override == "auto" else compute_override
        cpu_threads = max(1, int(os.getenv("WHISPER_CPU_THREADS", str(os.cpu_count() or 1))))
        started = perf_counter()

        try:
            _model = WhisperModel(
                model_size,
                device=requested_device,
                compute_type=compute_type,
                cpu_threads=cpu_threads,
                num_workers=1,
                download_root=str(cache_dir),
            )
        except (RuntimeError, ValueError):
            if requested_device != "cuda" or device_setting == "cuda":
                raise
            # Auto mode falls back only on initialization failure; model size and
            # beam settings stay unchanged, so the accuracy/model trade-off is explicit.
            logger.warning("CUDA Whisper initialization failed; falling back to CPU INT8.")
            _model = WhisperModel(
                model_size,
                device="cpu",
                compute_type="int8",
                cpu_threads=cpu_threads,
                num_workers=1,
                download_root=str(cache_dir),
            )
            requested_device, compute_type = "cpu", "int8"

        _model_device, _model_compute_type = requested_device, compute_type
        logger.info(
            "Whisper model ready model=%s device=%s compute_type=%s cpu_threads=%d load_seconds=%.3f",
            model_size, _model_device, _model_compute_type, cpu_threads, perf_counter() - started,
        )
        return _model


def transcribe_audio(audio_path: Path) -> dict:
    """Transcribe without rewriting output; preserve model timestamps."""
    model = get_model()
    decode_started = perf_counter()
    audio = decode_audio(str(audio_path), sampling_rate=16000)
    logger.info(
        "pipeline stage=audio_decode seconds=%.3f audio_seconds=%.3f",
        perf_counter() - decode_started,
        len(audio) / 16000,
    )
    started = perf_counter()
    transcribe_options = {
        "beam_size": int(os.getenv("WHISPER_BEAM_SIZE", "5")),
        "temperature": 0.0,
        "condition_on_previous_text": True,
        "vad_filter": False,
    }
    language = os.getenv("WHISPER_LANGUAGE", "").strip()
    if language:
        transcribe_options["language"] = language
    initial_prompt = os.getenv("WHISPER_INITIAL_PROMPT")
    if initial_prompt:
        transcribe_options["initial_prompt"] = initial_prompt
    segments_iter, info = model.transcribe(
        audio,
        **transcribe_options,
    )
    segments = [
        {"start": segment.start, "end": segment.end, "text": segment.text.strip()}
        for segment in segments_iter
        if segment.text.strip()
    ]
    logger.info(
        "Whisper inference complete audio_seconds=%.3f segment_count=%d inference_seconds=%.3f",
        getattr(info, "duration", 0.0) or 0.0,
        len(segments),
        perf_counter() - started,
    )
    return {"language": info.language or "unknown", "segments": segments}
