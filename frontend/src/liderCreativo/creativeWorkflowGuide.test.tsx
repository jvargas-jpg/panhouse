import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {describe,it,expect,vi} from 'vitest';
import {CreativeWorkflowGuide,creativeWorkflowStep} from '../proyectos/CreativeWorkflowPanel';
import type {CreativeWorkflowView} from '../../../shared/creativeWorkflow';
vi.stubGlobal('React',React);
const view:CreativeWorkflowView={id:'request',projectId:'project',title:'El amanecer',accepted:true,closed:false,role:'lider_creativo',data:{meetingAt:'2026-12-08T13:16:00Z',meetUrl:'https://meet.google.com/abc-defg-hij',changes:[],briefs:[]},files:[],proposals:[]};
const signed={id:'brief',number:1,fileId:'file',sentAt:'2026-12-07T13:00:00Z',status:'approved' as const};
function render(data=view){const cache=new QueryClient();const html=renderToStaticMarkup(<QueryClientProvider client={cache}><CreativeWorkflowGuide view={data} onBack={()=>{}} backLabel="Volver a Proyectos creativos"/></QueryClientProvider>);cache.clear();return html;}
describe('Guía creativa · bienvenida y pasos',()=>{
 it('abre la bienvenida con el formato compartido, el proyecto y un comienzo explícito',()=>{
  const html=render();expect(html).toContain('guide-step-layout');expect(html).toContain('BIENVENIDA');expect(html).toContain('El amanecer');expect(html).toContain('Comenzar guía creativa');expect(html).toContain('Volver a Proyectos creativos');expect(html).toContain('Pasos de Dirección Creativa');expect(html).not.toContain('cwg-steps');expect(html).not.toContain('Entrar a la reunión en Meet');expect(html).not.toContain('<input');
 });
 it('aunque el proceso esté avanzado vuelve a dar la bienvenida y resume su siguiente paso sin exponer todos los formularios',()=>{
  const html=render({...view,data:{...view.data,completedAt:'2026-12-07T14:00:00Z',recordingUrl:'https://example.test/video',briefs:[signed]}});expect(html).toContain('Acompaña las propuestas y sus revisiones con RRPP y el Autor.');expect(html).toContain('Comenzar guía creativa');expect(html).not.toContain('Enviar propuestas a RRPP');expect(html).not.toContain('type="file"');
 });
 it('el Líder y el Autor avanzan al brief mientras el Especialista conserva su grabación pendiente',()=>{
  expect(creativeWorkflowStep(view)).toBe(1);const completed={...view,data:{...view.data,completedAt:'2026-12-07T14:00:00Z'}};expect(creativeWorkflowStep(completed)).toBe(3);
  expect(creativeWorkflowStep({...completed,role:'autor'})).toBe(3);expect(creativeWorkflowStep({...completed,role:'especialista'})).toBe(2);
  const html=render(completed);expect(html).toContain('Prepara el brief creativo para que el Autor lo revise y firme.');expect(html).toMatch(/<li class=""[^>]*><button[^>]*><span>03<\/span>Grabación<\/button>/);
  const recorded={...completed,data:{...completed.data,recordingUrl:'https://example.test/video'}};expect(creativeWorkflowStep(recorded)).toBe(3);expect(creativeWorkflowStep({...recorded,data:{...recorded.data,briefs:[{...signed,status:'changes_requested'}]}})).toBe(3);
  expect(creativeWorkflowStep({...completed,data:{...completed.data,recordingOmitted:true}})).toBe(3);
  const brief={...completed,data:{...completed.data,briefs:[signed]}};expect(creativeWorkflowStep(brief)).toBe(4);expect(creativeWorkflowStep({...brief,role:'autor'})).toBe(4);expect(creativeWorkflowStep({...brief,role:'especialista'})).toBe(2);expect(creativeWorkflowStep({...brief,proposals:[{id:'cover',fileId:'cover-file',description:'Portada',status:'Aprobada por autor',rrppApproved:true,authorApproved:true,feedback:null}]})).toBe(5);
 });
 it('RRPP puede entrar a su revisión de propuestas sin acceder a un brief que no le corresponde',()=>{
  expect(creativeWorkflowStep({...view,role:'rrpp'})).toBe(4);const html=render({...view,role:'rrpp'});expect(html).toContain('BIENVENIDA');expect(html).not.toContain('Brief creativo en PDF');
 });
});
