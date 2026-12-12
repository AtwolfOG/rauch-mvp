import { createContext, useContext, useState } from 'react';
import type { ReactNode } from 'react';
import type { ClinicalDraft } from './types/clinicaldraft';

export interface TranscriptSegment {
  id: string;
  start_seconds: number | null;
  end_seconds: number | null;
  speaker_role: 'doctor' | 'patient' | 'unknown';
  text: string;
}

interface ConsultationContextValue {
  transcript: string[];
  segments: TranscriptSegment[];
  warnings: string[];
  audioBlob: Blob | null;
  draft: ClinicalDraft | null;
  hasConsented: boolean;
  setTranscript: (transcript: string[]) => void;
  setSegments: (segments: TranscriptSegment[]) => void;
  setWarnings: (warnings: string[]) => void;
  setAudioBlob: (blob: Blob | null) => void;
  setDraft: (draft: ClinicalDraft | null) => void;
  setConsented: (value: boolean) => void;
  clearSession: () => void;
}

const ConsultationContext = createContext<ConsultationContextValue | null>(null);

export function ConsultationProvider({ children }: { children: ReactNode }) {
  const [transcript, setTranscript] = useState<string[]>([]);
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [draft, setDraft] = useState<ClinicalDraft | null>(null);
  const [hasConsented, setConsented] = useState(false);

  const clearSession = () => {
    setTranscript([]);
    setSegments([]);
    setWarnings([]);
    setAudioBlob(null);
    setDraft(null);
    // Consent persists for the browser session — user does not need to re-tick per recording
  };

  return (
    <ConsultationContext.Provider
      value={{
        transcript, segments, warnings, audioBlob, draft, hasConsented,
        setTranscript, setSegments, setWarnings, setAudioBlob, setDraft, setConsented,
        clearSession,
      }}
    >
      {children}
    </ConsultationContext.Provider>
  );
}

export function useConsultation(): ConsultationContextValue {
  const ctx = useContext(ConsultationContext);
  if (!ctx) {
    throw new Error('useConsultation must be used inside ConsultationProvider');
  }
  return ctx;
}
