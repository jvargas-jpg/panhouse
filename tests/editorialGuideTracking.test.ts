import {describe,expect,it} from 'vitest';
import {editorialTracking,KIT_SLOTS} from '../shared/editorialAssets.js';
const base={editorName:'Elena',authorName:'Jhosep',sessions:[{numero:1,tipo:'capitulo',realizada:true,videoUrl:'video',notasGeminiUrl:'gemini'}],numbers:[1,2,3],assets:KIT_SLOTS.map(slot=>({slot,chapterNumber:null})),reviews:[] as Parameters<typeof editorialTracking>[0]['reviews']};
const chapter=(number:number,status:string,version=1)=>({status,editorialReview:{kind:'chapter',chapterNumber:number,version},editorialResponse:null});
describe('Seguimiento real de Editor y Autor',()=>{
 it('Crudo Tripa sigue entrega del Autor, edición, feedback y títulos sin exigir capítulos ni kit separado',()=>{
  const source={requestKey:'source',fileId:'original',name:'Tripa.pdf',mimeType:'application/pdf',revisionId:'fixed',submittedAt:'2026-12-15T12:00:00Z',submittedBy:'author',preliminariesIncluded:true};
  const tripa={...base,mode:'crudo_manuscript' as const,sessions:[],assets:[],preliminariesComplete:false};
  let t=editorialTracking(tripa);expect(t.editorStatus).toBe('Esperando la tripa completa del Autor');expect(t.chapters).toHaveLength(0);expect(t.complete).toBe(false);
  t=editorialTracking({...tripa,rawManuscript:source});expect(t.editorStatus).toBe('Esperando los preliminares del Autor');
  const ready={...tripa,rawManuscript:source,preliminariesComplete:true};
  t=editorialTracking(ready);expect(t.editorStatus).toBe('Editando la tripa completa');
  const manuscript=(status:string)=>({status,editorialReview:{kind:'manuscript',version:1},editorialResponse:null});
  t=editorialTracking({...ready,reviews:[manuscript('pending')]});expect(t.authorStatus).toBe('Revisando la tripa completa editada');
  t=editorialTracking({...ready,reviews:[manuscript('changes_requested')]});expect(t.editorStatus).toBe('Aplicando feedback de la tripa completa');
  t=editorialTracking({...ready,reviews:[manuscript('approved')]});expect(t.authorStatus).toBe('Esperando propuestas de título');expect(t.complete).toBe(false);
  t=editorialTracking({...ready,reviews:[manuscript('approved'),{status:'approved',editorialReview:{kind:'titles',version:2},editorialResponse:{selectedTitle:'Mi libro'}}]});expect(t.complete).toBe(true);expect(t.approvedTitle).toBe('Mi libro');
 });
 it('Crudo Capítulo comienza con entrega del Autor y espera los preliminares de su parte',()=>{
  const crudo={...base,mode:'crudo_chapter' as const,sessions:[],numbers:[1],assets:[],scopeConfirmed:true,rawChapters:[]};
  let t=editorialTracking(crudo);expect(t.editorStatus).toBe('Esperando entrega de capítulo del Autor');expect(t.authorStatus).toContain('Creando el siguiente capítulo');
  t=editorialTracking({...crudo,rawChapters:[{number:1,received:true,started:false}]});expect(t.editorStatus).toContain('Realizando trabajo');expect(t.authorStatus).toBe('Esperando la edición del capítulo entregado');
  t=editorialTracking({...crudo,reviews:[chapter(1,'pending')]});expect(t.editorStatus).toContain('Esperando aprobación');expect(t.authorStatus).toBe('Revisando capítulos 1');
  t=editorialTracking({...crudo,reviews:[chapter(1,'approved')]});expect(t.editorStatus).toBe('Esperando los preliminares del Autor');expect(t.authorStatus).toContain('Preparando los preliminares');expect(t.complete).toBe(false);
  t=editorialTracking({...crudo,scopeConfirmed:false,reviews:[chapter(1,'approved')]});expect(t.editorStatus).toContain('Esperando entrega de capítulo');expect(t.complete).toBe(false);
 });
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
