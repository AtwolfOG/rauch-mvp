"""Audio container inspection and temporary-file cleanup."""

import logging
import statistics
import time
from pathlib import Path

import av

logger = logging.getLogger("ruach")


def inspect_audio(path: Path) -> float:
    """Inspect container metadata, falling back to audio packet timestamps.

    Browser MediaRecorder files commonly omit container duration metadata. Reading
    compressed packet timestamps recovers duration without decoding the audio.
    """
    with av.open(str(path), mode="r") as container:
        audio_streams = container.streams.audio
        if not audio_streams:
            raise ValueError("The upload has no audio stream.")

        duration = container.duration / av.time_base if container.duration is not None else None
        if duration is not None and duration > 0:
            return float(duration)

        for stream in audio_streams:
            if stream.duration is not None and stream.time_base is not None:
                duration = float(stream.duration * stream.time_base)
                if duration > 0:
                    return duration

        packet_starts: list[float] = []
        packet_ends: list[float] = []
        packet_spans: list[float] = []
        audio_stream_indexes = {stream.index for stream in audio_streams}
        for packet in container.demux(audio_streams):
            if packet.stream.index not in audio_stream_indexes or packet.pts is None:
                continue
            time_base = packet.time_base or packet.stream.time_base
            if time_base is None:
                continue
            start = float(packet.pts * time_base)
            packet_starts.append(start)
            if packet.duration and packet.duration > 0:
                span = float(packet.duration * time_base)
                packet_spans.append(span)
                packet_ends.append(start + span)

        if packet_starts:
            start = min(packet_starts)
            if packet_ends:
                end = max(packet_ends)
            else:
                # Some containers omit the last packet duration. Estimate its
                # short tail from the median packet interval, never from filename
                # or client-provided metadata.
                unique_starts = sorted(set(packet_starts))
                intervals = [
                    later - earlier
                    for earlier, later in zip(unique_starts, unique_starts[1:])
                    if later > earlier
                ]
                tail = statistics.median(packet_spans or intervals) if (packet_spans or intervals) else 0.0
                end = max(packet_starts) + tail
            duration = end - start
        if duration is None or duration <= 0:
            raise ValueError("Audio duration is unavailable.")
        return float(duration)


def cleanup_stale_files(directory: Path, older_than_seconds: int) -> None:
    """Best-effort removal of temp uploads left behind by a process crash."""
    cutoff = time.time() - older_than_seconds
    try:
        for path in directory.iterdir():
            try:
                if path.is_file() and path.stat().st_mtime < cutoff:
                    path.unlink(missing_ok=True)
            except OSError:
                logger.warning("Could not remove stale temporary file %s", path.name)
    except OSError:
        logger.exception("Could not inspect temporary upload directory")
