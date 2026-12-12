import { cn } from 'cn';
import {
  AlertCircle, ArrowLeft, CheckCircle2, ClipboardCopy, FileText, Loader2,
  Plus, RotateCcw, ShieldAlert,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast, Toaster } from 'sonner';
import { useConsultation } from './lib/consultationContext';
import { ConsultationApiError, processConsultation } from './lib/processConsultation';

const formatTime = (seconds: number) =>
  `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

export default function Results() {
  const navigate = useNavigate();
  const { segments, transcript, warnings, setDraft, clearSession } = useConsultation();
  const [draftStatus, setDraftStatus] = useState<'idle' | 'generating' | 'error'>('idle');
  const [draftError, setDraftError] = useState('');

  // Guard: redirect if there are no segments (direct URL access, session cleared, etc.)
  useEffect(() => {
    if (segments.length === 0) navigate('/patients/consultation', { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // R-05: Copy transcript — ROLE [mm:ss]: text, one line per segment
  const copyTranscript = useCallback(async () => {
    const text = segments
      .map(s =>
        `${s.speaker_role.toUpperCase()}${s.start_seconds != null ? ` [${formatTime(Math.floor(s.start_seconds))}]` : ''}: ${s.text}`,
      )
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Transcript copied to clipboard.');
    } catch {
      toast.error('Could not copy to clipboard. Please select and copy manually.');
    }
  }, [segments]);

  const generateDraft = async () => {
    if (draftStatus === 'generating') return;
    setDraftStatus('generating');
    setDraftError('');
    try {
      const draft = await processConsultation(transcript.join('\n'));
      setDraft(draft);
      navigate('/drafts');
    } catch (reason) {
      setDraftStatus('error');
      setDraftError(reason instanceof ConsultationApiError
        ? reason.message
        : 'Draft generation failed. Your transcript is preserved — please retry.');
    }
  };

  const startNewRecording = () => {
    clearSession();
    navigate('/patients/consultation');
  };

  if (segments.length === 0) return null;

  return (
    <div className="flex flex-col min-h-0 pb-12">
      <Toaster richColors position="top-right" />

      {/* Header */}
      <header className="border-b pb-3 mb-5 max-lg:pr-12 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('/patients/consultation')}
            className="flex items-center gap-1 text-sm text-text-muted hover:text-primary"
          >
            <ArrowLeft size={16} />Back to Consultation
          </button>
          <span className="text-text-muted">|</span>
          <h3 className="text-xl font-semibold">Transcript Results</h3>
          <span className="text-xs font-semibold px-2 py-1 rounded-full bg-emerald-100 text-emerald-800">
            Transcription complete
          </span>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={copyTranscript}
            className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm border bg-surface hover:bg-surface-muted"
          >
            <ClipboardCopy size={14} />Copy transcript
          </button>
          <button
            onClick={startNewRecording}
            className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm border bg-surface hover:bg-surface-muted"
          >
            <Plus size={14} />New recording
          </button>
        </div>
      </header>

      {/* AI label disclosure */}
      <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-2 mb-4 flex items-center gap-2 text-sm text-amber-800">
        <ShieldAlert size={15} className="shrink-0" />
        <span>Speaker labels are <strong>AI-inferred</strong> and may be inaccurate. The original Whisper text is preserved verbatim.</span>
      </div>

      {/* Server warnings */}
      {warnings.length > 0 && (
        <div className="bg-blue-50 border border-blue-200 rounded-lg px-4 py-2 mb-4 flex items-start gap-2 text-sm text-blue-800">
          <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
          <ul className="list-none space-y-0.5">
            {warnings.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        </div>
      )}

      {/* Transcript segments */}
      <div className="flex-1 overflow-y-auto rounded-xl border border-border bg-surface p-5 mb-6">
        <div className="flex flex-col gap-4">
          {segments.map(segment => (
            <div key={segment.id} className="flex gap-3">
              <span className={cn(
                'text-xs font-semibold uppercase min-w-16 mt-0.5',
                segment.speaker_role === 'doctor' ? 'text-primary' :
                segment.speaker_role === 'patient' ? 'text-emerald-700' : 'text-text-muted',
              )}>
                {segment.speaker_role}
              </span>
              <div className="flex-1">
                <p className="text-sm whitespace-pre-wrap leading-relaxed">{segment.text}</p>
                {segment.start_seconds != null && (
                  <span className="text-xs text-text-muted">
                    {formatTime(Math.floor(segment.start_seconds))}
                    {segment.end_seconds != null ? `–${formatTime(Math.floor(segment.end_seconds))}` : ''}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      <section className="border rounded-xl p-5 bg-surface">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h4 className="font-semibold text-sm flex items-center gap-2">
              <FileText size={16} className="text-primary" />Generate clinical draft
            </h4>
            <p className="text-xs text-text-muted mt-1">
              Transcript text will be sent to Anthropic to produce a draft for clinician review.
            </p>
          </div>
          {draftStatus === 'generating' ? (
            <div className="flex items-center gap-2 text-sm text-blue-700"><Loader2 size={16} className="animate-spin" />Generating draft…</div>
          ) : (
            <button onClick={generateDraft} className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-primary text-white hover:bg-primary-hover shrink-0">
              {draftStatus === 'error' ? <RotateCcw size={15} /> : <FileText size={15} />}
              {draftStatus === 'error' ? 'Retry draft' : 'Generate clinical draft'}
            </button>
          )}
        </div>
        {draftError && <div role="alert" className="mt-3 flex items-start gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2"><AlertCircle size={15} className="shrink-0 mt-0.5" />{draftError}</div>}
      </section>

    </div>
  );
}
