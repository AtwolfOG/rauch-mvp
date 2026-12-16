import io
from unittest.mock import patch
from fastapi.testclient import TestClient
from main import app

client = TestClient(app)

@patch("main._inspect_audio", return_value=12.5)
@patch("main._run_whisper")
@patch("main.classify_roles")
def test_transcription_preserves_whisper_text(mock_classify, mock_whisper, mock_inspect):
    original_whisper_text_1 = "Doctor, my shoulder has been aching since Tuesday."
    original_whisper_text_2 = "Can you raise your arm above your head for me?"
    mock_whisper.return_value = {
        "language": "en",
        "segments": [
            {"start": 0.0, "end": 4.5, "text": f"  {original_whisper_text_1}  "},
            {"start": 5.0, "end": 8.2, "text": original_whisper_text_2}
        ]
    }
    mock_classify.return_value = ["patient", "doctor"]

    response = client.post(
        "/api/transcriptions",
        files={"file": ("consultation.webm", io.BytesIO(b"dummy-audio-content"), "audio/webm")}
    )

    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "completed"
    assert data["language"] == "en"
    assert len(data["segments"]) == 2

    assert data["segments"][0]["text"] == original_whisper_text_1
    assert data["segments"][0]["speaker_role"] == "patient"
    assert data["segments"][0]["start_seconds"] == 0.0
    assert data["segments"][0]["end_seconds"] == 4.5

    assert data["segments"][1]["text"] == original_whisper_text_2
    assert data["segments"][1]["speaker_role"] == "doctor"
    assert data["segments"][1]["start_seconds"] == 5.0
    assert data["segments"][1]["end_seconds"] == 8.2
