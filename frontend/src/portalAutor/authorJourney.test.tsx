import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AuthorJourneySnapshot, AuthorJourneyTimeline } from './AuthorJourney';
import { AuthorHomeShowcase } from './AuthorHomeShowcase';
import { JourneyGraph } from './AuthorJourneyGraph';
import type { AuthorJourney } from '../../../shared/authorJourney';
import type { AuthorMeeting, AuthorProject } from './authorPortalApi';
vi.stubGlobal('React',React);
const journey:AuthorJourney={headline:'Tu Especialista está preparando los archivos de tu primera reunión',detail:'3 de 7 archivos registrados.',responsible:'Especialista',currentPhase:'preparacion_inicial',progressPercent:12,completedSteps:3,totalSteps:10,scopeConfirmed:false,paused:false,asOf:'2026-12-08T15:00:00Z',phases:[{id:'preparacion_inicial',label:'Preparación de tu proyecto',state:'active',summary:'3 de 7 archivos iniciales registrados.',completedSteps:3,totalSteps:10,steps:[{id:'initial:minutaUrl',label:'Minuta operativa',state:'completed',responsible:'Especialista',detail:'Archivo registrado en el proyecto.',completedAt:'2026-12-08T13:00:00Z',dueAt:null},{id:'initial:diagnosticoLibroUrl',label:'Diagnóstico del libro',state:'active',responsible:'Especialista',detail:'Preparando el siguiente archivo.',completedAt:null,dueAt:null}]}]};
const project:AuthorProject={id:'book',title:'Mi libro',service:'Escritura Fantasma',serviceCode:'EF',startDate:null,plannedStart:'2026-12-01',estimatedDate:null,specialist:'Alicia',stage:0,stageLabel:'Ingreso',status:'En curso',nextMilestone:journey.headline,journey};
const meeting:AuthorMeeting={id:'eight',projectId:'book',projectTitle:'Mi libro',fechaHora:'2026-12-08T13:00:00Z',numero:1,duracionMinutos:60,meetUrl:'https://meet.google.com/aaa-bbbb-ccc',isCurrent:true,canJoin:true,timing:'late',kind:'extraccion',solicitudCambioId:null,solicitudCambioFechaHora:null,solicitudCambioMotivo:null};
const render=(element:React.ReactNode)=>renderToStaticMarkup(<MemoryRouter>{element}</MemoryRouter>);
describe('Recorrido visible del Autor',()=>{
 it('presenta puntos compactos y reserva las explicaciones para señalar o tocar',()=>{
  const html=render(<JourneyGraph journey={journey}/>);
  expect(html).toContain('aj-map-canvas');expect(html).toContain('Archivos');expect(html).toContain('aria-label="Archivos · En curso"');expect(html).not.toContain('Minuta operativa');expect(html).not.toContain('Preparando el siguiente archivo.');expect(html).not.toContain('role="tooltip"');expect(html).toContain('Señala o toca un punto');
 });
 it('ofrece Ampliar y el contacto con el Especialista junto al libro del inicio',()=>{
  const html=render(<AuthorHomeShowcase name="Jhosep" projects={[project]} meetings={[]} pendingApprovals={[]}/>);
  expect(html).toContain('Ampliar');expect(html).toContain('aria-haspopup="dialog"');expect(html).toContain('Comunicarme con el especialista');expect(html).toContain('ah-hero-book');expect(html).toContain('ah-book-pedestal');expect(html).toContain('Tu libro está tomando forma');
 });
 it('usa la portada registrada tanto en el libro principal como en su biblioteca',()=>{
  const html=render(<AuthorHomeShowcase name="Jhosep" projects={[{...project,coverUrl:'/api/autor/projects/book/cover?v=approved'}]} meetings={[]} pendingApprovals={[]}/>);
  expect(html.match(/src="\/api\/autor\/projects\/book\/cover\?v=approved"/g)).toHaveLength(2);expect(html).toContain('Tu portada aprobada');
 });
 it('muestra el trabajo concreto y el avance parcial de la preparación en Inicio',()=>{
  const html=render(<AuthorJourneySnapshot journey={journey} projectId="book"/>);
  expect(html).toContain(journey.headline);expect(html).toContain('3 de 10 pasos completados');expect(html).toContain('aria-valuenow="30"');expect(html).toContain('/autor/proyectos/book#recorrido');
 });
 it('el detalle del proyecto usa el mismo mapa sencillo, sin desplegar listas de tareas',()=>{
  const html=render(<AuthorJourneyTimeline journey={journey}/>);
  expect(html).toContain('aria-current="step"');expect(html).toContain('aj-timeline-map');expect(html).not.toContain('<details');expect(html).not.toContain('Minuta operativa');expect(html).toContain('confirmar el alcance');expect(html).not.toContain('100%');
 });
 it('el hero enlaza la entrevista vigente del 8 y no la futura del 10',()=>{
  const html=render(<AuthorHomeShowcase name="Jhosep" projects={[project]} meetings={[meeting,{...meeting,id:'ten',numero:2,isCurrent:false,canJoin:false,fechaHora:'2026-12-10T13:00:00Z',meetUrl:'https://meet.google.com/ddd-eeee-fff'}]} pendingApprovals={[]}/>);
  expect(html).toContain('href="'+meeting.meetUrl+'"');expect(html).not.toContain('href="https://meet.google.com/ddd-eeee-fff"');expect(html).toContain('La hora prevista ya pasó');expect(html).toContain('aria-valuenow="12"');
 });
 it('el hero no salta a la próxima cuando ya se completó la de hoy',()=>{
  const html=render(<AuthorHomeShowcase name="Jhosep" projects={[project]} meetings={[{...meeting,id:'ten',isCurrent:false,canJoin:false,waitingUntilTomorrow:true}]} pendingApprovals={[]}/>);
  expect(html).not.toContain('Unirse a la reunión');expect(html).toContain(journey.headline);
 });
});
