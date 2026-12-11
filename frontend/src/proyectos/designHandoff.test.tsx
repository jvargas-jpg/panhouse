import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {describe,it,expect,vi} from 'vitest';
import {DesignHandoffPanel} from './DesignHandoffPanel';
import {ExternalDesignPage} from '../externo/ExternalDesignPage';
import type {DesignHandoffView} from '../../../shared/designHandoff';
vi.stubGlobal('React',React);
const id='11111111-1111-4111-8111-111111111111',token='a'.repeat(64),url='http://localhost:5173/externo/diseno#'+id+'.'+token;
const ready:DesignHandoffView={id:null,title:'Una historia en papel',ready:true,requirements:[],files:{},deliveries:{},designerUrl:null,issuedAt:null,completedAt:null};
function render(data:DesignHandoffView,external=false){
 const cache=new QueryClient({defaultOptions:{queries:{staleTime:Infinity,retry:false}}});cache.setQueryData(['auth','me'],{id:'specialist',rol:'especialista'});cache.setQueryData(['design-handoff','project'],data);cache.setQueryData(['external-design',id],data);cache.setQueryData(['diseno','proyecto','project'],{trabajos:[]});vi.stubGlobal('window',{location:{hash:'#'+id+'.'+token}});
 try{return renderToStaticMarkup(<QueryClientProvider client={cache}>{external?<ExternalDesignPage/>:<DesignHandoffPanel projectId="project"/>}</QueryClientProvider>);}finally{cache.clear();vi.unstubAllGlobals();vi.stubGlobal('React',React);}
}
const shared={...ready,id,designerId:'designer-a',designerName:'Designer A',issuedAt:'2026-12-08T15:00:00Z',designerUrl:url,files:{sample:{name:'Muestra de diagramación.pdf',url:'https://drive.google.com/sample'},manuscript:{name:'Tripa completa para diagramar.docx',url:'https://drive.google.com/manuscript'},synopsis:{name:'Sinopsis de contraportada.pdf',url:'https://drive.google.com/synopsis'},coverPdf:{name:'Portada aprobada.pdf',url:'https://drive.google.com/cover'},coverImage:{name:'portada.png',url:'https://drive.google.com/image'}}};
describe('Diseño · guía del Especialista y enlace del diseñador',()=>{
 it('habilita Continuar con ambas aprobaciones aunque el diseñador no haya continuado',()=>{
  const html=render({...shared,stage:'author_approved',designerContinued:false,reviews:{cover:{number:0,name:'Cubierta',status:'approved',hasFeedbackFile:false},sample:{number:0,name:'Muestra',status:'approved',hasFeedbackFile:false}}});expect(html).toMatch(/class="pg-primary">Continuar →/);expect(html).not.toContain('confirme la continuación');
 });
 it('da una nueva bienvenida al diseñador antes de abrir la tripa completa',()=>{
  const html=render({...shared,stage:'manuscript_welcome'},true);expect(html).toContain('El Autor aprobó la cubierta y la muestra');expect(html).toContain('Jefatura asignará al Validador.');expect(html).toContain('Continuar →');expect(html).not.toContain('type="file"');
 });
 it('muestra primero la elección del diseñador y reserva los formularios para después',()=>{
  const html=render(ready);expect(html).toContain('Elige al diseñador de este libro');expect(html).toContain('Elegir diseñador y continuar');expect(html).not.toContain('type="file"');expect(html).not.toContain('Copiar enlace');
 });
 it('muestra los tres archivos después de elegir y envía por Slack sin enseñar el enlace',()=>{
  const html=render({...ready,id,designerId:'designer-a',designerName:'Designer A',slack:{configured:true,destination:'U1234567890',pending:0,inviteStatus:'not_sent'}});expect(html.match(/type="file"/g)).toHaveLength(3);expect(html).toContain('Sinopsis de contraportada');expect(html).toContain('Enviar al diseñador por Slack');expect(html).not.toContain('Generar enlace');expect(html).not.toContain('Copiar enlace');
 });
 it('debajo del diseñador confirma el link y luego el inicio, con el Autor esperando para aprobación',()=>{
  const data={...shared,stage:'welcome' as const,slack:{configured:true,destination:'U1234567890',pending:0,inviteStatus:'sent' as const}};
  const sent=render(data);expect(sent).toContain('Link enviado');expect(sent).toContain('Esperando para aprobación');expect(sent).not.toContain(url);expect(sent).not.toContain('Copiar enlace');
  const started=render({...data,designerStarted:true,stage:'author_review'});expect(started).toContain('Preparando los archivos');expect(started).toContain('Esperando para aprobación');expect(started).not.toContain('Link enviado');
  expect(render({...data,slack:{...data.slack,inviteStatus:'pending'}})).toContain('Envío del link pendiente');
 });
 it('presenta bienvenida y reserva la tripa en el primer paso del diseñador',()=>{
  const html=render({...shared,stage:'welcome',files:{sample:shared.files.sample,coverPdf:shared.files.coverPdf,coverImage:shared.files.coverImage}},true);expect(html).toContain('Bienvenido a tu mesa de diseño');expect(html).not.toContain('type="file"');expect(html).toContain('Continuar →');
 });
 it('permite corregir la muestra y mantiene la cubierta pendiente sin mostrar tripa',()=>{
  const html=render({...shared,stage:'author_review',files:{sample:shared.files.sample,coverPdf:shared.files.coverPdf,coverImage:shared.files.coverImage},reviews:{cover:{number:0,name:'V0 Cubierta.pdf',status:'pending',hasFeedbackFile:false},sample:{number:1,name:'V1 Muestra.pdf',status:'changes_requested',feedback:'Ajustar márgenes',hasFeedbackFile:true}}},true);expect(html).toContain('Ajustar márgenes');expect(html).toContain('Descargar comentarios del Autor');expect(html).toContain('V2 Muestra de diagramación');expect(html.match(/type="file"/g)).toHaveLength(1);expect(html).not.toContain('V0 Tripa');expect(html).not.toContain('Tripa completa para diagramar.docx');
 });
 it('habilita la revisión de tripa y la solicitud de Validador en sus pasos correspondientes',()=>{
  const html=render({...shared,stage:'validator_request',specialistContinued:true,reviews:{cover:{number:0,name:'Cubierta',status:'approved',hasFeedbackFile:false},sample:{number:0,name:'Muestra',status:'approved',hasFeedbackFile:false}}});expect(html).toContain('Seguimiento de Diseñador y Validador');expect(html).toContain('Solicitar Validador');
  const designer=render({...shared,stage:'manuscript',manuscript:{number:2,name:'V2 Tripa.pdf',status:'changes_requested',feedback:'Corregir índice',hasFeedbackFile:true}},true);expect(designer).toContain('V3 Tripa');expect(designer).toContain('Descargar tripa con comentarios');expect(designer).not.toContain('Subir y enviar al Autor');
 });
 it('el diseñador espera V0 del Validador y luego espera al Autor sin poder subir',()=>{
  const v0=render({...shared,stage:'manuscript',manuscript:{number:0,name:'Tripa para comentar',status:'pending',hasFeedbackFile:false}},true);expect(v0).toContain('Esperando V0 con comentarios del Validador');expect(v0).not.toContain('type="file"');
  const author=render({...shared,stage:'manuscript_author',manuscript:{number:2,name:'V2 Tripa.pdf',status:'approved',hasFeedbackFile:false}},true);expect(author).toContain('El Autor está revisando');expect(author).not.toContain('type="file"');
 });
 it('los comentarios del Autor esperan al Validador antes de habilitar otra entrega del diseñador',()=>{
  const data={...shared,stage:'author_feedback' as const,manuscript:{number:2,name:'V2 Tripa.pdf',status:'pending',hasFeedbackFile:false},authorReview:{number:2,name:'V2 Tripa.pdf',status:'changes_requested',hasFeedbackFile:true}};
  const waiting=render(data,true);expect(waiting).toContain('El Autor envió comentarios al Validador');expect(waiting).not.toContain('type="file"');expect(waiting).not.toContain('Descargar comentarios del Autor');
  const forwarded=render({...data,manuscript:{...data.manuscript,status:'changes_requested',hasFeedbackFile:true}},true);expect(forwarded).toContain('Descargar tripa con comentarios');expect(forwarded).toContain('V3 Tripa');expect(forwarded.match(/type="file"/g)).toHaveLength(1);
 });
 it('solo habilita paquete final al terminar Autor y Revisión Final y muestra las versiones aprobadas',()=>{
  const files=[{label:'Cubierta aprobada final',name:'V2 Cubierta.pdf'},{label:'Tripa aprobada en Revisión Final',name:'V9 Tripa.pdf'}];
  const data={...shared,specialistContinued:true,finalReview:{started:true,approved:true},finalPackage:{requested:false,received:false,approvedFiles:files}};
  const waiting=render({...data,stage:'package_ready'},true);expect(waiting).toContain('En espera de la solicitud del Especialista');expect(waiting).not.toContain('type="file"');
  const requested=render({...data,stage:'final_package',finalPackage:{...data.finalPackage,requested:true}},true);expect(requested).toContain('Por medio del presente solicitamos');expect(requested).toContain('V2 Cubierta.pdf');expect(requested).toContain('V9 Tripa.pdf');expect(requested).toContain('accept=".zip,application/zip"');
  const specialist=render({...data,stage:'package_ready'});expect(specialist).toContain('Autor y Revisión Final listos');expect(specialist).toContain('Continuar →');
  expect(render({...data,stage:'final_package',finalPackage:{...data.finalPackage,requested:true}})).toContain('En espera del diseñador');
 });
 it('el diseñador descarga los cinco archivos y puede subir ambas versiones con nombre automático',()=>{
  const html=render({...shared,designerUrl:null},true);expect(html.match(/>Descargar /g)).toHaveLength(5);expect(html).toContain('V0 Cubierta');expect(html).toContain('V0 Tripa');expect(html.match(/type="file"/g)).toHaveLength(2);expect(html).toContain('Completar y enviar');expect(html).toContain('conservando el formato');expect(html).not.toContain('Copiar enlace');
 });
 it('al completar informa al diseñador y retira los formularios de entrega',()=>{
  const html=render({...shared,completedAt:'2026-12-08T16:00:00Z'},true);expect(html).toContain('Entrega completada y enviada');expect(html).not.toContain('type="file"');expect(html).not.toContain('Completar y enviar');
 });
});
