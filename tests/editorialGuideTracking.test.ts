import {describe,expect,it} from 'vitest';
import {editorialTracking,KIT_SLOTS} from '../shared/editorialAssets.js';
const base={editorName:'Elena',authorName:'Jhosep',sessions:[{numero:1,tipo:'capitulo',realizada:true,videoUrl:'video',notasGeminiUrl:'gemini'}],numbers:[1,2,3],assets:KIT_SLOTS.map(slot=>({slot,chapterNumber:null})),reviews:[] as Parameters<typeof editorialTracking>[0]['reviews']};
const chapter=(number:number,status:string,version=1)=>({status,editorialReview:{kind:'chapter',chapterNumber:number,version},editorialResponse:null});
describe('Seguimiento real de Editor y Autor',()=>{
 it('prioriza la propuesta tras la reunión de estructura antes de esperar la sesión de capítulo',()=>{
  const t=editorialTracking({...base,sessions:[{...base.sessions[0]!,realizada:false},{...base.sessions[0]!,tipo:'estructura'}]});
  expect(t.editorStatus).toBe('Preparando la propuesta de estructura');
  expect(t.authorStatus).toBe('Esperando el siguiente paso de las entrevistas');
 });
 it('distingue capítulos 1 y 3 aprobados del feedback del 2',()=>{
  const t=editorialTracking({...base,reviews:[chapter(1,'approved'),chapter(2,'changes_requested'),chapter(3,'approved')]});
  expect(t.editorStatus).toContain('1, 3 aprobados');expect(t.editorStatus).toContain('feedback de capítulos 2');expect(t.authorStatus).toContain('Esperando capítulos 2');expect(t.complete).toBe(false);expect(t.approvedTitle).toBeNull();
 });
 it('la espera de cada sesión se refleja en las dos personas',()=>{
  const t=editorialTracking({...base,sessions:[{...base.sessions[0]!,numero:2,realizada:false}]});
  expect(t.editorStatus).toBe('En espera de sesión 2');expect(t.authorStatus).toBe('En espera de sesión 2');
 });
 it('solo completa la fase con título aprobado y no exige audios',()=>{
  const reviews=[chapter(1,'approved'),chapter(2,'approved'),chapter(3,'approved'),{status:'approved',editorialReview:{kind:'manuscript',version:2},editorialResponse:null},{status:'approved',editorialReview:{kind:'titles',version:2},editorialResponse:{selectedTitle:'El gran viaje'}}];
  const t=editorialTracking({...base,reviews});expect(t.complete).toBe(true);expect(t.approvedTitle).toBe('El gran viaje');expect(t.editorStatus).toBe('Completada fase');expect(t.authorStatus).toBe('Completada fase');expect(t.audioCount).toBe(0);
  const rejected=editorialTracking({...base,reviews:reviews.map(r=>r.editorialReview.kind==='titles'?{...r,status:'changes_requested'}:r)});expect(rejected.complete).toBe(false);expect(rejected.approvedTitle).toBeNull();
 });
});
