export type PlanningCalendar = 'BUSINESS_DAYS' | 'CALENDAR_DAYS';
export type PlanningState = 'future' | 'available' | 'in_progress' | 'waiting' | 'completed';
export interface TimingRule {
 code:string; phase:string; label:string; duration:number; calendar:PlanningCalendar; actor:string;
 weight:number; dependencies:string[]; source:string; provisional?:string;
}
export interface TimeSegmentFact {
 key:string; workItemId:string|null; activityCode:string; processId:string; label:string;
 startedAt:string|null; completedAt:string|null; precision:'instant'|'day';
 rule:TimingRule; origin:string; actorId:string|null;
}
export interface PlanningActivity {
 id:string; processId:string; label:string; workItemId:string|null; state:PlanningState;
 plannedDuration:number|null; calendarType:PlanningCalendar|null; plannedWeight:number;
 startedAt:string|null; dueAt:string|null; completedAt:string|null; precision:'instant'|'day'|'unknown';
 effectiveElapsed:number|null; remainingDays:number|null; activityGap:number|null;
 responsibleActor:string; responsibleActorId:string|null; isLate:boolean; riskLevel:'normal'|'risk'|'late'|'unknown';
 dependencies:string[]; unlocks:string[]; projectedStartAt:string|null; projectedCompletionAt:string|null;
 critical:boolean; blockedReason:string|null; message:string; plannedLabel:string; elapsedLabel:string|null;
 source:string; provisional:string|null;
}
export interface ProjectPlanning {
 serviceLabel?:string; serviceDurationDays?:number|null;
 asOf:string; operationalProgress:number|null; completedWeight:number; totalWeight:number;
 referenceBudget:number|null; scopeConfirmed:boolean; targetDate:string|null;
 projectedCompletionDate:string|null; earliestCompletionDate:string|null; generalGap:number|null;
 gapMessage:string; riskLevel:'normal'|'risk'|'late'|'unknown'; timeConsumed:number|null;
 effectiveProjectDays:number|null; paused:boolean; criticalPath:string[]; criticalBlocker:string|null;
 impacts:{activityId:string;label:string;days:number;actor:string;critical:boolean}[];
 delayByActor:{actor:string;days:number}[]; activities:PlanningActivity[]; issues:string[];
 trend:string|null;
}
