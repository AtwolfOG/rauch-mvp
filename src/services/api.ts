import { transcribeAudio, TranscriptionError, type TranscriptionResult, type TranscriptionErrorCode } from '../lib/transcription';
import { processConsultation, ConsultationApiError } from '../lib/processConsultation';
import type { ClinicalDraft } from '../lib/types/clinicaldraft';

export const apiClient = {
  transcribe: transcribeAudio,
  generateDraft: processConsultation,
};

export {
  TranscriptionError,
  ConsultationApiError,
};

export type {
  TranscriptionResult,
  TranscriptionErrorCode,
  ClinicalDraft,
};
