import { CircleStop, ClipboardEdit, Loader2, Mic, MicOff, Pause, Play, RotateCcw, Trash2 } from 'lucide-react';

export type RecorderStatus = 'idle' | 'recording' | 'paused' | 'stopped' | 'processing';

interface AudioRecorderProps {
  status: RecorderStatus;
  recordingUrl: string;
  hasConsented: boolean;
  hasSegments: boolean;
  uploadProgress: number | null;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onProcess: () => void;
  onDiscard: () => void;
  onClear: () => void;
}

export function AudioRecorder({
  status,
  recordingUrl,
  hasConsented,
  hasSegments,
  uploadProgress,
  onStart,
  onPause,
  onResume,
  onStop,
  onProcess,
  onDiscard,
  onClear,
}: AudioRecorderProps) {
  return (
    <div className="flex flex-col items-center gap-5 lg:w-56 shrink-0">
      <div className="flex flex-col items-center gap-3 mt-4">
        {status === 'recording' ? (
          <button onClick={onPause} title="Pause" className="w-20 h-20 rounded-full bg-amber-500 text-white flex items-center justify-center shadow-lg">
            <Pause size={32} />
          </button>
        ) : status === 'paused' ? (
          <button onClick={onResume} title="Resume" className="w-20 h-20 rounded-full bg-primary text-white flex items-center justify-center shadow-lg">
            <Play size={32} />
          </button>
        ) : status === 'idle' ? (
          <button
            onClick={onStart}
            disabled={!hasConsented}
            title={hasConsented ? 'Start recording' : 'Acknowledge the data notice above to start'}
            className="w-20 h-20 rounded-full bg-primary text-white flex items-center justify-center shadow-lg disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Mic size={32} />
          </button>
        ) : status === 'processing' ? (
          <div className="w-20 h-20 rounded-full bg-blue-100 flex items-center justify-center">
            <Loader2 size={32} className="text-blue-600 animate-spin" />
          </div>
        ) : (
          <div className="w-20 h-20 rounded-full bg-surface-muted flex items-center justify-center">
            <MicOff size={32} className="text-text-muted" />
          </div>
        )}

        {status === 'recording' && (
          <div className="flex items-center gap-2 text-red-600 text-sm font-medium">
            <span className="w-2 h-2 bg-red-500 rounded-full animate-pulse" />
            Live
          </div>
        )}
        {status === 'paused' && <p className="text-amber-700 text-sm font-medium">Paused</p>}
        {status === 'processing' && (
          <p className="text-blue-700 text-sm text-center" aria-live="polite">
            {uploadProgress != null
              ? `Uploading recording… ${uploadProgress}%`
              : 'Transcribing audio and classifying speakers…'}
          </p>
        )}
      </div>

      {(status === 'recording' || status === 'paused') && (
        <button
          onClick={onStop}
          className="flex items-center gap-2 bg-error/80 hover:bg-error text-white px-4 py-2 rounded-lg text-sm"
        >
          <CircleStop size={16} />Stop
        </button>
      )}

      {recordingUrl && status === 'stopped' && (
        <div className="w-full flex flex-col gap-3">
          <audio controls src={recordingUrl} className="w-full" />
          <button
            onClick={onProcess}
            disabled={!hasConsented}
            className="flex justify-center items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-primary text-white hover:bg-primary-hover disabled:opacity-40"
          >
            <ClipboardEdit size={16} />Process Conversation
          </button>
          <button onClick={onDiscard} className="flex justify-center items-center gap-2 text-sm text-error">
            <RotateCcw size={15} />Discard and Re-record
          </button>
        </div>
      )}

      {status === 'stopped' && !recordingUrl && (
        <button onClick={onStart} className="flex items-center gap-2 bg-primary text-white px-4 py-2 rounded-lg text-sm">
          <RotateCcw size={16} />Re-record
        </button>
      )}

      {(recordingUrl || hasSegments) && (
        <button onClick={onClear} className="flex items-center gap-1 text-text-muted hover:text-error text-xs">
          <Trash2 size={13} />Clear Session
        </button>
      )}
    </div>
  );
}
