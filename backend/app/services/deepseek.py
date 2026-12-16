"""DeepSeek adapter: infer roles without changing Whisper transcript text."""

import json
import logging
import os
from contextlib import nullcontext
from time import perf_counter

import httpx

from app.errors import api_error

logger = logging.getLogger("ruach")


async def classify_roles(segments: list[dict], client: httpx.AsyncClient | None = None) -> list[str]:
    api_key = os.getenv("DEEPSEEK_API_KEY")
    if not api_key or api_key == "your_deepseek_api_key_here":
        raise api_error(503, "CLASSIFICATION_UNAVAILABLE", "Speaker classification service is not configured.")

    payload = [{"id": item["id"], "text": item["text"]} for item in segments]
    prompt = (
        "Label the speaker role for every segment in this complete medical consultation. "
        'Return JSON only with this shape: {"labels":[{"id":"s1","speaker_role":"unknown"}]}. '
        "Each speaker_role must be exactly one of doctor, patient, or unknown. "
        "Use the surrounding turns and conversational meaning: the doctor typically asks clinical questions, "
        "explains findings, or recommends care; the patient typically describes their own symptoms, history, "
        "or concerns. Do not decide from a single word or sentence alone. Use unknown when context is insufficient. "
        "Do not change, summarize, omit, or add segments or text. "
        "Input: " + json.dumps(payload, ensure_ascii=False)
    )

    client_context = httpx.AsyncClient(timeout=45) if client is None else nullcontext(client)
    async with client_context as active_client:
        for attempt in range(2):
            request_started = perf_counter()
            try:
                response = await active_client.post(
                    "https://api.deepseek.com/chat/completions",
                    headers={"Authorization": f"Bearer {api_key}"},
                    json={
                        "model": os.getenv("DEEPSEEK_MODEL", "deepseek-flash"),
                        "temperature": 0,
                        "max_tokens": min(8192, max(1024, len(segments) * 48)),
                        "response_format": {"type": "json_object"},
                        "messages": [
                            {"role": "system", "content": "Classify roles only. Never rewrite transcript text."},
                            {"role": "user", "content": prompt},
                        ],
                    },
                )
            except httpx.HTTPError:
                logger.warning("DeepSeek request failed before an HTTP response was received")
                if attempt == 1:
                    raise api_error(503, "CLASSIFICATION_UNAVAILABLE", "Speaker classification service is unavailable.")
                continue

            logger.info("pipeline stage=deepseek_request seconds=%.3f", perf_counter() - request_started)

            if response.is_error:
                should_retry = response.status_code == 429 or response.status_code >= 500
                if attempt == 1 or not should_retry:
                    logger.error("DeepSeek classification request failed (HTTP %s)", response.status_code)
                    raise api_error(502, "CLASSIFICATION_INVALID", "Speaker classification service returned an error.")
                continue

            parse_started = perf_counter()
            try:
                content = response.json()["choices"][0]["message"]["content"]
                labels = json.loads(content)["labels"]
                expected = [item["id"] for item in segments]
                if not isinstance(labels, list) or len(labels) != len(expected):
                    raise ValueError("label count mismatch")
                mapping: dict[str, str] = {}
                for entry in labels:
                    if (
                        set(entry) != {"id", "speaker_role"}
                        or entry["id"] in mapping
                        or entry["speaker_role"] not in {"doctor", "patient", "unknown"}
                    ):
                        raise ValueError("invalid label entry")
                    mapping[entry["id"]] = entry["speaker_role"]
                if set(mapping) != set(expected):
                    raise ValueError("segment ID mismatch")
                logger.info(
                    "pipeline stage=deepseek_response_validation seconds=%.3f segment_count=%d",
                    perf_counter() - parse_started,
                    len(expected),
                )
                return [mapping[segment_id] for segment_id in expected]
            except (KeyError, TypeError, ValueError, json.JSONDecodeError):
                logger.warning("DeepSeek response failed schema validation")
                if attempt == 1:
                    raise api_error(502, "CLASSIFICATION_INVALID", "Speaker classification returned invalid labels.")

    raise api_error(502, "CLASSIFICATION_INVALID", "Speaker classification failed after retries.")
