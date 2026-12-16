"""Measure Whisper model startup and warm transcription time on a local audio file.

Example (run from backend/):
    .venv/Scripts/python.exe scripts/benchmark_transcription.py path/to/authorized.wav --runs 3

The report intentionally omits transcript text. Use only authorized audio and review
quality separately against a trusted reference transcript.
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import statistics
import sys
import time
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

import ctranslate2
from dotenv import load_dotenv

from app.services.audio import inspect_audio
from app.services.whisper_service import get_model, transcribe_audio


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("audio", type=Path, help="Authorized audio file to benchmark")
    parser.add_argument("--runs", type=int, default=3, help="Warm inference repetitions")
    parser.add_argument("--model", default=os.getenv("WHISPER_MODEL", "small"))
    args = parser.parse_args()
    if args.runs < 1:
        parser.error("--runs must be at least 1")
    load_dotenv(BACKEND_DIR / ".env")
    audio_path = args.audio.resolve(strict=True)
    duration = inspect_audio(audio_path)

    os.environ["WHISPER_MODEL"] = args.model
    started = time.perf_counter()
    get_model()
    model_load_seconds = time.perf_counter() - started

    trials: list[float] = []
    segment_count = 0
    for _ in range(args.runs):
        started = time.perf_counter()
        result = transcribe_audio(audio_path)
        trials.append(time.perf_counter() - started)
        segment_count = len(result["segments"])

    print(json.dumps({
        "model": args.model,
        "device": os.getenv("WHISPER_DEVICE", "auto"),
        "compute_type": os.getenv("WHISPER_COMPUTE_TYPE", "auto"),
        "cpu_threads": os.getenv("WHISPER_CPU_THREADS", str(os.cpu_count() or 1)),
        "logical_cpus": os.cpu_count(),
        "cuda_devices": ctranslate2.get_cuda_device_count(),
        "platform": platform.platform(),
        "audio_seconds": round(duration, 3),
        "model_load_seconds": round(model_load_seconds, 3),
        "warm_trials_seconds": [round(value, 3) for value in trials],
        "warm_mean_seconds": round(statistics.mean(trials), 3),
        "warm_median_seconds": round(statistics.median(trials), 3),
        "segment_count": segment_count,
        "transcript_included": False,
    }, indent=2))


if __name__ == "__main__":
    main()
