# Transcription performance report

## Baseline before faster-whisper migration

Measured locally on 2026-12-07 using the existing `small` OpenAI Whisper model.

| Item | Measured result |
| --- | ---: |
| Hardware | Intel CPU, 4 logical processors; CUDA unavailable |
| Fixture | `backend/tests/fixtures/two_speaker_30s.wav` (30 seconds of silence) |
| Model initialization | 5.205 s |
| Warm transcription call | 9.308 s |
| Detected text segments | 1 (silence fixture; no quality conclusion) |

This fixture is generated silence, not representative speech. These values are a limited compute baseline only; they do not measure upload, provider latency, classification, or medical transcription quality. The project owner’s earlier estimate of approximately three minutes for a recording was not instrumented and is not comparable to this fixture.

## Faster-whisper smoke measurement

One local run on the same 30-second silence fixture, with `small` on CPU INT8 and four threads, measured model initialization at 2.729 seconds and a warm decode-plus-transcribe call at 10.154 seconds. This single synthetic-fixture run is not enough to show a speed improvement over the 9.308-second baseline call, and it says nothing about speech accuracy or end-to-end latency. The model was cached for that measurement; this environment could not repeat it because network access to the model hub is blocked and that cache is not currently available. The benchmark helper below can collect repeatable runs once the model is present locally.

## Instrumentation added

The API logs durations for upload-to-temp, container validation/duration, audio decode, Whisper inference, DeepSeek request, DeepSeek response/schema validation, transcript validation, and end-to-end response handling. Logs include counts and timings only. They do not include transcript text, audio bytes, API credentials, or raw provider error bodies. Model load logs include model, device, compute type, CPU thread count, and elapsed time.

## Optimized pipeline

The active recognizer is `faster-whisper` 1.2.1 (CTranslate2). It loads one model during FastAPI lifespan and serializes CPU-heavy work through a one-worker executor. On CPU it uses INT8, four threads by default on this workstation, beam size 5, no VAD trimming, and keeps previous-text conditioning enabled. CUDA is selected only when CTranslate2 detects a CUDA device; auto mode falls back to CPU INT8 if CUDA model initialization fails. The same configured model size is retained during fallback.

PyAV inspects container metadata and decodes uploaded media once to 16 kHz float audio. The decoded array is passed directly to faster-whisper; the former intermediate WAV normalization and second decode are removed. Segment timestamps come from faster-whisper and transcript strings are preserved unchanged when roles are merged.

The browser requests ideal echo cancellation, noise suppression, and automatic gain control; devices/browsers may ignore unsupported preferences. Set `WHISPER_LANGUAGE` when the conversation language is known to skip automatic language detection. These steps can help but cannot restore words masked by loud noise. The recorder does not apply aggressive denoising or voice activity trimming because either can erase quiet syllables and alter exact wording.

## Benchmark status

An optimized speech speed/quality comparison is pending because the repository contains no non-sensitive speech fixture or reference transcript. The synthetic silence fixture may be used for a speed-only smoke benchmark but cannot evaluate medical vocabulary, negations, dosages, timestamps on speech, or speaker-label consistency. Do not claim the 60-second target or accuracy parity until same-audio trials on speech have been recorded and reviewed.

To benchmark an authorized speech file after the selected Whisper model has been downloaded, run from `backend/`:

```powershell
.venv/Scripts/python.exe scripts/benchmark_transcription.py path/to/authorized-audio.wav --runs 3
```

The helper reports model-load and warm inference times, hardware/runtime settings, and segment count. It never prints the transcript.

The 60-second target is not guaranteed on the available four-logical-CPU, no-CUDA machine for five minutes of speech. The measured OpenAI Whisper small baseline was 9.308 seconds for only 30 seconds of silence, before any DeepSeek call. Actual speech is compute-heavy; a GPU or faster CPU may be required. Capture cold model startup separately from warm inference.
