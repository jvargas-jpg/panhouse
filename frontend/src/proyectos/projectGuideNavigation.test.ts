import {describe,it,expect} from 'vitest';
import type {GuidePath,ProjectGuide} from '../../../shared/projectGuide';
import type {PreparacionProyecto} from '../../../shared/operacionEspecialista';
import {canonicalGuideProcess,projectEntryPath} from './projectGuideNavigation';
const path=(id:string,state:GuidePath['state']='Disponible',task?:GuidePath['preparationTask'])=>({id,state,preparationTask:task} as GuidePath);
const guide=(currentPath:string,paths:GuidePath[])=>({mode:'operate',currentPath,paths} as ProjectGuide);
const ready={recibidoEn:'2026-11-24T12:00:00Z',workspace:{status:'READY',contextChanged:false}} as PreparacionProyecto;
describe('Entrada al proyecto según el recorrido',()=>{
 it('dirige los enlaces antiguos de Calidad y aprobaciones internas al recorrido de Diseño',()=>{
  const g=guide('diseno',[{...path('diseno','Esperando tercero'),designHandoff:true}]);
  expect(canonicalGuideProcess(g,'calidad')).toBe('diseno');expect(canonicalGuideProcess(g,'aprobacion_autor')).toBe('diseno');
  expect(canonicalGuideProcess(guide('calidad',[path('calidad')]),'calidad')).toBe('calidad');
 });
 it('una bienvenida verde avanza por las tareas independientes antes de solicitar Editor',()=>{
  const g=guide('edicion',[path('preparacion_inicial','Completado'),path('primer_contacto','Completado','contact'),path('organizar_documentos','Disponible','documents'),path('programar_extraccion','Completado','extraction_schedule'),path('edicion')]);
  expect(projectEntryPath(g,ready)).toBe('organizar_documentos');
  g.paths.find(p=>p.id==='organizar_documentos')!.state='Completado';
  expect(projectEntryPath(g,ready)).toBe('edicion');
 });
 it('abre bienvenida/carpetas antes de las tareas independientes',()=>{
  const g=guide('preparacion_inicial',[path('preparacion_inicial'),path('primer_contacto','Disponible','contact')]);
  expect(projectEntryPath(g,{} as PreparacionProyecto)).toBe('preparacion_inicial');
  expect(projectEntryPath(g,{workspace:{status:'READY',contextChanged:true}} as PreparacionProyecto)).toBe('preparacion_inicial');
  expect(projectEntryPath(g,{workspace:{status:'READY',contextChanged:false}} as PreparacionProyecto)).toBe('preparacion_inicial');
 });
 it('sigue contacto, archivos iniciales y programación de extracciones',()=>{
  const g=guide('preparacion_inicial',[path('preparacion_inicial'),path('organizar_documentos','Disponible','documents'),path('programar_extraccion','Disponible','extraction_schedule'),path('primer_contacto','Disponible','contact')]);
  expect(projectEntryPath(g,ready)).toBe('primer_contacto');
  g.paths.find(p=>p.id==='primer_contacto')!.state='Completado';
  expect(projectEntryPath(g,ready)).toBe('organizar_documentos');
  g.paths.find(p=>p.id==='organizar_documentos')!.state='Completado';
  expect(projectEntryPath(g,ready)).toBe('programar_extraccion');
  g.paths.find(p=>p.id==='programar_extraccion')!.state='Completado';g.paths.push(path('edicion','Esperando tercero'));
  expect(projectEntryPath(g,ready)).toBe('edicion');
 });
 it('mantiene Edición lineal incluso mientras espera a un tercero',()=>{
  const g=guide('edicion',[path('edicion','Esperando tercero'),path('correccion'),path('direccion_creativa')]);
  expect(projectEntryPath(g,ready)).toBe('edicion');
 });
 it('abre el mapa al llegar a las ramas posteriores a Edición',()=>{
  const g=guide('correccion',[path('edicion','Completado'),path('correccion','Esperando tercero'),path('direccion_creativa')]);
  expect(projectEntryPath(g,ready)).toBeNull();
 });
 it('no reabre la programación histórica cuando ya se llegó a Corrección y Creativa',()=>{
  const sessions={...path('programar_extraccion','Disponible','extraction_schedule'),historicalReadOnly:false,canOperate:true};
  const g=guide('correccion',[path('preparacion_inicial','Completado'),sessions,path('edicion','Completado'),path('correccion','Esperando tercero'),path('direccion_creativa')]);
  expect(projectEntryPath(g,ready)).toBeNull();
  g.paths.find(p=>p.id==='correccion')!.state='Completado';
  g.paths.find(p=>p.id==='direccion_creativa')!.state='Completado';
  g.paths.push(path('diseno'));g.currentPath='diseno';
  expect(projectEntryPath(g,ready)).toBe('diseno');
 });
 it('durante Edición permite administrar la agenda sin convertirla en la entrada del proyecto',()=>{
  const welcome={...path('preparacion_inicial','Completado'),historicalReadOnly:true};
  const sessions={...path('programar_extraccion','Disponible','extraction_schedule'),historicalReadOnly:false,canOperate:true};
  const g=guide('edicion',[welcome,sessions,path('edicion','Esperando tercero'),path('correccion')]);
  expect(projectEntryPath(g,ready)).toBe('edicion');
 });
 it('abre la única rama disponible y excluye terminadas o bloqueadas',()=>{
  const g=guide('correccion',[path('correccion','Bloqueado'),path('direccion_creativa'),path('diseno','Bloqueado'),path('edicion','Completado')]);
  expect(projectEntryPath(g,ready)).toBe('direccion_creativa');
 });
 it('conserva la entrada de supervisión y el recorrido de proyectos sin acciones',()=>{
  const g=guide('edicion',[path('edicion')]);g.mode='supervise';expect(projectEntryPath(g,ready)).toBeNull();
  expect(projectEntryPath(guide('',[path('edicion','Completado')]),ready)).toBeNull();
 });
});
