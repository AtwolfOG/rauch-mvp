import io
from unittest.mock import MagicMock, patch
import pytest
from fastapi.testclient import TestClient
from main import app

client = TestClient(app)

def test_unsupported_media_type():
    response = client.post(
        "/api/transcriptions",
        files={"file": ("test.txt", io.BytesIO(b"not audio"), "text/plain")}
    )
    assert response.status_code == 415
    data = response.json()
    assert "error" in data
    assert data["error"]["code"] == "UNSUPPORTED_MEDIA"
    assert "message" in data["error"]

def test_empty_audio_file():
    response = client.post(
        "/api/transcriptions",
        files={"file": ("test.wav", io.BytesIO(b""), "audio/wav")}
    )
    assert response.status_code == 400
    data = response.json()
    assert "error" in data
    assert data["error"]["code"] == "INVALID_AUDIO"

def test_file_too_large():
    with patch("main.MAX_BYTES", 100):
        response = client.post(
            "/api/transcriptions",
            files={"file": ("test.wav", io.BytesIO(b"a" * 150), "audio/wav")}
        )
        assert response.status_code == 413
        data = response.json()
        assert data["error"]["code"] == "FILE_TOO_LARGE"

@patch("main._inspect_audio", side_effect=ValueError("no audio stream"))
def test_no_audio_stream(mock_inspect):
    response = client.post(
        "/api/transcriptions",
        files={"file": ("test.wav", io.BytesIO(b"corrupt-data"), "audio/wav")}
    )
    assert response.status_code == 400
    data = response.json()
    assert data["error"]["code"] == "INVALID_AUDIO"

@patch("main._inspect_audio", return_value=350.0)
def test_audio_too_long(mock_inspect):
    with patch("main.MAX_SECONDS", 300):
        response = client.post(
            "/api/transcriptions",
            files={"file": ("test.wav", io.BytesIO(b"dummy"), "audio/wav")}
        )
        assert response.status_code == 413
        data = response.json()
        assert data["error"]["code"] == "AUDIO_TOO_LONG"

@patch("main._inspect_audio", return_value=10.0)
@patch("main._run_whisper", return_value={"segments": [], "language": "en"})
def test_no_speech(mock_whisper, mock_inspect):
    response = client.post(
        "/api/transcriptions",
        files={"file": ("test.wav", io.BytesIO(b"dummy"), "audio/wav")}
    )
    assert response.status_code == 422
    data = response.json()
    assert data["error"]["code"] == "NO_SPEECH"

@patch("main._inspect_audio", return_value=10.0)
@patch("main._run_whisper", side_effect=Exception("Whisper crash"))
def test_transcription_failed(mock_whisper, mock_inspect):
    response = client.post(
        "/api/transcriptions",
        files={"file": ("test.wav", io.BytesIO(b"dummy"), "audio/wav")}
    )
    assert response.status_code == 502
    data = response.json()
    assert data["error"]["code"] == "TRANSCRIPTION_FAILED"

@patch("main._inspect_audio", return_value=10.0)
@patch("main._run_whisper", return_value={"segments": [{"start": 0, "end": 2, "text": "Hello"}], "language": "en"})
@patch("main.classify_roles")
def test_classification_unavailable(mock_classify, mock_whisper, mock_inspect):
    from main import api_error
    mock_classify.side_effect = api_error(503, "CLASSIFICATION_UNAVAILABLE", "Unavailable")
    response = client.post(
        "/api/transcriptions",
        files={"file": ("test.wav", io.BytesIO(b"dummy"), "audio/wav")}
    )
    assert response.status_code == 200
    data = response.json()
    assert data["segments"][0]["speaker_role"] == "unknown"
    assert "all labels are unknown" in data["warnings"][-1]

@patch("main._inspect_audio", return_value=10.0)
@patch("main._run_whisper", return_value={"segments": [{"start": 0, "end": 2, "text": "Hello"}], "language": "en"})
@patch("main.classify_roles")
def test_classification_invalid(mock_classify, mock_whisper, mock_inspect):
    from main import api_error
    mock_classify.side_effect = api_error(502, "CLASSIFICATION_INVALID", "Invalid labels")
    response = client.post(
        "/api/transcriptions",
        files={"file": ("test.wav", io.BytesIO(b"dummy"), "audio/wav")}
    )
    assert response.status_code == 200
    data = response.json()
    assert data["segments"][0]["speaker_role"] == "unknown"

def test_health_check():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
