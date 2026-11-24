import type { GuidePath } from '../../../shared/projectGuide.js';
import type { ProjectPlanning } from '../../../shared/projectPlanning.js';

/** Pick the current actionable/waiting segment once in backend, shared by all project views. */
export function stageTimingId(path:Pick<GuidePath,'id'|'state'|'waitingFor'>,planning:ProjectPlanning):string|null{
 const clocks=planning.activities.filter(a=>a.processId===path.id);
 if(path.state==='Completado')return [...clocks].filter(a=>a.state==='completed').sort((a,b)=>(b.completedAt??'').localeCompare(a.completedAt??'')||a.id.localeCompare(b.id))[0]?.id??null;
 const active=clocks.filter(a=>a.state!=='completed'&&a.state!=='future');
 const timed=active.filter(a=>a.startedAt!==null);
 const latest=(items:typeof clocks)=>[...items].sort((a,b)=>(b.startedAt??'').localeCompare(a.startedAt??'')||a.id.localeCompare(b.id));
 const waiting=latest(timed.filter(a=>a.responsibleActor===path.waitingFor));
 const selected=waiting[0]??latest(timed)[0]??latest(active)[0];
 if(selected)return selected.id;
 return clocks.find(a=>a.state==='future')?.id??null;
}
