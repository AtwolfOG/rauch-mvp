"""Validated HTTP response models for the transcription API."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class Segment(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    start_seconds: float | None
    end_seconds: float | None
    speaker_role: Literal["doctor", "patient", "unknown"]
    text: str


class TranscriptionResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["completed", "success"] = "completed"
    language: str
    duration_seconds: float = Field(ge=0)
    segments: list[Segment]
    warnings: list[str]
