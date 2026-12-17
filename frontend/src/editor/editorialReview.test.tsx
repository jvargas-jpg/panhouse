import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { EditorGuidedProject } from './EditorGuidedProject';
import { AuthorEditorialApproval } from '../portalAutor/AuthorPortalViews';
import type { EditorialReviewGuide, EditorialReviewVersion } from '../../../shared/editorialReview';
import type { Approval } from '../portalAutor/authorPortalApi';
import {EditorialTrackingPanel} from '../proyectos/EditorialTrackingPanel';
import {editorialTracking,KIT_SLOTS} from '../../../shared/editorialAssets';
import {omittedFileUrl} from '../../../shared/developmentFiles';
vi.stubGlobal('React',React);
const review:EditorialReviewVersion={id:'review',status:'changes_requested',metadata:{kind:'chapter',version:2,chapterNumber:1,requestKey:'key'},response:{feedbackFile:{id:'feedback',name:'Capítulo 1 v2 con feedback.pdf',url:'/feedback',mimeType:'application/pdf',revisionId:'revision'}},feedback:'Ajustar el final',requestedAt:'2026-11-20T12:00:00Z',decidedAt:'2026-11-20T13:00:00Z',file:{name:'Capítulo 1 v2.pdf',url:'/version'}};
const guide:EditorialReviewGuide={projectId:'project',title:'Nuestro libro',authors:'Autora',serviceCode:'EF',currentStep:'chapters',blockedReason:null,authorHasAccount:true,chapters:[{number:1,latest:review,history:[review]}],manuscript:null,titles:null,history:[review],selectedTitle:null};
function render(node:React.ReactElement){const client=new QueryClient();try{return renderToStaticMarkup(<QueryClientProvider client={client}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>);}finally{client.clear();}}
describe('Guía del Editor y decisiones del Autor',()=>{
 it('Crudo Tripa recibe el libro del Autor y omite capítulos, kit y audios como pasos obligatorios',()=>{
  const g:EditorialReviewGuide={...guide,mode:'crudo_manuscript',serviceCode:'CR',currentStep:'manuscript',chapters:[],history:[],preliminariesComplete:false,rawManuscript:null};
  let html=render(<EditorGuidedProject guide={g} onBack={()=>{}} onRefetch={async()=>{}}/>);
  expect(html).toContain('Esperando la tripa completa del Autor');expect(html).not.toContain('Guardar v1 y enviar al Autor');
  const navigation=html.match(/<ol class="ea-steps"[\s\S]*?<\/ol>/)?.[0]??'';expect(navigation).not.toContain('Capítulos');expect(navigation).not.toContain('Kit editorial');expect(navigation).not.toContain('Audiocapítulos');
  g.rawManuscript={requestKey:'source',fileId:'original',name:'Tripa.pdf',mimeType:'application/pdf',revisionId:'fixed',submittedAt:'2026-12-15T12:00:00Z',submittedBy:'author',preliminariesIncluded:true};g.preliminariesComplete=true;
  html=render(<EditorGuidedProject guide={g} onBack={()=>{}} onRefetch={async()=>{}}/>);
  expect(html).toContain('Descargar tripa original del Autor');expect(html).toContain('El Autor confirmó que todos los preliminares están incluidos');expect(html).toContain('Guardar v1 y enviar al Autor');expect(html).not.toContain('Esperando entrega del Autor');
  g.rawManuscript.preliminariesIncluded=false;g.preliminariesComplete=false;
  html=render(<EditorGuidedProject guide={g} onBack={()=>{}} onRefetch={async()=>{}}/>);
  expect(html).toContain('Esperando los preliminares');expect(html).not.toContain('Guardar v1 y enviar al Autor');
 });
 it('Crudo Capítulo espera el original del Autor y habilita editar solo cuando está entregado',()=>{
  const rawGuide:EditorialReviewGuide={...guide,mode:'crudo_chapter',serviceCode:'CR',scopeConfirmed:false,chapters:[],history:[]};
  let html=render(<EditorGuidedProject guide={rawGuide} onBack={()=>{}} onRefetch={async()=>{}}/>);
  expect(html).toContain('Esperando que el Autor entregue el capítulo 1');expect(html).not.toContain('Guardar v1 y enviar al Autor');expect(html).not.toContain('Añadir otro capítulo');
  rawGuide.chapters=[{number:1,latest:null,history:[],source:{requestKey:'raw',fileId:'original',name:'Original.pdf',mimeType:'application/pdf',revisionId:'fixed',submittedAt:'2026-12-15T12:00:00Z',submittedBy:'author'}}];
  html=render(<EditorGuidedProject guide={rawGuide} onBack={()=>{}} onRefetch={async()=>{}}/>);
  expect(html).toContain('Descargar crudo del Autor · Capítulo 1');expect(html).toContain('Guardar v1 y enviar al Autor');
  html=render(<EditorGuidedProject guide={{...rawGuide,currentStep:'kit',preliminariesComplete:false}} onBack={()=>{}} onRefetch={async()=>{}}/>);
  expect(html).toContain('Esperando entrega del Autor');expect(html).not.toContain('Seleccionar carpeta del kit');expect(html).toContain('Sinopsis de contraportada');
 });
 it('el kit completo ofrece Audiocapítulos antes de habilitar el salto a Tripa completa',()=>{
  const approved={...review,status:'approved' as const};
  const html=render(<EditorGuidedProject guide={{...guide,currentStep:'kit',kitComplete:true,chapters:[{number:1,latest:approved,history:[approved]}]}} onBack={()=>{}} onRefetch={async()=>{}}/>);
  expect(html).toMatch(/<button type="button" class="ec-primary mw-wizard-continue">Continuar a Audiocapítulos →<\/button>/);
  expect(html).toMatch(/<button\b[^>]*disabled[^>]*><span>04<\/span>Tripa completa/);
 });
 it('presenta el paso opcional con Continuar activo aunque no haya audios ni un capítulo seleccionado',()=>{
  const approved={...review,status:'approved' as const};
  const html=render(<EditorGuidedProject guide={{...guide,currentStep:'audio',kitComplete:true,assets:[],chapters:[{number:1,latest:approved,history:[approved]}]}} onBack={()=>{}} onRefetch={async()=>{}}/>);
  expect(html).toContain('data-guide-stage="AUDIOCAPÍTULOS"');expect(html).toContain('Edición / Audiocapítulos');
  expect(html).toContain('Continuar sin subir ninguno');expect(html).toContain('Podrás volver a este paso desde su círculo');
  expect(html).toMatch(/<button type="button" class="ec-primary mw-wizard-continue">Continuar a Tripa completa →<\/button>/);
 });
 it('permite volver al círculo de Audiocapítulos después de continuar sin archivos',()=>{
  const approved={...review,status:'approved' as const};
  const html=render(<EditorGuidedProject guide={{...guide,currentStep:'manuscript',kitComplete:true,audioStepContinuedAt:'2026-12-06T20:00:00Z',chapters:[{number:1,latest:approved,history:[approved]}]}} onBack={()=>{}} onRefetch={async()=>{}}/>);
  expect(html).toMatch(/<button type="button" class="guide-step-link"><span>✓<\/span>Audiocapítulos · opcional<\/button>/);
  expect(html).toContain('data-guide-stage="TRIPA COMPLETA"');
 });
 it('ofrece archivo o Drive en grabación, Gemini y propuesta de estructura',()=>{
  const session={id:'structure',numero:1,tipo:'estructura' as const,fechaHora:'2026-12-01T14:00:00Z',duracionMinutos:60,realizada:true,meetUrl:'https://meet.google.com/abc-defg-hij',videoUrl:null,notasGeminiUrl:null,solicitudCambio:null,solicitudCambioPropia:null};
  const html=render(<EditorGuidedProject guide={{...guide,currentStep:'interviews',extraction:{sesiones:[session]}}} onBack={()=>{}} onRefetch={async()=>{}}/>);
  expect(html.match(/>Subir archivo<\/button>/g)).toHaveLength(3);expect(html.match(/>Enlace de Drive<\/button>/g)).toHaveLength(3);
  for(const label of ['Grabación de la reunión','Notas de Gemini','Propuesta de estructura','Guardar grabación en el proyecto','Guardar notas de Gemini','Guardar nueva versión'])expect(html).toContain(label);
 });
 it('solo habilita completar una sesión futura cuando el servidor indica modo de pruebas',()=>{
  const session={id:'future',numero:1,tipo:'capitulo' as const,fechaHora:'2099-12-08T14:00:00Z',duracionMinutos:60,realizada:false,meetUrl:'https://meet.google.com/abc-defg-hij',videoUrl:null,notasGeminiUrl:null,solicitudCambio:null,solicitudCambioPropia:null};
  const view=(allowEarlyCompletion:boolean)=>render(<EditorGuidedProject guide={{...guide,currentStep:'interviews',extraction:{allowEarlyCompletion,sesiones:[session]}}} onBack={()=>{}} onRefetch={async()=>{}}/>);
  expect(view(false)).toMatch(/<button\b(?=[^>]*disabled)[^>]*>Marcar reunión completada/);
  const html=view(true);expect(html).toContain('Modo de pruebas');expect(html).toMatch(/<button class="ec-primary">Marcar reunión completada/);
  expect(html).not.toContain('aria-label="Propuesta de estructura"');
 });
 it('muestra Continuar bloqueado con el material pendiente y lo habilita al guardar ambos archivos',()=>{
  const session={id:'chapter',numero:1,tipo:'capitulo' as const,fechaHora:'2026-12-01T14:00:00Z',duracionMinutos:90,realizada:true,meetUrl:'https://meet.google.com/abc-defg-hij',videoUrl:null as string|null,notasGeminiUrl:null as string|null,solicitudCambio:null,solicitudCambioPropia:null};
  const view=()=>render(<EditorGuidedProject guide={{...guide,currentStep:'interviews',extraction:{sesiones:[session]}}} onBack={()=>{}} onRefetch={async()=>{}}/>);
  let html=view();
  expect(html).toContain('Para continuar falta: guardar la grabación, guardar las notas de Gemini.');
  expect(html).toMatch(/<button\b(?=[^>]*disabled)[^>]*>Continuar a subir los capítulos/);
  session.videoUrl=omittedFileUrl('chapter-folder');html=view();
  expect(html).toContain('Grabación registrada sin archivo en desarrollo.');
  expect(html).toContain('Para continuar falta: guardar las notas de Gemini.');
  expect(html).toMatch(/<button\b(?=[^>]*disabled)[^>]*>Continuar a subir los capítulos/);
  session.notasGeminiUrl=omittedFileUrl('chapter-folder');html=view();
  expect(html).toContain('Notas de Gemini registradas sin archivo en desarrollo.');
  expect(html).toContain('Completaste todas las sesiones de extracción.');
  expect(html).toMatch(/<button type="button" class="ec-primary mw-wizard-continue">Continuar a subir los capítulos/);
  expect(html).not.toContain('Para continuar falta:');
 });
 it('el seguimiento muestra ambas personas y bloquea Continuar hasta aprobar un título',()=>{
  const input={editorName:'Elena',authorName:'Jhosep',sessions:[{numero:1,tipo:'capitulo',realizada:true,videoUrl:'video',notasGeminiUrl:'gemini'}],numbers:[1],assets:KIT_SLOTS.map(slot=>({slot,chapterNumber:null})),reviews:[{status:'approved',editorialReview:{kind:'chapter',chapterNumber:1,version:1},editorialResponse:null},{status:'approved',editorialReview:{kind:'manuscript',version:1},editorialResponse:null}]};
  const pending=render(<EditorialTrackingPanel tracking={editorialTracking(input)} canContinue={false} busy={false} onContinue={()=>{}}/>);
  expect(pending).toContain('Elena');expect(pending).toContain('Jhosep');expect(pending).toContain('Esperando propuestas de título');expect(pending).toContain('class="editorial-continue" disabled="">Continuar</button>');
  expect(pending).not.toContain('pg-requirements');expect(pending).not.toContain('<input');expect(pending.match(/<button\b/g)).toHaveLength(1);
  const prematurelyEnabled=render(<EditorialTrackingPanel tracking={editorialTracking(input)} canContinue busy={false} onContinue={()=>{}}/>);
  expect(prematurelyEnabled).toContain('class="editorial-continue" disabled="">Continuar</button>');
  const tracking=editorialTracking({...input,reviews:[...input.reviews,{status:'approved',editorialReview:{kind:'titles',version:1},editorialResponse:{selectedTitle:'El gran viaje'}}]});
  const done=render(<EditorialTrackingPanel tracking={tracking} canContinue busy={false} onContinue={()=>{}}/>);
  expect(done).toContain('class="editorial-continue is-ready">Continuar</button>');expect(done.match(/Completada fase/g)).toHaveLength(2);expect(done).not.toMatch(/<button[^>]*disabled/);
  const continuing=render(<EditorialTrackingPanel tracking={tracking} canContinue busy onContinue={()=>{}}/>);
  expect(continuing).toContain('disabled="">Continuando…</button>');
  const blocked=render(<EditorialTrackingPanel tracking={tracking} canContinue={false} busy={false} onContinue={()=>{}}/>);
  expect(blocked).toContain('class="editorial-continue" disabled="">Continuar</button>');
 });
 it('muestra el feedback descargable y permite subir v3 conservando el historial',()=>{
   const html=render(<EditorGuidedProject guide={guide} onBack={()=>{}} onRefetch={async()=>{}}/>);
   for(const text of ['Guía de edición del proyecto','Descargar capítulo 1 con feedback','/feedback','v3','Historial de versiones','Guardar v3 y enviar al Autor','Ajustar el final'])expect(html).toContain(text);
   expect(html).not.toContain('eo-detail');
   expect(html).toContain('data-guide-stage="CAPÍTULOS"');
   expect(html).toContain('Orientación · CAPÍTULOS');expect(html).toContain('Situación de esta etapa');
   expect(html).toContain('Feedback por aplicar');expect(html).toContain('guide-step-link');
   expect(html).toMatch(/<button\b(?=[^>]*disabled)[^>]*><span>04<\/span>Tripa completa/);
 });
 it('la tripa incluye preliminares y se revisa dentro del sistema antes de proponer títulos',()=>{
   const html=render(<EditorGuidedProject guide={{...guide,currentStep:'manuscript',kitComplete:true,chapters:[{number:1,latest:{...review,status:'approved'},history:[review]}]}} onBack={()=>{}} onRefetch={async()=>{}}/>);
   for(const text of ['Tripa completa','Documento Word o PDF','solo la tripa aprobada','Confirmo que esta tripa'])expect(html).toContain(text);
   expect(html).not.toContain('Propuesta 1');
   expect(html).toContain('data-guide-stage="TRIPA COMPLETA"');
 });
 it('incluye entrevistas y estructura en el mismo marco sin duplicar la navegación',()=>{
  const session={id:'structure',numero:1,tipo:'estructura' as const,fechaHora:'2026-12-06T14:00:00Z',duracionMinutos:60,realizada:false,meetUrl:'https://meet.google.com/abc-defg-hij',videoUrl:null,notasGeminiUrl:null,solicitudCambio:null,solicitudCambioPropia:null};
  const html=render(<EditorGuidedProject guide={{...guide,currentStep:'interviews',extraction:{sesiones:[session]}}} onBack={()=>{}} onRefetch={async()=>{}}/>);
  expect(html).toContain('data-guide-stage="ENTREVISTAS"');expect(html).toContain('Reunión de estructura');
  expect(html).toContain('Compartiste el enlace de Meet');expect(html).toContain('Marcar reunión completada');
  expect(html).not.toContain('aria-label="Propuesta de estructura"');
  expect(html.match(/Volver a Mi trabajo/g)).toHaveLength(1);
  expect(html.match(/class="ea-layout"/g)).toHaveLength(1);
 });
 it('la propuesta aparece después de la reunión y mantiene el foco en estructura hasta subirla',()=>{
  const structure={id:'structure',numero:1,tipo:'estructura' as const,fechaHora:'2026-12-01T14:00:00Z',duracionMinutos:60,realizada:true,meetUrl:'https://meet.google.com/abc-defg-hij',videoUrl:'video',notasGeminiUrl:'gemini',solicitudCambio:null,solicitudCambioPropia:null};
  const session={...structure,id:'chapter',tipo:'capitulo' as const,realizada:false,videoUrl:null,notasGeminiUrl:null};
  const html=render(<EditorGuidedProject guide={{...guide,currentStep:'interviews',extraction:{sesiones:[structure,session]}}} onBack={()=>{}} onRefetch={async()=>{}}/>);
  expect(html).toContain('aria-label="Propuesta de estructura"');
  expect(html).toContain('Propuesta de estructura pendiente');
  expect(html).toMatch(/<button\b(?=[^>]*disabled)[^>]*><span aria-hidden="true">2<\/span>Capítulo 1/);
  expect(html).toMatch(/<button\b(?=[^>]*disabled)[^>]*>Continuar a Capítulo 1/);
 });
 it('con la propuesta guardada abre la sesión de capítulo sin repetir la carga de estructura',()=>{
  const structure={id:'structure',numero:1,tipo:'estructura' as const,fechaHora:'2026-12-01T14:00:00Z',duracionMinutos:60,realizada:true,meetUrl:'https://meet.google.com/abc-defg-hij',videoUrl:'video',notasGeminiUrl:'gemini',solicitudCambio:null,solicitudCambioPropia:null};
  const session={...structure,id:'chapter',tipo:'capitulo' as const,realizada:false,videoUrl:null,notasGeminiUrl:null};
  const html=render(<EditorGuidedProject guide={{...guide,currentStep:'interviews',assets:[{id:'proposal',slot:'structure_proposal',chapterNumber:null,version:1,name:'Propuesta v1.pdf',url:'/proposal',createdAt:'2026-12-01T15:00:00Z'}],extraction:{sesiones:[structure,session]}}} onBack={()=>{}} onRefetch={async()=>{}}/>);
  expect(html).not.toContain('aria-label="Propuesta de estructura"');
  expect(html).toContain('is-active"><span aria-hidden="true">2</span>Capítulo 1');
  expect(html).toContain('Marcar reunión completada');
 });
 it('distingue la espera del Autor de una acción pendiente del Editor',()=>{
  const html=render(<EditorGuidedProject guide={{...guide,chapters:[{number:1,latest:{...review,status:'pending'},history:[review]}]}} onBack={()=>{}} onRefetch={async()=>{}}/>);
  expect(html).toContain('guide-rail-waiting');expect(html).toContain('El Autor está revisando el capítulo 1');
  expect(html).not.toContain('Guardar v3 y enviar al Autor');
 });
 it('presenta la edición completada con el mismo diseño y pasos aprobados',()=>{
  const approved={...review,status:'approved' as const};
  const html=render(<EditorGuidedProject guide={{...guide,currentStep:'complete',chapters:[{number:1,latest:approved,history:[approved]}],manuscript:approved,titles:approved,selectedTitle:'Nuestro libro'}} onBack={()=>{}} onRefetch={async()=>{}}/>);
  expect(html).toContain('data-guide-stage="EDICIÓN COMPLETADA"');expect(html).toContain('guide-rail-done');
  expect(html).toContain('Título aprobado');expect(html).not.toContain('Documento Word o PDF');
 });
 it('el Autor elige un título o puede pedir nuevas propuestas sin comentario obligatorio',()=>{
   const a:Approval={id:'title',projectId:'project',projectTitle:'Nuestro libro',type:'titulos_propuestos',title:'Títulos propuestos · v1',instructions:'Elige uno',status:'pending',requestedAt:'2026-11-20T12:00:00Z',dueAt:null,feedback:null,decidedAt:null,previousId:null,sentBy:'Editor',external:false,overdueDays:0,documents:[],editorialReview:{kind:'titles',version:1,requestKey:'key',proposedTitles:['Una vida','Otro camino']}};
   const html=render(<AuthorEditorialApproval approval={a}/>);
   for(const text of ['Una vida','Otro camino','type="radio"','No aprobar','Comentarios (opcionales)','Aprobar título elegido'])expect(html).toContain(text);
   expect(html).not.toContain('obligatorios');
 });
});
