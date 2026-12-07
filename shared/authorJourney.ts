export type AuthorJourneyState = 'pending' | 'active' | 'waiting' | 'completed' | 'blocked';
export interface AuthorJourneyStep {
 id:string; label:string; state:AuthorJourneyState; responsible:string|null;
 detail:string; completedAt:string|null; dueAt:string|null;
}
export interface AuthorJourneyPhase {
 id:string; label:string; state:AuthorJourneyState; summary:string;
 completedSteps:number; totalSteps:number; steps:AuthorJourneyStep[];
}
export interface AuthorJourney {
 headline:string; detail:string; responsible:string|null; currentPhase:string|null;
 progressPercent:number|null; completedSteps:number; totalSteps:number;
 scopeConfirmed:boolean; paused:boolean; asOf:string; phases:AuthorJourneyPhase[];
}
