export enum PublicationMode { REMINDER_ONLY = 'REMINDER_ONLY', AUTOMATIC = 'AUTOMATIC' }
export enum RecurringWorkKind {
  GENERATE_BATCH = 'GENERATE_BATCH', PROCESS_ENROLLMENT_OCCURRENCE = 'PROCESS_ENROLLMENT_OCCURRENCE', SEND_PUBLICATION_REMINDER = 'SEND_PUBLICATION_REMINDER',
}
export type RecurringWorkState = 'PENDING' | 'RUNNING' | 'DONE' | 'BLOCKED' | 'OBSOLETE' | 'FAILED';
export interface WorkIntent {
  operationKey: string; kind: RecurringWorkKind; templateId: string; templateVersion: number;
  authorizationVersion: number; occurrenceId?: string; enrollmentId?: string; dueAt: Date; dates?: string[];
}
