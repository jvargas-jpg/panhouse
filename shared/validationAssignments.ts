export interface ValidatorCandidate {
  id: string;
  name: string;
  pending: number;
  reviewing: number;
  waitingDesign: number;
  overdue: number;
  knownPages: number;
  unknownPages: number;
  assignments: { id: string; projectId?: string; title: string; phase: string; version: string; dueAt: string | null; waitingDesign: boolean }[];
}
