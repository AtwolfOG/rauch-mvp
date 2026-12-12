import { describe, it, expect, vi, beforeEach } from 'vitest';
import { processConsultation } from '../lib/processConsultation';

describe('processConsultation', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('successfully returns clinical draft from valid response', async () => {
    const mockDraft = {
      patientInformation: 'John Doe, 45, Male',
      chiefComplaint: 'Chest tightness for 3 hours',
      historyOfPresentIllness: 'Sudden onset while gardening',
      relevantMedicalHistory: 'Hypertension',
      reviewOfSystems: 'Not documented',
      objectiveFindings: 'BP 140/90',
      assessment: 'Suspected angina',
      plan: 'ECG and troponin',
      medicationMentions: 'Aspirin 81mg',
      missingInformationAndFlags: 'Check family history',
    };

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ draft: mockDraft }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const result = await processConsultation('DOCTOR: Hello\nPATIENT: Chest pain');
    expect(result).toEqual(mockDraft);
  });

  it('extracts error message from structured error contract', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            error: {
              code: 'TRANSCRIPT_TOO_LONG',
              message: 'Transcript exceeds the maximum length of 50,000 characters.',
            },
          }),
          { status: 413, headers: { 'Content-Type': 'application/json' } }
        )
      )
    );

    await expect(processConsultation('Too long')).rejects.toThrowError(
      'Transcript exceeds the maximum length of 50,000 characters.'
    );
  });

  it('rejects incomplete draft missing clinical fields', async () => {
    const incompleteDraft = {
      patientInformation: 'John Doe',
      // missing chiefComplaint, historyOfPresentIllness, etc.
    };

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ draft: incompleteDraft }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    await expect(processConsultation('Some transcript')).rejects.toThrow(
      'The server returned an incomplete draft. Please try again.'
    );
  });
});
