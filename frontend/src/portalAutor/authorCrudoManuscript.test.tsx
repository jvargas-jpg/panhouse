import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router-dom';
import {describe,it,expect,vi} from 'vitest';
import {AuthorCrudoManuscriptContent} from './AuthorCrudoManuscript';
import type {CrudoManuscriptProgress} from '../../../shared/crudoManuscript';
vi.stubGlobal('React',React);
const initial:CrudoManuscriptProgress={source:null,preliminariesComplete:false,canSubmit:true,canSubmitPreliminaries:true,blockedReason:null,preliminaries:[],review:null,selectedTitle:null};
const source={requestKey:'raw',fileId:'original',name:'Tripa.pdf',mimeType:'application/pdf',revisionId:'fixed',submittedAt:'2026-12-15T12:00:00Z',submittedBy:'author',preliminariesIncluded:true};
const render=(data:CrudoManuscriptProgress)=>renderToStaticMarkup(<MemoryRouter><AuthorCrudoManuscriptContent projectId="project" data={data} onSaved={async()=>{}}/></MemoryRouter>);
describe('Entrega de Crudo Tripa desde el Autor',()=>{
 it('pide la tripa e indica si ya incluye los preliminares',()=>{
  const html=render(initial);expect(html).toContain('Tu tripa completa sin editar');expect(html).toContain('Sí, ya incluye todos mis preliminares');expect(html).toContain('No, entregaré los preliminares por separado');expect(html).not.toContain('Entregar Prólogo</button>');
  const included=render({...initial,source,canSubmit:false,preliminariesComplete:true,canSubmitPreliminaries:false});
  expect(included).toContain('No necesitas entregarlos de nuevo');expect(included).not.toContain('Entregar Prólogo</button>');expect(included).not.toContain('Entregar mi tripa completa</button>');
 });
 it('permite los preliminares separados y lleva a la aprobación de la versión editada',()=>{
  let html=render({...initial,source:{...source,preliminariesIncluded:false},canSubmit:false});expect(html).toContain('Entregar Prólogo</button>');expect(html).toContain('Entregar Sobre el autor</button>');
  html=render({...initial,source,canSubmit:false,canSubmitPreliminaries:false,preliminariesComplete:true,review:{id:'review',status:'pending',version:2}});expect(html).toContain('/autor/aprobaciones/review');expect(html).toContain('Revisar la tripa editada');
 });
});
