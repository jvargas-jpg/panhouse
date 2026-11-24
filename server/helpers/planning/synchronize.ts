import { sql } from 'drizzle-orm';
import { planningTimeSegments, proyectos } from '../../db/schema/index.js';
import { eq } from 'drizzle-orm';
import type { Tx } from '../tx.js';
import { projectWorkflowFacts } from '../finalPackage.js';
import { projectPlanInput } from './projectPlan.js';
import { calculateProjectPlanning } from './engine.js';
import { policiesFromRows } from './policies.js';

/** Called only by accepted business commands, in their transaction. Reads never create history. */
export async function synchronizePlanning(tx:Tx,projectId:string,origin:string,asOf=new Date().toISOString()){
 // Serialize snapshots with canonical commands and concurrent feedback/Drive events.
 await tx.select({id:proyectos.id}).from(proyectos).where(eq(proyectos.id,projectId)).for('update');
 const facts=await projectWorkflowFacts(projectId,tx),policies=policiesFromRows(facts.policyVersions);
 const input=projectPlanInput(facts,asOf,policies),projection=calculateProjectPlanning(input);
 const rows=input.activities.flatMap(n=>{
  const measured=projection.activities.find(a=>a.id===n.id)!;
  if(!n.rule||!measured.startedAt&&!n.completedAt)return [];
  return [{projectId,activityKey:n.id,workItemId:n.workItemId??null,rule:n.rule,processId:n.processId,label:n.label,
   startedAt:measured.startedAt,completedAt:n.completedAt??null,precision:n.precision==='day'?'day' as const:'instant' as const,actorId:n.actorId??null,origin}];
 });
 if(rows.length)await tx.insert(planningTimeSegments).values(rows).onConflictDoUpdate({target:[planningTimeSegments.projectId,planningTimeSegments.activityKey],set:{
  // A late observation can fill a missing fact, but cannot rewrite an already evidenced clock.
  startedAt:sql`coalesce(${planningTimeSegments.startedAt},excluded.started_at)`,
  completedAt:sql`coalesce(${planningTimeSegments.completedAt},excluded.completed_at)`,
  actorId:sql`case when ${planningTimeSegments.completedAt} is null then excluded.actor_id else ${planningTimeSegments.actorId} end`,
 }});
}
