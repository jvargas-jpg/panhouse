import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {StaticRouter} from 'react-router-dom/server';
import {describe,it,expect,vi} from 'vitest';
import {RrppHomePage} from './RrppHomePage';
import {AppFrame} from '../layout/AppFrame';
import type {DashboardRrpp} from './rrppDashboardApi';
vi.stubGlobal('React',React);
const data:DashboardRrpp={kpis:{nuevos:0,enProceso:0,conceptos:1,lanzamientos:0},ingresos:[],conceptos:[{proyecto:{id:'project',codigo:'12E469',nombre:'Jhosep Vargas',titulo:'El amanecer',autores:[{nombre:'Jhosep Vargas'}],servicio:{codigo:'EF',nombre:'Escritura fantasma'},subtipoCrudo:null},direccionId:'creative',actualizadoAt:'2026-12-07T15:12:00Z',propuestas:[{id:'proposal',descripcion:'PORTADA.pdf',enlace:'/api/creative-workflow/creative/files/file'}]}],lanzamientos:[],actividad:[],periodoLanzamientos:{desde:'2026-12-07',hasta:'2027-01-06'}};
function render(location='/'){
 const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity,gcTime:Infinity}}});client.setQueryData(['auth','me'],{id:'rrpp',nombre:'RRPP',rol:'rrpp'});client.setQueryData(['rrpp','dashboard'],data);
 const html=renderToStaticMarkup(<QueryClientProvider client={client}><StaticRouter location={location}><AppFrame><RrppHomePage/></AppFrame></StaticRouter></QueryClientProvider>);client.clear();return html;
}
describe('RRPP · acceso a portadas pendientes',()=>{
 it('el Inicio incluye una portada pendiente aunque no haya nuevos ingresos y muestra título y autor',()=>{
  const html=render();expect(html).toContain('El amanecer');expect(html).toContain('Jhosep Vargas');expect(html).toContain('1 propuesta recibida');expect(html).toContain('Revisar conceptos');expect(html).not.toContain('No hay nuevos ingresos pendientes.');expect(html).toContain('/rrpp/proyectos?proyecto=project&amp;tab=conceptos');
 });
 it('ofrece acceso directo a las portadas y conserva el filtro de ingresos cuando se elige explícitamente',()=>{
  const html=render('/?tab=conceptos');expect(html).toMatch(/<a(?=[^>]*href="\/\?tab=conceptos")(?=[^>]*aria-current="page")[^>]*>/);expect(html).toContain('ESPACIO RRPP');expect(html).toContain('Portadas por aprobar');expect(html).toContain('El amanecer');
  const ingresos=render('/?tab=ingresos');expect(ingresos).toContain('No hay nuevos ingresos pendientes.');expect(ingresos).not.toContain('1 propuesta recibida');
 });
});
