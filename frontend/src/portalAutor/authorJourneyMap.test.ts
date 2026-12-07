import { describe, expect, it } from 'vitest';
import type { AuthorJourney, AuthorJourneyPhase, AuthorJourneyState, AuthorJourneyStep } from '../../../shared/authorJourney';
import { authorJourneyMap } from './authorJourneyMap';
const step=(id:string,state:AuthorJourneyState='pending'):AuthorJourneyStep=>({id,label:id,state,responsible:'Especialista',detail:'Detalle privado hasta señalar el punto',completedAt:null,dueAt:null});
const phase=(id:string,steps:AuthorJourneyStep[],state:AuthorJourneyState='pending'):AuthorJourneyPhase=>({id,label:id,state,summary:id,steps,completedSteps:steps.filter(s=>s.state==='completed').length,totalSteps:steps.length});
const journey=(phases:AuthorJourneyPhase[]):AuthorJourney=>({phases,headline:'En curso',detail:'',responsible:null,currentPhase:'edicion',progressPercent:20,completedSteps:2,totalSteps:20,scopeConfirmed:true,paused:false,asOf:'2026-11-24T12:00:00Z'});
const editorial=()=>journey([
 phase('preparacion_inicial',[step('welcome','completed'),step('folders','completed'),step('first-meeting','completed'),step('initial:minutaUrl','completed'),step('initial:grabacionUrl','completed')],'completed'),
 phase('edicion',[step('chapter_feedback','waiting')],'waiting'),phase('correccion',[step('correction')]),phase('direccion_creativa',[step('creative')]),
 phase('diseno',[step('design_sample'),step('sample_approval'),step('layout'),step('cover'),step('cover:revision2')]),
 phase('calidad',[step('quality')]),phase('validacion_cubierta',[step('cover_approval')]),phase('soporte_digital',[step('digital')]),phase('lanzamiento',[step('launch')]),
]);
describe('Mapa sencillo del recorrido editorial',()=>{
 it('bifurca Edición en Corrección y Portada, y reúne ambas ramas en una sola Calidad',()=>{
  const map=authorJourneyMap(editorial());
  expect(map.edges).toContainEqual({from:'edicion',to:'correccion'});expect(map.edges).toContainEqual({from:'edicion',to:'portada'});
  expect(map.edges).toContainEqual({from:'correccion',to:'diagramacion'});expect(map.edges).toContainEqual({from:'diagramacion',to:'calidad'});expect(map.edges).toContainEqual({from:'portada',to:'calidad'});
  expect(map.edges).not.toContainEqual({from:'correccion',to:'portada'});expect(map.nodes.filter(n=>n.id==='calidad')).toHaveLength(1);
  expect(map.nodes.find(n=>n.id==='correccion')!.x).toBeLessThan(300);expect(map.nodes.find(n=>n.id==='portada')!.x).toBeGreaterThan(300);
  expect(map.nodes.find(n=>n.id==='calidad')!.description).toContain('Calidad, Validadores y Soporte editorial');
 });
 it('separa el trabajo de cubierta del interior y conserva todos los pasos reales sin duplicarlos',()=>{
  const data=editorial(),before=JSON.stringify(data),map=authorJourneyMap(data);
  expect(map.nodes.find(n=>n.id==='portada')!.steps.map(s=>s.id)).toEqual(['creative','cover','cover:revision2']);
  expect(map.nodes.find(n=>n.id==='diagramacion')!.steps.map(s=>s.id)).toEqual(['design_sample','sample_approval','layout']);
  expect(map.nodes.flatMap(n=>n.steps.map(s=>s.id)).sort()).toEqual(data.phases.flatMap(p=>p.steps.map(s=>s.id)).sort());expect(JSON.stringify(data)).toBe(before);
 });
 it('agrupa archivos en un punto y mantiene su avance parcial y la explicación del siguiente paso',()=>{
  const map=authorJourneyMap(journey([phase('preparacion_inicial',[step('welcome','completed'),step('folders','completed'),step('initial:minutaUrl','completed'),step('initial:grabacionUrl','active')],'active')]));
  expect(map.nodes.map(n=>n.label)).toEqual(['Inicio','Carpetas','Archivos']);expect(map.nodes[0].state).toBe('completed');expect(map.nodes[2].state).toBe('active');expect(map.nodes[2].steps.filter(s=>s.state==='completed')).toHaveLength(1);expect(map.nodes[2].description).toContain('Especialista sube los archivos');expect(map.nodes[2].currentDetail).toBeTruthy();
 });
 it('no inventa una etapa de Edición ni ramas de servicios que no las incluyen',()=>{
  const map=authorJourneyMap(journey([phase('correccion',[step('correction')]),phase('calidad',[step('quality')])]));
  expect(map.nodes.map(n=>n.id)).toEqual(['correccion','calidad']);expect(map.edges).toEqual([{from:'correccion',to:'calidad'}]);expect(map.nodes.every(n=>n.x===300)).toBe(true);
 });
 it('muestra las dos ramas activas y no da por terminada Calidad porque solo la cubierta haya acabado',()=>{
  const data=editorial();data.phases.find(p=>p.id==='correccion')!.state='active';data.phases.find(p=>p.id==='correccion')!.steps[0].state='active';data.phases.find(p=>p.id==='direccion_creativa')!.state='active';
  const cover=data.phases.find(p=>p.id==='validacion_cubierta')!;cover.state='completed';cover.steps.forEach(s=>s.state='completed');
  const map=authorJourneyMap(data);expect(map.nodes.find(n=>n.id==='correccion')!.state).toBe('active');expect(map.nodes.find(n=>n.id==='portada')!.state).toBe('active');expect(map.nodes.find(n=>n.id==='calidad')!.state).not.toBe('completed');
 });
});
