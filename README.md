# Ruach Scribe MVP

A local demo that records one two-person conversation in the browser, uploads it to FastAPI, transcribes it with self-hosted faster-whisper, and asks DeepSeek to infer doctor/patient/unknown roles. The existing Clinical Draft workflow remains available through the Node/Anthropic service. Sessions and audio are not saved to a database.

> **Prototype only.** Use synthetic or explicitly authorized recordings. This is not clinical decision support. Speaker roles are inferred from transcript text and may be wrong; the app does not perform voice diarization.

## Architecture

```text
Browser (React + Vite, 127.0.0.1:5173)
  POST /api/transcriptions (multipart audio)
       -> Vite proxy -> FastAPI (127.0.0.1:8000)
          -> content/size/duration validation -> temporary audio
          -> PyAV decode once -> faster-whisper -> DeepSeek role labels
          -> JSON response; temporary audio removed in finally
  /api/process-consultation -> Vite proxy -> Node/Express -> Anthropic
```

Core user flow: Dashboard → Patients/Consultation → recording and Results → Clinical Draft. The transcript remains in browser memory for the session and is lost on refresh. `GET /health` is the backend readiness route. `POST /api/transcriptions` is the transcription route; `/api/process-consultation` is the Node clinical-draft route.

## Vercel deployment

`vercel.json` configures three services: the Vite app (`app`), FastAPI transcription API (`backend`), and Express clinical-draft API (`server`). The app is public at `/`; `/api/transcriptions` and `/health` route to `backend`, while `/api/process-consultation` and `/api/health` route to `server`. The browser uses same-origin API paths, so leave `VITE_API_BASE_URL` unset or empty. No service bindings are needed because the services do not call one another.

Set `DEEPSEEK_API_KEY` and `ANTHROPIC_API_KEY` as server-side Vercel environment variables. Do not expose provider keys through `VITE_` variables. On Vercel, Whisper's model cache defaults to writable temporary storage; fresh function instances may need to download the model again. Verify model download, cold-start, function bundle-size, and execution-time limits against your Vercel plan before relying on transcription in production.

Backend code is split by responsibility:

```text
backend/
  main.py                 FastAPI app, lifecycle, HTTP orchestration
  app/
    schemas.py            Strict response models
    errors.py             Shared API error construction
    services/
      audio.py            Inspect containers and clean temporary media
      whisper_service.py  Hardware-aware model cache and transcription adapter
      deepseek.py         Role inference and response validation
```

The Dashboard, Patients, Consultation, Clinical Draft, Schedule, and Notifications pages remain routed as in the existing application. There is no session persistence or database.

## Requirements

- Python 3.11
- Node.js 20+
- A modern browser with microphone support
- Internet access on first startup to download the selected Whisper model and call DeepSeek

PyAV (installed with faster-whisper) reads supported browser audio directly; a separate FFmpeg installation or normalization pass is not required.

## Setup on Windows PowerShell

From the repository root:

```powershell
py -3.11 -m venv backend/.venv
backend/.venv/Scripts/python.exe -m pip install -r backend/requirements.txt
Copy-Item backend/.env.example backend/.env
```

Edit `backend/.env` and set a valid `DEEPSEEK_API_KEY`. Never put secrets in frontend variables or commit `.env` files. `WHISPER_MODEL=small` is the default; its model download is several hundred MB and happens on first backend startup. You can select `base` for a smaller, faster model with lower expected accuracy.

Install frontend dependencies:

```powershell
npm ci
```

## Run locally

Open three terminals at the repository root. The first two run the transcription backend and web app; the third is needed for the Clinical Draft workflow.

Terminal 1, backend:

```powershell
backend/.venv/Scripts/python.exe -m uvicorn main:app --reload --app-dir backend
```

Terminal 2, frontend:

```powershell
npm run dev
```

Terminal 3, Clinical Draft service:

```powershell
npm run server
```

Copy the root `.env.example` to `.env` and set `ANTHROPIC_API_KEY` if you use Clinical Drafts. Open `http://127.0.0.1:5173`. The browser asks for microphone permission. Record, stop, listen to the local playback, and submit. Wait for Whisper to finish loading on first startup. Check `http://127.0.0.1:8000/health` for `{"status":"ok"}`.

## Configuration

`backend/.env` is loaded explicitly by the Python service.

| Variable | Default | Purpose |
| --- | --- | --- |
| `FRONTEND_ORIGIN` | `http://localhost:5173` | Comma-separated allowed CORS origins |
| `DEEPSEEK_API_KEY` | required | Backend-only role-label API credential |
| `DEEPSEEK_MODEL` | `deepseek-flash` | Provider model identifier |
| `WHISPER_MODEL` | `small` | `tiny`, `base`, `small`, `medium`, or `large` |
| `WHISPER_CACHE_DIR` | `backend/.cache/whisper-faster` | Local CTranslate2 model cache; relative paths resolve from `backend/` |
| `WHISPER_DEVICE` | `auto` | `auto`, `cpu`, or `cuda` |
| `WHISPER_CPU_THREADS` | logical CPU count | CPU inference threads |
| `WHISPER_COMPUTE_TYPE` | `auto` (`int8` CPU / `float16` CUDA) | CTranslate2 compute type |
| `WHISPER_BEAM_SIZE` | `5` | Beam width retained for accuracy |
| `WHISPER_LANGUAGE` | auto | Set a known language code (for example, `en`) to skip language detection |
| `WHISPER_INITIAL_PROMPT` | empty | Optional context/vocabulary; use only trusted terms to avoid bias |
| `MAX_UPLOAD_MB` | `25` | Maximum upload size |
| `MAX_AUDIO_SECONDS` | `300` | Maximum audio duration |
| `STALE_FILE_SECONDS` | `3600` | Stale temporary-file cleanup age |

Frontend limits in `.env` (`VITE_MAX_UPLOAD_MB`, `VITE_MAX_AUDIO_SECONDS`) should match backend limits. Leave `VITE_API_BASE_URL` empty for the local Vite proxy.

## API contract

`POST /api/transcriptions` accepts one multipart `file`. Success returns `status`, `language`, `duration_seconds`, ordered `segments`, and `warnings`. Each segment preserves Whisper text and timestamps and adds a validated `speaker_role` (`doctor`, `patient`, or `unknown`). Errors use `{ "error": { "code": "...", "message": "..." } }`.

The service rejects unsupported, empty, corrupt, oversize, over-duration, and silent recordings. Uploads use random temporary filenames and are deleted after both success and failure. A startup and periodic sweep removes files left behind by process crashes.

## Security and deployment boundary

- Both Vite and the legacy Node service bind to loopback by default. FastAPI’s default Uvicorn bind is loopback. Keep this prototype private; it has no authentication or access control.
- CORS is limited to configured frontend origins.
- Provider credentials stay on the backend. Logs must not include transcript text, audio bytes, credentials, or raw provider response bodies.
- Temporary storage is not persistent storage, but audio is sent to the configured DeepSeek provider as transcript text for role labeling. Review consent, provider terms, retention, and applicable obligations before using sensitive data.
- Any non-local deployment requires HTTPS, authentication/access controls, infrastructure request-body limits, and a separate privacy/security review.

## Developer checks

Backend tests (external model/API calls mocked):

```powershell
Set-Location backend
..\.venv\Scripts\python.exe -m pytest
Set-Location ..
```

Frontend checks:

```powershell
npm run test
npm run lint
npm run build
```
