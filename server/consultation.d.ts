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

export declare const REQUIRED_DRAFT_FIELDS: (keyof ClinicalDraft)[];
export declare const CLINICAL_DRAFT_SYSTEM_PROMPT: string;
export declare function isClinicalDraft(value: unknown): value is ClinicalDraft;
export declare function getAnthropicErrorReason(error: unknown): string | undefined;
