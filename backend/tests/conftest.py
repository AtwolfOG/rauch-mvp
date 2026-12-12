import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from fastapi.testclient import TestClient
from main import app, get_model, classify_roles

@pytest.fixture
def client():
    return TestClient(app)

@pytest.fixture
def mock_whisper_model():
    model = MagicMock()
    model.transcribe.return_value = {
        "language": "en",
        "segments": [
            {"start": 0.0, "end": 2.5, "text": "Hello doctor, I have an earache."},
            {"start": 3.0, "end": 5.2, "text": "Let me take a look at your ear."}
        ]
    }
    return model
