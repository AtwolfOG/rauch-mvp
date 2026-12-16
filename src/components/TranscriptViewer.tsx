import { cn } from 'cn';
import { CheckCircle2, Mic } from 'lucide-react';
import type { TranscriptSegment } from '../lib/consultationContext';

interface TranscriptViewerProps {
  segments: TranscriptSegment[];
  maxMinutes?: number;
}

const formatTime = (seconds: number) =>
  `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

export function TranscriptViewer({ segments, maxMinutes = 5 }: TranscriptViewerProps) {
  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="flex items-center justify-between mb-2">
        <h4 className="text-eyebrow">Transcript</h4>
        {segments.length > 0 && (
          <span className="flex items-center gap-1 text-xs text-text-muted">
            <CheckCircle2 size={13} /> Whisper transcript · original text
          </span>
        )}
      </div>
      <div className="flex-1 min-h-64 overflow-y-auto rounded-xl border border-border bg-surface p-5">
        {segments.length ? (
          <div className="flex flex-col gap-4">
            {segments.map(segment => (
              <div key={segment.id} className="flex gap-3">
                <span
                  className={cn(
                    'text-xs font-semibold uppercase min-w-16',
                    segment.speaker_role === 'doctor'
                      ? 'text-primary'
                      : segment.speaker_role === 'patient'
                      ? 'text-emerald-700'
                      : 'text-text-muted',
                  )}
                >
                  {segment.speaker_role}
                </span>
                <div>
                  <p className="text-sm whitespace-pre-wrap">{segment.text}</p>
                  {segment.start_seconds != null && (
                    <span className="text-xs text-text-muted">
                      {formatTime(Math.floor(segment.start_seconds))}
                      {segment.end_seconds != null
                        ? `–${formatTime(Math.floor(segment.end_seconds))}`
                        : ''}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="h-full min-h-56 flex flex-col items-center justify-center text-center text-text-muted">
            <Mic size={32} className="mb-3 opacity-30" />
            <p className="text-sm">Your Whisper transcript will appear here after processing.</p>
            <p className="text-xs mt-1">Record up to {maxMinutes} minutes, then review the audio before submission.</p>
          </div>
        )}
      </div>
      <p className="text-xs text-text-muted mt-3">
        Speaker identification is an AI inference, not verified identity. Audio is sent to the configured transcription backend.
      </p>
    </div>
  );
}
