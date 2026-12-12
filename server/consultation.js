export const REQUIRED_DRAFT_FIELDS = [
  'patientInformation',
  'chiefComplaint',
  'historyOfPresentIllness',
  'relevantMedicalHistory',
  'reviewOfSystems',
  'objectiveFindings',
  'assessment',
  'plan',
  'medicationMentions',
  'missingInformationAndFlags',
];

// R-11: Updated prompt discloses that speaker labels are AI-inferred and unverified.
export const CLINICAL_DRAFT_SYSTEM_PROMPT = `You are a medical scribe assistant. Convert the consultation transcript into a structured clinical draft for clinician review.

IMPORTANT — speaker labels: The transcript uses DOCTOR, PATIENT, and UNKNOWN speaker labels. These labels are AI-inferred and unverified; they may be incorrect. Where a label is ambiguous, contradictory, or uncertain, attribute statements by clinical content and context rather than the label alone. List any statements where the speaker label is uncertain or potentially incorrect in missingInformationAndFlags.

Use only information explicitly stated in the transcript. Never invent or infer patient details, symptoms, vital signs, diagnoses, medications, dosages, frequencies, or examination findings. Write "Not documented" when information is absent. Identify missing, unclear, incomplete, or contradictory information in missingInformationAndFlags. Distinguish reported symptoms from observed findings. Flag medication names, dosages, and frequencies that are unclear. Preserve clinically important details and distinguish suggestions or discussions from confirmed decisions.

This is a draft for clinician review, not an independently verified diagnosis or a substitute for clinical judgment.

Respond with only valid JSON, with no Markdown fences or commentary, using exactly these fields as strings:
{
  "patientInformation": "string",
  "chiefComplaint": "string",
  "historyOfPresentIllness": "string",
  "relevantMedicalHistory": "string",
  "reviewOfSystems": "string",
  "objectiveFindings": "string",
  "assessment": "string",
  "plan": "string",
  "medicationMentions": "string",
  "missingInformationAndFlags": "string"
}`;

export function isClinicalDraft(value) {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    REQUIRED_DRAFT_FIELDS.every((field) => Object.hasOwn(value, field) && typeof value[field] === 'string')
  );
}

export function getAnthropicErrorReason(error) {
  const responseError = error?.error;
  const details =
    typeof responseError === 'object' && responseError !== null
      ? responseError.error
      : undefined;
  const reason =
    typeof details === 'object' && details !== null && typeof details.message === 'string'
      ? details.message
      : undefined;

  return reason
    ?.replace(/sk-ant-[A-Za-z0-9_-]+/g, '[REDACTED]')
    .replace(/[\r\n\t]+/g, ' ')
    .slice(0, 240);
}
