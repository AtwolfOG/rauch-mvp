export interface ClinicalDraft {
  patientInformation: string;
  chiefComplaint: string;
  historyOfPresentIllness: string;
  relevantMedicalHistory: string;
  reviewOfSystems: string;
  objectiveFindings: string;
  assessment: string;
  plan: string;
  medicationMentions: string;
  missingInformationAndFlags: string;
}

export const DRAFT_SECTION_LABELS: Record<keyof ClinicalDraft, string> = {
  patientInformation: 'A. Patient Information',
  chiefComplaint: 'B. Chief Complaint',
  historyOfPresentIllness: 'C. History of Present Illness',
  relevantMedicalHistory: 'D. Relevant Medical History',
  reviewOfSystems: 'E. Review of Systems',
  objectiveFindings: 'F. Objective Findings',
  assessment: 'G. Assessment',
  plan: 'H. Plan',
  medicationMentions: 'I. Medication Mentions',
  missingInformationAndFlags: 'J. Missing Information & Review Flags',
};

export const DRAFT_SECTION_ORDER: (keyof ClinicalDraft)[] = [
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

export function isClinicalDraft(value: unknown): value is ClinicalDraft {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    DRAFT_SECTION_ORDER.every((key) => Object.hasOwn(value, key) && typeof Reflect.get(value, key) === 'string')
  );
}
