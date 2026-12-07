export const meetingDay=(value:Date|string)=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Caracas',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value));
export interface ScheduledAuthorMeeting {id:string;projectId:string;fechaHora:Date|string|null;realizada:boolean;numero?:number}
/** Reserve the first slot's Caracas day even after completion. No stored selection. */
export function currentAuthorMeetingIds<T extends ScheduledAuthorMeeting>(sessions:T[],now=new Date()):Set<string>{
 const today=meetingDay(now),selected=new Map<string,T>();
 const ordered=sessions.filter(s=>s.fechaHora&&meetingDay(s.fechaHora)>=today).slice().sort((a,b)=>new Date(a.fechaHora!).getTime()-new Date(b.fechaHora!).getTime()||(a.numero??0)-(b.numero??0)||a.id.localeCompare(b.id));
 for(const session of ordered)if(!selected.has(session.projectId))selected.set(session.projectId,session);
 return new Set([...selected.values()].filter(s=>!s.realizada).map(s=>s.id));
}
