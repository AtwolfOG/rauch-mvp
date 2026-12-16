import { describe, it, expect, vi, beforeEach } from 'vitest';
import { transcribeAudio, TranscriptionError } from '../lib/transcription';

describe('transcribeAudio', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('throws INVALID_AUDIO for an empty blob', async () => {
    const emptyBlob = new Blob([], { type: 'audio/webm' });
    await expect(transcribeAudio(emptyBlob)).rejects.toThrowError(TranscriptionError);
    await expect(transcribeAudio(emptyBlob)).rejects.toMatchObject({
      code: 'INVALID_AUDIO',
    });
  });

  it('throws FILE_TOO_LARGE for blobs exceeding the limit', async () => {
    // 26 MB blob
    const largeBlob = new Blob([new Uint8Array(26 * 1024 * 1024)], { type: 'audio/webm' });
    await expect(transcribeAudio(largeBlob)).rejects.toMatchObject({
      code: 'FILE_TOO_LARGE',
    });
  });

  it('handles network failure with NETWORK_ERROR code', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network offline'));
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm' });

    await expect(transcribeAudio(blob)).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      message: expect.stringContaining('Could not reach the transcription service'),
    });
  });

  it('parses structured API errors matching the error contract', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'NO_SPEECH',
            message: 'No speech was detected. Please retry.',
          },
        }),
        { status: 422, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm' });
    await expect(transcribeAudio(blob)).rejects.toMatchObject({
      code: 'NO_SPEECH',
      message: 'No speech was detected. Please retry.',
    });
  });

  it('parses successful transcription response correctly', async () => {
    const mockSuccess = {
      status: 'completed',
      language: 'en',
      duration_seconds: 15.5,
      segments: [
        {
          id: 's1',
          start_seconds: 0.0,
          end_seconds: 4.2,
          speaker_role: 'doctor',
          text: 'Good morning, how can I help you?',
        },
        {
          id: 's2',
          start_seconds: 4.5,
          end_seconds: 8.0,
          speaker_role: 'patient',
          text: 'I have had a severe migraine for two days.',
        },
      ],
      warnings: ['Speaker labels are AI-inferred and may be inaccurate.'],
    };

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(mockSuccess), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm' });
    const result = await transcribeAudio(blob);

    expect(result.status).toBe('completed');
    expect(result.language).toBe('en');
    expect(result.segments).toHaveLength(2);
    expect(result.segments[0].speaker_role).toBe('doctor');
    expect(result.segments[1].speaker_role).toBe('patient');
  });

  it('rejects duplicate segment IDs', async () => {
    const duplicateIds = {
      status: 'completed',
      language: 'en',
      duration_seconds: 5.0,
      segments: [
        { id: 's1', start_seconds: 0, end_seconds: 2, speaker_role: 'doctor', text: 'One' },
        { id: 's1', start_seconds: 2, end_seconds: 4, speaker_role: 'patient', text: 'Two' },
      ],
      warnings: [],
    };

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(duplicateIds), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm' });
    await expect(transcribeAudio(blob)).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      message: expect.stringContaining('invalid segment data'),
    });
  });

  it('rejects invalid speaker roles', async () => {
    const invalidRole = {
      status: 'completed',
      language: 'en',
      duration_seconds: 5.0,
      segments: [
        { id: 's1', start_seconds: 0, end_seconds: 2, speaker_role: 'narrator', text: 'Intro' },
      ],
      warnings: [],
    };

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(invalidRole), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/webm' });
    await expect(transcribeAudio(blob)).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      message: expect.stringContaining('invalid segment data'),
    });
  });
});
