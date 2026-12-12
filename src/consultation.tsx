import { cn } from 'cn';
import { AlertCircle, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast, Toaster } from 'sonner';
import { useConsultation } from './lib/consultationContext';
import { transcribeAudio, TranscriptionError, type TranscriptionErrorCode } from './lib/transcription';
import { AudioRecorder } from './components/AudioRecorder';
import { TranscriptViewer } from './components/TranscriptViewer';

type Status = 'idle' | 'recording' | 'paused' | 'stopped' | 'processing';

// R-04: read limits from env vars; defaults must match backend
const LIMIT_SECONDS = Number(import.meta.env.VITE_MAX_AUDIO_SECONDS ?? 300);
const LIMIT_MB = Number(import.meta.env.VITE_MAX_UPLOAD_MB ?? 25);
const LIMIT_BYTES = LIMIT_MB * 1024 * 1024;

const formatTime = (seconds: number) =>
  `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** Map error codes to user-facing routing hints. */
function errorActionHint(code: TranscriptionErrorCode): string {
  switch (code) {
    case 'FILE_TOO_LARGE':
    case 'AUDIO_TOO_LONG':
      return ' Discard and record a shorter consultation.';
    case 'UNSUPPORTED_MEDIA':
    case 'INVALID_AUDIO':
      return ' Discard the recording and try again.';
    case 'NO_SPEECH':
      return ' Retry with a clearer recording.';
    case 'TRANSCRIPTION_FAILED':
    case 'CLASSIFICATION_INVALID':
    case 'CLASSIFICATION_UNAVAILABLE':
    case 'NETWORK_ERROR':
      return ' Your local recording is available to retry.';
    default:
      return ' Your local recording is available to retry.';
  }
}

export default function Consultation() {
  const navigate = useNavigate();
  const {
    setTranscript, setSegments, setWarnings, setAudioBlob, setConsented,
    segments, hasConsented,
  } = useConsultation();

  const [status, setStatus] = useState<Status>(() => segments.length > 0 ? 'stopped' : 'idle');
  const [elapsed, setElapsed] = useState(0);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [recordingUrl, setRecordingUrl] = useState('');
  const [showClear, setShowClear] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const discardRecordingRef = useRef(false);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const blobRef = useRef<Blob | null>(null);
  const busyRef = useRef(false);

  // ── Stream cleanup ───────────────────────────────────────────────────────
  const releaseStream = useCallback(() => {
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
  }, []);

  const finishRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    releaseStream();
    setStatus('stopped');
  }, [releaseStream]);

  // ── Timer — D-06 fix: side effects in a separate useEffect, not inside the updater ──
  useEffect(() => {
    if (status !== 'recording') return;
    const timer = window.setInterval(() => setElapsed(v => Math.min(v + 1, LIMIT_SECONDS)), 1000);
    return () => window.clearInterval(timer);
  }, [status]);

  useEffect(() => {
    if (status === 'recording' && elapsed >= LIMIT_SECONDS) {
      window.setTimeout(finishRecording, 0);
      toast.error(`Maximum recording time reached (${LIMIT_SECONDS / 60} minutes).`);
    }
  }, [elapsed, status, finishRecording]);

  // Cleanup on unmount
  useEffect(
    () => () => { releaseStream(); if (recordingUrl) URL.revokeObjectURL(recordingUrl); },
    [releaseStream, recordingUrl],
  );

  // ── Recording actions ────────────────────────────────────────────────────
  const start = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          noiseSuppression: { ideal: true },
          echoCancellation: { ideal: true },
          autoGainControl: { ideal: true },
        },
      });
      streamRef.current = stream;
      const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find(
        type => MediaRecorder.isTypeSupported(type),
      );
      if (!mimeType) throw new Error('This browser does not support a compatible audio recording format.');
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream, { mimeType });
      recorderRef.current = recorder;
      discardRecordingRef.current = false;
      recorder.ondataavailable = event => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = () => {
        if (discardRecordingRef.current) return;
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType });
        if (blob.size > LIMIT_BYTES) {
          setError(`Recording exceeds the ${LIMIT_MB} MB upload limit. Please discard and record a shorter consultation.`);
          blobRef.current = null;
          return;
        }
        blobRef.current = blob;
        setAudioBlob(blob);
        setRecordingUrl(prev => { if (prev) URL.revokeObjectURL(prev); return URL.createObjectURL(blob); });
      };
      recorder.start(1000);
      setElapsed(0);
      setStatus('recording');
    } catch (reason) {
      releaseStream();
      const denied = reason instanceof DOMException &&
        (reason.name === 'NotAllowedError' || reason.name === 'PermissionDeniedError');
      setError(
        denied
          ? 'Microphone access was denied. Allow microphone access in your browser site settings, then try again.'
          : reason instanceof Error ? reason.message : 'Could not start the microphone.',
      );
    }
  };

  const pause = () => { if (recorderRef.current?.state === 'recording') { recorderRef.current.pause(); setStatus('paused'); } };
  const resume = () => { if (recorderRef.current?.state === 'paused') { recorderRef.current.resume(); setStatus('recording'); } };

  const discard = () => {
    discardRecordingRef.current = true;
    if (status === 'recording' || status === 'paused') finishRecording();
    blobRef.current = null;
    chunksRef.current = [];
    setAudioBlob(null);
    setTranscript([]);
    setSegments([]);
    setWarnings([]);
    setElapsed(0);
    setRecordingUrl(url => { if (url) URL.revokeObjectURL(url); return ''; });
    setStatus('idle');
    setError('');
    setShowClear(false);
  };

  // ── Process — R-06: reuses blobRef, never re-runs on retry ──────────────
  const process = async () => {
    if (busyRef.current) return;
    const blob = blobRef.current;
    if (!blob?.size) { setError('The recording is empty. Please record audio before processing.'); return; }
    if (blob.size > LIMIT_BYTES) { setError(`Recording exceeds the ${LIMIT_MB} MB upload limit.`); return; }
    busyRef.current = true;
    setStatus('processing');
    setError('');
    try {
      const result = await transcribeAudio(blob, setUploadProgress);
      setSegments(result.segments);
      setWarnings(result.warnings);
      const lines = result.segments.map(
        seg => `${seg.speaker_role.toUpperCase()}${seg.start_seconds == null ? '' : ` [${formatTime(Math.floor(seg.start_seconds))}]`}: ${seg.text}`,
      );
      setTranscript(lines);
      navigate('/results');
    } catch (reason) {
      setStatus('stopped');
      const code = reason instanceof TranscriptionError ? reason.code : 'INTERNAL_ERROR';
      const msg = reason instanceof TranscriptionError ? reason.message : 'Processing failed.';
      setError(msg + errorActionHint(code));
    } finally {
      setUploadProgress(null);
      busyRef.current = false;
    }
  };

  const statusBadge = ({
    idle: ['Ready', 'bg-surface-muted text-text-muted'],
    recording: ['Recording', 'bg-red-100 text-red-700'],
    paused: ['Paused', 'bg-amber-100 text-amber-700'],
    stopped: ['Stopped — Ready to Process', 'bg-emerald-100 text-emerald-700'],
    processing: ['Processing…', 'bg-blue-100 text-blue-700'],
  } as const)[status];

  return (
    <div className="flex flex-col min-h-0">
      <Toaster richColors position="top-right" />

      {/* R-07: Privacy / consent gate — shown until ticked */}
      {!hasConsented && (
        <div className="bg-blue-50 border border-blue-200 rounded-lg px-4 py-4 mb-4">
          <div className="flex items-start gap-3">
            <ShieldCheck size={18} className="text-blue-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="text-sm font-semibold text-blue-800">Before you start — data notice</p>
              <p className="text-xs text-blue-700 mt-1">
                This prototype is for <strong>synthetic or authorised recordings only</strong>.
                Audio is processed by the local transcription backend. Transcript text is sent to
                <strong> DeepSeek</strong> for speaker-role labelling. No data is stored after your session ends.
              </p>
              <label className="flex items-center gap-2 mt-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  className="accent-primary w-4 h-4"
                  onChange={e => setConsented(e.target.checked)}
                />
                <span className="text-sm text-blue-800">
                  I confirm this is a synthetic or authorised recording, and I understand how data is processed.
                </span>
              </label>
            </div>
          </div>
        </div>
      )}

      <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-2 mb-4 flex items-center gap-2 text-sm text-amber-800">
        <TriangleAlert size={15} />
        <span><strong>Session data is temporary.</strong> Audio and transcript are held for this session only. Speaker labels are AI-inferred and may be inaccurate.</span>
      </div>

      <header className="border-b pb-3 mb-6 max-lg:pr-12">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h3 className="text-xl font-semibold">Consultation</h3>
            <span className={cn('text-xs font-semibold px-3 py-1 rounded-full', statusBadge[1])}>{statusBadge[0]}</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-2xl font-mono font-bold tabular-nums text-primary">{formatTime(elapsed)}</span>
            <span className="text-sm text-text-muted">{new Date().toLocaleDateString()}</span>
          </div>
        </div>
      </header>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 mb-4 flex gap-3">
          <AlertCircle size={18} className="text-red-600 shrink-0" />
          <div>
            <p className="text-sm font-semibold text-red-700">
              {error.toLowerCase().includes('microphone') ? 'Microphone Access' : 'Processing Error'}
            </p>
            <p className="text-sm text-red-600">{error}</p>
          </div>
        </div>
      )}

      <div className="flex flex-col lg:flex-row gap-6 flex-1 min-h-0">
        <AudioRecorder
          status={status}
          recordingUrl={recordingUrl}
          hasConsented={hasConsented}
          hasSegments={segments.length > 0}
          uploadProgress={uploadProgress}
          onStart={start}
          onPause={pause}
          onResume={resume}
          onStop={finishRecording}
          onProcess={process}
          onDiscard={discard}
          onClear={() => setShowClear(true)}
        />

        <TranscriptViewer
          segments={segments}
          maxMinutes={LIMIT_SECONDS / 60}
        />
      </div>

      {showClear && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-surface rounded-xl shadow-2xl p-6 max-w-sm w-full border border-border">
            <h4 className="font-semibold">Clear consultation session?</h4>
            <p className="text-sm text-text-muted mt-2">The local recording and transcript will be removed.</p>
            <div className="flex gap-3 justify-end mt-5">
              <button onClick={() => setShowClear(false)} className="px-4 py-2 rounded-lg border border-border text-sm">Cancel</button>
              <button onClick={discard} className="px-4 py-2 rounded-lg bg-error text-white text-sm">Clear Session</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
