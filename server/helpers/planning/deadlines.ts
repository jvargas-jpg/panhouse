import { eq } from 'drizzle-orm';
import { proyectos, servicios, fichasTrazabilidad } from '../../db/schema/index.js';
import type { Tx } from '../tx.js';
import { loadPlanningPolicies } from './policies.js';
import { policyKey } from './projectPlan.js';
import { serviceRules } from './configuration.js';
import { advanceDays } from './calendar.js';

export async function projectTimingRule(tx:Tx,projectId:string,code:string){
 const [project]=await tx.select({service:servicios.codigo,variant:fichasTrazabilidad.ingresoServicioSubtipoCrudo}).from(proyectos).innerJoin(servicios,eq(servicios.id,proyectos.servicioId)).leftJoin(fichasTrazabilidad,eq(fichasTrazabilidad.proyectoId,proyectos.id)).where(eq(proyectos.id,projectId));
 if(!project)throw Error('Proyecto no encontrado');
 const policies=await loadPlanningPolicies(tx);
 const rule=serviceRules(project.service,project.variant,{...policies.get(policyKey(project.service,null)),...policies.get(policyKey(project.service,project.variant))}).find(r=>r.code===code);
 if(!rule)throw Error('Plazo sin configurar: '+code);
 return rule;
}
export async function automaticDeadline(tx:Tx,projectId:string,code:string,start:string,duration?:number){
 const rule=await projectTimingRule(tx,projectId,code);
 return new Date(advanceDays(start,duration??rule.duration,rule.calendar));
}
