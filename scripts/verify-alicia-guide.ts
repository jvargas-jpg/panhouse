import 'dotenv/config';
import assert from 'node:assert/strict';
import { db, pool } from '../server/db/client.js';
import { eq } from 'drizzle-orm';
import { users } from '../server/db/schema/index.js';
import { createSession, destroySession } from '../server/helpers/session.js';
import type { ProjectCommandCenter } from '../shared/projectCommandCenter.js';
const id='53295c06-1aab-46b2-903e-4c0f4f6fa993';
let token:string|undefined;
try {
 const [alicia]=await db.select({id:users.id,nombre:users.nombre,rol:users.rol}).from(users).where(eq(users.id,'c1268b4e-0238-4a3a-b464-7bdce120e3fa'));
 assert(alicia?.nombre==='Alicia'&&alicia.rol==='especialista');
 token=await createSession(alicia.id,{userAgent:'Local verification of user-requested project restart'});
 const response=await fetch('http://localhost:5173/api/proyectos/'+id+'/command-center',{headers:{Cookie:'panhouse_sid='+token},signal:AbortSignal.timeout(30000)});
 assert.equal(response.status,200);
 const center=await response.json() as ProjectCommandCenter;
 assert(center.guide?.editable);
 assert.equal(center.guide.currentPath,'preparacion_inicial');
 assert.equal(center.preparacion.recibidoEn,null);
 assert.equal(center.preparacion.workspace.status,'NOT_CONFIGURED');
 const source=await fetch('http://localhost:5173/src/proyectos/ProjectGuide.tsx',{signal:AbortSignal.timeout(30000)});
 assert.equal(source.status,200);
 assert((await source.text()).includes('guideStageContext'));
 console.log(JSON.stringify({http:response.status,project: center.ficha.project.code,specialist:alicia.nombre,entry:center.guide.currentPath,received:center.preparacion.recibidoEn,workspace:center.preparacion.workspace.status,updatedFrontendServed:true},null,2));
}finally{if(token)await destroySession(token);await pool.end();}
