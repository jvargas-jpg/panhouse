import type { PlanningCalendar } from '../../../shared/projectPlanning.js';

export const DAY_MS=86_400_000;
const CARACAS_OFFSET_MS=4*3_600_000;
export interface PlanningPause {start:string;end:string|null}
export const instant=(s:string):number=>Date.parse(s.length===10?s+'T00:00:00-04:00':s);
export const caracasDay=(s:string|Date):string=>typeof s==='string'&&s.length===10?s:new Date((s instanceof Date?s.getTime():Date.parse(s))-CARACAS_OFFSET_MS).toISOString().slice(0,10);
export const civilDayDifference=(a:string,b:string):number=>(Date.parse(caracasDay(a)+'T00:00:00Z')-Date.parse(caracasDay(b)+'T00:00:00Z'))/DAY_MS;
export function pauseIntervals(pauses:PlanningPause[],until:number):[number,number][] {
 const sorted=pauses.map(p=>[instant(p.start),p.end?instant(p.end):until] as [number,number]).filter(([a,b])=>Number.isFinite(a)&&Number.isFinite(b)&&b>a).sort((a,b)=>a[0]-b[0]);
 const merged:[number,number][]=[];
 for(const range of sorted){const last=merged.at(-1);if(last&&range[0]<=last[1])last[1]=Math.max(last[1],range[1]);else merged.push([...range]);}
 return merged;
}
function midnight(t:number){return Math.floor((t-CARACAS_OFFSET_MS)/DAY_MS)*DAY_MS+CARACAS_OFFSET_MS;}
function working(t:number,calendar:PlanningCalendar,holidays:readonly string[]){const d=new Date(midnight(t)-CARACAS_OFFSET_MS);return calendar==='CALENDAR_DAYS'||d.getUTCDay()!==0&&d.getUTCDay()!==6&&!holidays.includes(d.toISOString().slice(0,10));}
export const isBusinessDay=(day:string)=>working(instant(day),'BUSINESS_DAYS',[]);
/** Date-only contracts count subsequent business dates, without inventing an hour. */
export function addBusinessDate(day:string,days:number){let t=instant(day),left=days;while(left>0){t+=DAY_MS;if(working(t,'BUSINESS_DAYS',[]))left--;}return caracasDay(new Date(t));}
function measured(a:number,b:number,calendar:PlanningCalendar,holidays:readonly string[]) {
 let total=0;
 for(let cursor=a;cursor<b;){const next=Math.min(b,midnight(cursor)+DAY_MS);if(working(cursor,calendar,holidays))total+=(next-cursor)/DAY_MS;cursor=next;}
 return total;
}
export function effectiveDays(start:string,end:string,calendar:PlanningCalendar,pauses:PlanningPause[]=[],holidays:readonly string[]=[]):number {
 const a=instant(start),b=instant(end);if(!Number.isFinite(a)||!Number.isFinite(b)||b<=a)return 0;
 let result=measured(a,b,calendar,holidays);
 for(const [left,right] of pauseIntervals(pauses,b))if(right>a&&left<b)result-=measured(Math.max(a,left),Math.min(b,right),calendar,holidays);
 return Math.max(0,result);
}
/** Fractional days remain fractional. A business day is a Caracas weekday, initially without corporate holidays. */
export function advanceDays(start:string,days:number,calendar:PlanningCalendar,pauses:PlanningPause[]=[],asOf=start,holidays:readonly string[]=[]):string {
 if(!Number.isFinite(days)||days<0)throw Error('Duración temporal inválida');
 let cursor=instant(start),remaining=days;
 if(!Number.isFinite(cursor))throw Error('Fecha temporal inválida');
 const ranges=pauseIntervals(pauses,instant(asOf));
 for(let guard=0;remaining>1e-10&&guard<100000;guard++) {
  const overlap=ranges.find(([a,b])=>a<=cursor&&b>cursor);if(overlap){cursor=overlap[1];continue;}
  let next=midnight(cursor)+DAY_MS;
  for(const [a] of ranges)if(a>cursor&&a<next)next=a;
  if(working(cursor,calendar,holidays)){const capacity=(next-cursor)/DAY_MS;if(remaining<=capacity){cursor+=remaining*DAY_MS;remaining=0;break;}remaining-=capacity;}
  cursor=next;
 }
 if(remaining>1e-10)throw Error('El calendario excede el horizonte admitido');
 if(calendar==='BUSINESS_DAYS'&&days>0)while(!working(cursor,calendar,holidays))cursor=midnight(cursor)+DAY_MS;
 return new Date(cursor).toISOString();
}
export function hasOpenPause(pauses:PlanningPause[],asOf:string){const now=instant(asOf);return pauses.some(p=>instant(p.start)<=now&&(!p.end||instant(p.end)>now));}
