import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {CorrectionContractForm} from './CorrectionContractPanel';
import {ExternalCorrectionPage} from '../externo/ExternalCorrectionPage';
import {CONTRACT_TYPES,EXTERNAL_CONTRACTORS,type CorrectionContractSnapshot} from '../../../shared/correctionContract';
vi.stubGlobal('React',React);
afterEach(()=>{vi.unstubAllGlobals();vi.stubGlobal('React',React);});
const snapshot:CorrectionContractSnapshot={specialistId:'specialist',specialistName:'Alicia',contractTypes:[CONTRACT_TYPES[0]],contractor:EXTERNAL_CONTRACTORS[0],designService:null,title:'Una historia por contar',subtitle:'Memorias del camino',author:'Ana Rivas',days:3,startDate:'2026-12-07',endDate:'2026-12-09',pages:132,observations:'Conservar la voz narrativa.',approvalId:'approval',documentId:'document',approvedVersion:3,developmentOmitted:false};
function preview(name:string,html:string){
 if(process.env.PANHOUSE_RENDER_CORRECTION_PREVIEWS!=='true')return;
 const folder=resolve('.data/correction-qa/previews');mkdirSync(folder,{recursive:true});
 const css=readFileSync('frontend/src/index.css','utf8').replace(/^\s*@(?:import|tailwind)[^;]+;/gm,'')+readFileSync('frontend/src/proyectos/correctionContract.css','utf8')+readFileSync('frontend/src/lib/editorialFileSource.css','utf8');
 writeFileSync(resolve(folder,name+'.html'),'<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PanHouse · Corrección · QA</title><style>body{margin:0}*{box-sizing:border-box}button,input,select,textarea{font-family:inherit}'+css+'</style><body><div id="root">'+html+'</div></body></html>');
}
describe('Formulario y páginas externas de Corrección',()=>{
 it('ofrece ocho tipos de contrato, lista provisional y autocompletados de solo lectura',()=>{
  const html=renderToStaticMarkup(<CorrectionContractForm context={{specialist:'Alicia',title:snapshot.title,subtitle:snapshot.subtitle,author:snapshot.author,pages:132,approvedVersion:3,approvalId:'approval',developmentOmitted:false}} busy={false} onSubmit={()=>{}}/>);
  preview('form','<main style="font-family:Arial;background:#f1f5f3;padding:35px"><section style="max-width:850px;margin:auto;background:white;border:1px solid #dce6e3;border-radius:16px;padding:38px">'+html+'</section></main>');
  for(const type of CONTRACT_TYPES)expect(html).toContain(type);for(const name of EXTERNAL_CONTRACTORS)expect(html).toContain(name);
  expect(html.match(/type="checkbox"/g)).toHaveLength(8);expect(html).toContain('min="1" max="5"');expect(html).toContain('jvargas@editorialpanhouse.com');expect(html).toContain('como primer día');
  expect(html).toMatch(/readonly=""[^>]*value="Una historia por contar"/);expect(html).toMatch(/readonly=""[^>]*value="Ana Rivas"/);expect(html).not.toContain('Seleccione Especialista');
 });
 function page(talent:boolean){
  const id='00000000-0000-4000-8000-000000000001',token='a'.repeat(64);vi.stubGlobal('window',{location:{hash:'#'+id+'.'+token},history:{replaceState:()=>{}}});
  const client=new QueryClient();client.setQueryData(['external-correction',talent,id],{snapshot,sourceAvailable:true,files:{}});
  const html=renderToStaticMarkup(<QueryClientProvider client={client}><ExternalCorrectionPage talent={talent}/></QueryClientProvider>);client.clear();return html;
 }
 it('Talento consulta los datos y primero debe pulsar Contrato enviado',()=>{
  const html=page(true);preview('talento',html);expect(html).toContain('Contrato enviado');expect(html).toContain('Conservar la voz narrativa.');expect(html).not.toContain('>Confirmar envío<');expect(html).not.toContain('Iniciar sesión');
 });
 it('el corrector descarga la tripa y ve dos archivos obligatorios, BPG opcional y el envío explícito',()=>{
  const html=page(false);preview('corrector',html);expect(html).toContain('Descargar tripa completa');expect(html).toContain('Tripa completa para corregir - revisado');expect(html).toContain('Tripa completa para corregir - corregido');expect(html).toContain('Informe técnico BPG');expect(html).toContain('Opcional');expect(html).toContain('Completar y enviar');
 });
});
