import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ValidationGuide, ValidationInbox, ValidationReview, type ValidationDetail, type ValidationRow } from './ValidacionesPage';
import { ValidationNavigation } from './ValidationUi';
import { validationDesignWait, validationWorkIdentity } from '../../../shared/validationWork.js';
import { ValidationDashboard, ValidationProjects, validationSummary } from './ValidationWorkspace';
vi.stubGlobal('React', React);
const detail: ValidationDetail = { ...validationWorkIdentity('diagramacion', 1), id: 'phase', title: 'Libro QA', author: 'Elisa Vega', phase: 'Calidad · Validación Fase 1', phaseNumber: 1, round: 1, version: 'V0', dueAt: null, provider: 'Estudio X', assignmentId: 'assignment', started: false, canApprove: false, upload: null, materials: [{ label: 'Versión para revisar', role: 'current', url: '/api/validaciones/phase/archivo' }] };
function render(d: ValidationDetail, step = 1) { const cache = new QueryClient(); const html = renderToStaticMarkup(<QueryClientProvider client={cache}><ValidationReview detail={d} refresh={() => {}} step={step} onStep={()=>{}}/></QueryClientProvider>); cache.clear(); return html; }
describe('Bandeja enfocada de Validadores', () => {
 it('recibe el archivo del Autor y exige preparar los comentarios antes de confirmar ajustes',()=>{
  const html=render({...detail,version:'V2',phaseNumber:2,canApprove:false,authorFeedback:{text:'Revisar los títulos'},materials:[{label:'Archivo con comentarios del Autor',role:'author_comments',url:'/api/validaciones/phase/archivo?material=author_comments'}]});
  expect(html).toContain('Archivo con comentarios del Autor');expect(html).toContain('Revisar los títulos');expect(html).toContain('Prepara los comentarios del Autor para Diseño');expect(html).not.toContain('Marcar cambios como aplicados');
 });
 it('ofrece bienvenida antes de recibir V0 y espera archivos sin inventar una revisión',()=>{
  const cache=new QueryClient(),d={...detail,waitingForDesign:true,materials:[]};const html=renderToStaticMarkup(<QueryClientProvider client={cache}><ValidationGuide detail={d} refresh={()=>{}}/></QueryClientProvider>);expect(html).toContain('Bienvenido a la validación');expect(html).toContain('Esperando archivos del diseñador');expect(html).toContain('Continuar →');expect(html).not.toContain('type="file"');cache.clear();
 });
 it('muestra el estado de espera en la bandeja sin anunciar una versión recibida',()=>{
  const row:ValidationRow={...detail,pages:null,validator:'Ana',requested:true,assigned:true,status:'Esperando archivos',waitingForDesign:true};const html=renderToStaticMarkup(<ValidationInbox items={[row]} onSelect={()=>{}}/>);expect(html).toContain('Esperando archivos del diseñador');expect(html).toContain('Abrir guía');expect(html).not.toContain('Versión recibida');
 });
 it.each([0,1,2,3,9])('mantiene la espera después de comentar V%s sin ofrecer otro envío',version=>{
  const wait=validationDesignWait(version),current=`V${version}`,expected=`V${version+1}`;
  const d={...detail,...wait,version:current,started:true,canApprove:false,materials:[]};
  const cache=new QueryClient();const html=renderToStaticMarkup(<QueryClientProvider client={cache}><ValidationGuide detail={d} refresh={()=>{}}/></QueryClientProvider>);
  expect(html).toContain(`Esperando ${expected} del diseñador`);expect(html).toContain(`Enviaste los comentarios de ${current}`);expect(html).toContain('COMENTARIOS ENVIADOS');expect(html).not.toContain('type="file"');expect(html).not.toContain('Enviar cambios para aplicar');expect(html).not.toContain('Continuar →');cache.clear();
  const row:ValidationRow={...d,pages:null,validator:'Manuel',requested:true,assigned:true};
  const projects=renderToStaticMarkup(<StaticRouter location="/?vista=proyectos"><ValidationProjects items={[row]}/></StaticRouter>);
  expect(projects).toContain(`Esperando ${expected} del diseñador`);expect(projects).toContain(`Próxima: ${expected}`);expect(projects).not.toContain('Revisión disponible');
  const home=renderToStaticMarkup(<StaticRouter location="/"><ValidationDashboard items={[row]} name="Manuel"/></StaticRouter>);expect(home).toContain(`Esperando ${expected} del diseñador`);expect(validationSummary([row])).toEqual({total:1,ready:0,waiting:1,overdue:0});
 });
 it('V0 conduce a comentarios y nunca ofrece marcar los cambios como aplicados', () => {
  const html=render({...detail,canApprove:true});expect(html).toContain('Agregar comentarios →');expect(html).toContain('Primera revisión · V0');expect(html).not.toContain('>Marcar cambios como aplicados</button>');expect(html).not.toContain('type="file"');
  const comments=render(detail,2);expect(comments).toMatch(/disabled=""[^>]*>Enviar comentarios al diseñador/);expect(comments).toContain('Sube primero el archivo con tus comentarios.');expect(comments).toContain('V0_F1_R1_correcciones_a_aplicar_');expect(comments).toContain('Arrastra aquí el archivo revisado');
 });
 it.each(['V1','V2','V3'])('%s permite confirmar directamente junto a los archivos o abrir nuevos comentarios', version => {
  const html = render({ ...detail, version, canApprove: true });expect(html).toContain('¿Se aplicaron todos los cambios?');expect(html).toMatch(/class="vr-primary">Marcar cambios como aplicados/);expect(html).toContain('Enviar nuevos comentarios →');expect(html).toContain('href="/api/validaciones/phase/archivo"');expect(html).not.toContain('type="file"');expect(html).not.toContain('Continuar al envío');
 });
 it('el formulario solo envía al diseñador con un archivo confirmado y conserva la versión de destino',()=>{
  const d={...detail,version:'V1',canApprove:true};expect(render(d,2)).toMatch(/disabled=""[^>]*>Enviar comentarios al diseñador/);
  const uploaded=render({...d,upload:{fileId:'drive-file',name:'V1_comentarios.pdf'}},2);expect(uploaded).toMatch(/class="vr-primary">Enviar comentarios al diseñador/);expect(uploaded).toContain('esperando V2 del diseñador');expect(uploaded).toContain('Guardado correctamente en Drive');expect(uploaded).not.toContain('>Marcar cambios como aplicados</button>');
 });
 it.each([['/', 'Inicio'], ['/?vista=proyectos', 'Proyectos'], ['/?validacion=phase', 'Proyectos']])('la navegación marca la sección activa en %s', (location, active) => { const html = renderToStaticMarkup(<StaticRouter location={location}><ValidationNavigation/></StaticRouter>); expect(html).toContain('Inicio'); expect(html).toContain('Proyectos'); expect(html).toMatch(new RegExp(`aria-current="page"[^>]*>.*?</svg>${active}</a>`)); expect(html.match(/aria-current="page"/g)).toHaveLength(1); for (const label of ['Mi trabajo', 'Historial', 'Mis solicitudes']) expect(html).not.toContain(label); });
 it.each([false,true])('abre siempre una bienvenida sin exponer el formulario aunque started sea %s', started => {
  const cache=new QueryClient();const html=renderToStaticMarkup(<QueryClientProvider client={cache}><ValidationGuide detail={{...detail,started}} refresh={()=>{}} onBack={()=>{}}/></QueryClientProvider>);
  for(const text of ['guide-step-layout','BIENVENIDA','Volver a Proyectos','Bienvenido a la validación','Libro QA','Elisa Vega','Pasos de tu validación'])expect(html).toContain(text);
  expect(html).not.toContain('type="file"');expect(html).not.toContain('Enviar cambios para aplicar');cache.clear();
 });
 it('la guía de cubierta no afirma aprobaciones del Autor ni habla de una tripa diagramada',()=>{
  const cache=new QueryClient();const html=renderToStaticMarkup(<QueryClientProvider client={cache}><ValidationGuide detail={{...detail,...validationWorkIdentity('cubierta_extendida',0)}} refresh={()=>{}}/></QueryClientProvider>);
  expect(html).toContain('revisar la cubierta');expect(html).not.toContain('El Autor ya aprobó');expect(html).not.toContain('tripa diagramada');cache.clear();
 });
 it.each([1,2])('separa revisión y comentarios en el paso %s',step=>{
  const cache=new QueryClient();const html=renderToStaticMarkup(<QueryClientProvider client={cache}><ValidationReview detail={detail} refresh={()=>{}} step={step} onStep={()=>{}}/></QueryClientProvider>);
  expect(html.includes('type="file"')).toBe(step===2);expect(html.includes('href="/api/validaciones/phase/archivo"')).toBe(step===1);expect(html.includes('>Enviar comentarios al diseñador</button>')).toBe(step===2);cache.clear();
 });
 it('el resumen separa entregas pendientes de revisiones disponibles y sus atrasos',()=>{
  const base:ValidationRow={...detail,pages:null,validator:'Manuel',requested:true,assigned:true,status:'Asignado'};
  const items=[{...base,id:'ready',dueAt:'2026-12-08T12:00:00Z'},{...base,id:'future',dueAt:'2026-12-12T12:00:00Z'},{...base,id:'waiting',waitingForDesign:true,dueAt:'2026-12-07T12:00:00Z'}];
  expect(validationSummary(items,Date.parse('2026-12-09T12:00:00Z'))).toEqual({total:3,ready:2,waiting:1,overdue:1});expect(validationSummary([])).toEqual({total:0,ready:0,waiting:0,overdue:0});
 });
 it('Inicio enlaza a la guía asignada y Proyectos muestra la versión real sin inventar una entrega durante la espera',()=>{
  const row:ValidationRow={...detail,pages:null,validator:'Manuel',requested:true,assigned:true,status:'Asignado'};
  const home=renderToStaticMarkup(<StaticRouter location="/"><ValidationDashboard items={[row]} name="Manuel"/></StaticRouter>);expect(home).toContain('Bienvenido, Manuel');expect(home).toContain('validacion=phase');expect(home).toContain('Requieren tu atención');
  const projects=renderToStaticMarkup(<StaticRouter location="/?vista=proyectos"><ValidationProjects items={[{...row,waitingForDesign:true}]} /></StaticRouter>);expect(projects).toContain('Tus proyectos');expect(projects).toContain('Esperando a Diseño');expect(projects).toContain('Pendiente de entrega');expect(projects).not.toContain('V0');
 });
 it('Revisión Final reutiliza revisión y archivos sin datos comerciales o historial', () => { const html = render({ ...detail, ...validationWorkIdentity('diagramacion', 3), phase: 'Calidad · Revisión Final', phaseNumber: 3 }); expect(html).toContain('Calidad · Revisión Final'); for (const label of ['Contrato', 'Comercial', 'Peso', 'Project 360', 'Historial', 'RRPP']) expect(html).not.toContain(label); });
 it('una sola bandeja mezcla Calidad y Soporte Editorial como contextos de trabajo', () => {
  const base: ValidationRow = { ...validationWorkIdentity('diagramacion', 1), id: 'a', title: 'Proyecto A', author: 'Autora', phase: '', round: 1, version: 'V0', dueAt: null, pages: null, provider: null, validator: 'Ana', requested: true, assigned: true, status: 'Esperando revisión del Validador' };
  const items = [base, { ...base, ...validationWorkIdentity('cubierta_extendida', 0), id: 'b', title: 'Proyecto B' }, { ...base, ...validationWorkIdentity('diagramacion', 3), id: 'c', title: 'Proyecto C' }];
  const html = renderToStaticMarkup(<ValidationInbox items={items} onSelect={() => {}}/>);
  for (const label of ['Proyecto A', 'Proyecto B', 'Proyecto C', 'Calidad · Validación Fase 1', 'Soporte Editorial · Revisión de cubierta', 'Calidad · Revisión Final']) expect(html).toContain(label);
  expect(html.match(/vr-job/g)).toHaveLength(3);
  expect(html).not.toContain('soporte_editorial');
 });
 it('cubierta usa su tipo de trabajo y no muestra una fase de Calidad', () => {
  const html = render({ ...detail, ...validationWorkIdentity('cubierta_extendida', 0), phaseNumber: 0, version: 'V1', canApprove: true },2);
  expect(html).toContain('Soporte Editorial · Revisión de cubierta');
  expect(html).toContain('V1_CUBIERTA_R1_');
  expect(html).not.toContain('Revisar colección');
  expect(html).not.toContain('Calidad ·');
 });
});
