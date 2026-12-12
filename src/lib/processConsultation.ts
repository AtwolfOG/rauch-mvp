import type { ClinicalDraft } from './types/clinicaldraft';
import { isClinicalDraft } from './types/clinicaldraft';

export class ConsultationApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConsultationApiError';
  }
}

/** Parse the unified error contract: {"error":{"code":"...","message":"..."}} */
function getApiErrorMessage(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || !('error' in value)) return undefined;
  const err = (value as { error: unknown }).error;
  // New shape: {error: {code, message}}
  if (typeof err === 'object' && err !== null && 'message' in err && typeof (err as { message: unknown }).message === 'string') {
    return (err as { message: string }).message;
  }
  // Legacy shape: {error: "string"} — kept for safety during transition
  if (typeof err === 'string') return err;
  return undefined;
}

export async function processConsultation(transcript: string): Promise<ClinicalDraft> {
  const base = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';
  const response = await fetch(`${base}/api/process-consultation`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ transcript }),
    signal: AbortSignal.timeout(60_000),
  });

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new ConsultationApiError('The server returned an invalid response. Please try again.');
  }

  if (!response.ok) {
    throw new ConsultationApiError(
      getApiErrorMessage(data) ?? 'Consultation processing failed. Please try again.',
    );
  }

  if (
    typeof data !== 'object' ||
    data === null ||
    !('draft' in data) ||
    !isClinicalDraft((data as { draft: unknown }).draft)
  ) {
    throw new ConsultationApiError('The server returned an incomplete draft. Please try again.');
  }

  return (data as { draft: ClinicalDraft }).draft;
}
