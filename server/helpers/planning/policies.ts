import { asc } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { planningPolicies } from '../../db/schema/index.js';
import type { Tx } from '../tx.js';
import type { PolicyMap } from './projectPlan.js';

export function policiesFromRows(rows:(typeof planningPolicies.$inferSelect)[]):PolicyMap{
 const result:PolicyMap=new Map();
 for(const row of [...rows].sort((a,b)=>a.version-b.version)){const key=row.serviceCode+':'+row.variant,current=result.get(key)??{};current[row.activityCode]=row.rule;result.set(key,current);}
 return result;
}

/** One configuration read for an entire portfolio. Version order makes overrides deterministic. */
export async function loadPlanningPolicies(client:typeof db|Tx=db):Promise<PolicyMap>{
 const rows=await client.select().from(planningPolicies).orderBy(asc(planningPolicies.version));
 return policiesFromRows(rows);
}
