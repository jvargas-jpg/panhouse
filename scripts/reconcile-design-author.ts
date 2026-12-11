import {eq} from 'drizzle-orm';
import {db,pool} from '../server/db/client.js';
import {designHandoffs,fichaCalidadFases,proyectos} from '../server/db/schema/index.js';
import {afterJourneyValidation} from '../server/helpers/designManuscript.js';
// Resume the already-recorded Validator approval. No approval is invented and
// no designer delivery or existing review is replaced.
const projectId=process.argv[2];
if(!projectId||!/^[a-f0-9-]{36}$/.test(projectId))throw Error('Indica el UUID del proyecto');
try{
 const result=await db.transaction(async tx=>{
  const [p]=await tx.select().from(proyectos).where(eq(proyectos.id,projectId)).for('update');if(!p||['pausado','stand_by','culminado','retirado'].includes(p.estado))throw Error('Proyecto no disponible');
  const [h]=await tx.select().from(designHandoffs).where(eq(designHandoffs.projectId,projectId)),latest=h?.journey?.manuscriptVersions?.at(-1);
  if(!h?.journey||!latest||h.journey.finalReviewStartedAt)throw Error('No hay una revisión inicial pendiente de recuperar');
  const [q]=await tx.select().from(fichaCalidadFases).where(eq(fichaCalidadFases.id,latest.validationId));if(!q?.aprobado||!q.revisadoEn||q.numeroFase>=3)throw Error('La versión aún no está aprobada por el Validador');
  await afterJourneyValidation(tx,h.layoutDesignId!,q.id);
  const [updated]=await tx.select().from(designHandoffs).where(eq(designHandoffs.id,h.id)),review=updated!.journey!.reviews.manuscript!.at(-1)!;
  return {projectId,version:`V${latest.number}`,approvalId:review.approvalId,status:review.status};
 });console.log(JSON.stringify(result));
}finally{await pool.end();}
