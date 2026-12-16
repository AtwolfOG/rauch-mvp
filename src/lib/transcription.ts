import type { TranscriptSegment } from './consultationContext';

// R-02: Error codes matching the backend contract (section 6 of the PRD).
export type TranscriptionErrorCode =
  | 'INVALID_AUDIO'
  | 'UNSUPPORTED_MEDIA'
  | 'FILE_TOO_LARGE'
  | 'AUDIO_TOO_LONG'
  | 'NO_SPEECH'
  | 'TRANSCRIPTION_FAILED'
  | 'CLASSIFICATION_INVALID'
  | 'CLASSIFICATION_UNAVAILABLE'
  | 'INTERNAL_ERROR'
  | 'NETWORK_ERROR';

export class TranscriptionError extends Error {
  readonly code: TranscriptionErrorCode;
  constructor(message: string, code: TranscriptionErrorCode = 'INTERNAL_ERROR') {
    super(message);
    this.name = 'TranscriptionError';
    this.code = code;
  }
}

export interface TranscriptionResult {
  status: 'completed' | 'success';
  language: string;
  duration_seconds: number;
  segments: TranscriptSegment[];
  warnings: string[];
}

export type UploadProgress = (percent: number | null) => void;

function postWithUploadProgress(url: string, body: FormData, onProgress: UploadProgress): Promise<Response> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', url);
    request.timeout = 300_000;
    request.responseType = 'text';
    request.upload.addEventListener('progress', event => {
      onProgress(event.lengthComputable ? Math.round((event.loaded / event.total) * 100) : null);
    });
    request.upload.addEventListener('load', () => onProgress(null));
    request.addEventListener('load', () => {
      try {
        resolve(new Response(request.responseText, {
          status: request.status,
          statusText: request.statusText,
          headers: { 'Content-Type': request.getResponseHeader('Content-Type') ?? 'application/json' },
        }));
      } catch {
        reject(new Error('Could not read the transcription response.'));
      }
    });
    request.addEventListener('error', () => reject(new Error('Network request failed.')));
    request.addEventListener('timeout', () => reject(new Error('Transcription request timed out.')));
    onProgress(0);
    request.send(body);
  });
}

/** Parse the unified error contract: {"error":{"code":"...","message":"..."}} */
function parseApiError(data: unknown): { code: TranscriptionErrorCode; message: string } | undefined {
  if (typeof data !== 'object' || data === null || !('error' in data)) return undefined;
  const err = (data as { error: unknown }).error;
  if (typeof err !== 'object' || err === null) return undefined;
  const code = 'code' in err && typeof (err as { code: unknown }).code === 'string'
    ? (err as { code: string }).code as TranscriptionErrorCode
    : 'INTERNAL_ERROR';
  const message = 'message' in err && typeof (err as { message: unknown }).message === 'string'
    ? (err as { message: string }).message
    : 'Audio processing failed. Please retry.';
  return { code, message };
}

// R-04: Read limits from env vars; fall back to defaults matching the backend.
const MAX_BYTES = Number(import.meta.env.VITE_MAX_UPLOAD_MB ?? 25) * 1024 * 1024;

export async function transcribeAudio(blob: Blob, onUploadProgress?: UploadProgress): Promise<TranscriptionResult> {
  if (!blob.size) {
    throw new TranscriptionError('The recording is empty. Record some audio and try again.', 'INVALID_AUDIO');
  }
  if (blob.size > MAX_BYTES) {
    const mb = Math.round(MAX_BYTES / (1024 * 1024));
    throw new TranscriptionError(`Recording exceeds the ${mb} MB upload limit.`, 'FILE_TOO_LARGE');
  }

  const form = new FormData();
  const ext = blob.type.includes('mp4') ? 'mp4' : blob.type.includes('ogg') ? 'ogg' : 'webm';
  form.append('file', blob, `consultation.${ext}`);

  // R-04: use VITE_API_BASE_URL (empty = rely on Vite dev proxy)
  const base = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';

  let response: Response;
  try {
    response = onUploadProgress
      ? await postWithUploadProgress(`${base}/api/transcriptions`, form, onUploadProgress)
      : await fetch(`${base}/api/transcriptions`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(300_000),
      });
  } catch {
    throw new TranscriptionError(
      'Could not reach the transcription service. Your recording is still available to retry.',
      'NETWORK_ERROR',
    );
  }

  const data: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const parsed = parseApiError(data);
    // Route user based on code
    throw new TranscriptionError(
      parsed?.message ?? 'Audio processing failed. Please retry.',
      parsed?.code ?? 'INTERNAL_ERROR',
    );
  }

  // Validate success shape
  if (
    typeof data !== 'object' || data === null ||
    !('status' in data) || !['completed', 'success'].includes(String((data as { status: unknown }).status)) ||
    !('language' in data) || typeof (data as { language: unknown }).language !== 'string' ||
    !('duration_seconds' in data) || typeof (data as { duration_seconds: unknown }).duration_seconds !== 'number' ||
    !('segments' in data) || !Array.isArray((data as { segments: unknown }).segments) ||
    !('warnings' in data) || !Array.isArray((data as { warnings: unknown }).warnings)
  ) {
    throw new TranscriptionError('The transcription service returned an invalid response.', 'INTERNAL_ERROR');
  }

  const segments = (data as { segments: unknown[] }).segments;
  const ids = new Set<string>();
  for (const segment of segments) {
    if (
      typeof segment !== 'object' || segment === null ||
      !('id' in segment) || typeof (segment as { id: unknown }).id !== 'string' ||
      ids.has((segment as { id: string }).id) ||
      !('text' in segment) || typeof (segment as { text: unknown }).text !== 'string' ||
      !('speaker_role' in segment) || !['doctor', 'patient', 'unknown'].includes(String((segment as { speaker_role: unknown }).speaker_role)) ||
      !('start_seconds' in segment) || ((segment as { start_seconds: unknown }).start_seconds !== null && typeof (segment as { start_seconds: unknown }).start_seconds !== 'number') ||
      !('end_seconds' in segment) || ((segment as { end_seconds: unknown }).end_seconds !== null && typeof (segment as { end_seconds: unknown }).end_seconds !== 'number')
    ) {
      throw new TranscriptionError('The transcription service returned invalid segment data.', 'INTERNAL_ERROR');
    }
    ids.add((segment as { id: string }).id);
  }

  return data as TranscriptionResult;
}
