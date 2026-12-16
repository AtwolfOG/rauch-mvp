import json
from unittest.mock import AsyncMock, patch
import httpx
import pytest
from main import classify_roles
from fastapi.exceptions import HTTPException

@pytest.mark.asyncio
async def test_classify_roles_no_api_key():
    with patch.dict("os.environ", {}, clear=True):
        with pytest.raises(HTTPException) as exc_info:
            await classify_roles([{"id": "s1", "text": "Hello"}])
        assert exc_info.value.status_code == 503
        assert exc_info.value.detail["code"] == "CLASSIFICATION_UNAVAILABLE"

@pytest.mark.asyncio
async def test_classify_roles_success():
    segments = [
        {"id": "s1", "text": "Hello doctor."},
        {"id": "s2", "text": "Good morning, how are you feeling today?"}
    ]
    fake_response = httpx.Response(
        status_code=200,
        json={
            "choices": [{
                "message": {
                    "content": json.dumps({
                        "labels": [
                            {"id": "s1", "speaker_role": "patient"},
                            {"id": "s2", "speaker_role": "doctor"}
                        ]
                    })
                }
            }]
        },
        request=httpx.Request("POST", "https://api.deepseek.com/chat/completions")
    )
    with patch.dict("os.environ", {"DEEPSEEK_API_KEY": "test-key"}):
        with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as mock_post:
            mock_post.return_value = fake_response
            roles = await classify_roles(segments)
            assert roles == ["patient", "doctor"]

@pytest.mark.asyncio
async def test_classify_roles_invalid_role():
    segments = [{"id": "s1", "text": "Hello."}]
    fake_response = httpx.Response(
        status_code=200,
        json={
            "choices": [{
                "message": {
                    "content": json.dumps({
                        "labels": [{"id": "s1", "speaker_role": "nurse"}] # 'nurse' is not allowed
                    })
                }
            }]
        },
        request=httpx.Request("POST", "https://api.deepseek.com/chat/completions")
    )
    with patch.dict("os.environ", {"DEEPSEEK_API_KEY": "test-key"}):
        with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as mock_post:
            mock_post.return_value = fake_response
            with pytest.raises(HTTPException) as exc_info:
                await classify_roles(segments)
            assert exc_info.value.status_code == 502
            assert exc_info.value.detail["code"] == "CLASSIFICATION_INVALID"

@pytest.mark.asyncio
async def test_classify_roles_extra_fields():
    segments = [{"id": "s1", "text": "Hello."}]
    fake_response = httpx.Response(
        status_code=200,
        json={
            "choices": [{
                "message": {
                    "content": json.dumps({
                        "labels": [{"id": "s1", "speaker_role": "patient", "extra": "forbidden"}]
                    })
                }
            }]
        },
        request=httpx.Request("POST", "https://api.deepseek.com/chat/completions")
    )
    with patch.dict("os.environ", {"DEEPSEEK_API_KEY": "test-key"}):
        with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as mock_post:
            mock_post.return_value = fake_response
            with pytest.raises(HTTPException) as exc_info:
                await classify_roles(segments)
            assert exc_info.value.status_code == 502
            assert exc_info.value.detail["code"] == "CLASSIFICATION_INVALID"

@pytest.mark.asyncio
async def test_classify_roles_missing_or_duplicate_ids():
    segments = [{"id": "s1", "text": "Hello."}, {"id": "s2", "text": "World."}]
    fake_response = httpx.Response(
        status_code=200,
        json={
            "choices": [{
                "message": {
                    "content": json.dumps({
                        "labels": [
                            {"id": "s1", "speaker_role": "patient"},
                            {"id": "s1", "speaker_role": "doctor"} # duplicate s1, missing s2
                        ]
                    })
                }
            }]
        },
        request=httpx.Request("POST", "https://api.deepseek.com/chat/completions")
    )
    with patch.dict("os.environ", {"DEEPSEEK_API_KEY": "test-key"}):
        with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as mock_post:
            mock_post.return_value = fake_response
            with pytest.raises(HTTPException) as exc_info:
                await classify_roles(segments)
            assert exc_info.value.status_code == 502
            assert exc_info.value.detail["code"] == "CLASSIFICATION_INVALID"
