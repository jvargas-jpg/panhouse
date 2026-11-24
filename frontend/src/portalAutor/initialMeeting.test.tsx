import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { MeetingCard } from './AuthorPortalViews';
import type { AuthorMeeting } from './authorPortalApi';
vi.stubGlobal('React',React);
function render(meeting:AuthorMeeting){const client=new QueryClient();try{return renderToStaticMarkup(<QueryClientProvider client={client}><MeetingCard meeting={meeting}/></QueryClientProvider>);}finally{client.clear();}}
const base:AuthorMeeting={id:'meeting',projectId:'project',projectTitle:'Mi libro',fechaHora:null,duracionMinutos:null,meetUrl:'https://meet.google.com/abc-defg-hij',solicitudCambioId:null,solicitudCambioFechaHora:null,solicitudCambioMotivo:null};
describe('Invitación inicial del autor',()=>{
 it('ofrece entrar al Meet del Especialista sin controles de extracción',()=>{const html=render({...base,kind:'operativa_inicial'});expect(html).toContain('Tienes una reunión operativa inicial');expect(html).toContain('href="'+base.meetUrl+'"');expect(html).toContain('Unirse a la reunión');expect(html).not.toContain('Solicitar cambio');expect(html).not.toContain('Tu Editor');expect(html).not.toContain('Por confirmar');});
 it('conserva la solicitud de cambio para las sesiones de extracción',()=>{expect(render({...base,kind:'extraccion',fechaHora:'2026-12-01T12:00:00Z'})).toContain('Solicitar cambio de fecha y hora');});
});
