import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router-dom';
import {describe,it,expect,vi} from 'vitest';
import {AuthorCrudoChapterContent} from './AuthorCrudoChapters';
import type {CrudoAuthorProgress} from '../../../shared/crudoChapter';
vi.stubGlobal('React',React);
const initial:CrudoAuthorProgress={scopeConfirmed:false,chapters:[],nextNumber:1,canSubmit:true,rawChaptersComplete:false,canSubmitPreliminaries:false,blockedReason:null,preliminaries:[]};
const render=(data:CrudoAuthorProgress)=>renderToStaticMarkup(<MemoryRouter><AuthorCrudoChapterContent projectId="project" data={data} onSaved={async()=>{}}/></MemoryRouter>);
describe('Crudo Capítulo en el portal del Autor',()=>{
 it('el Autor entrega el original y los preliminares se habilitan al final',()=>{
  const html=render(initial);expect(html).toContain('Entregar capítulo 1');expect(html).toContain('Este es el último capítulo de mi libro');expect(html).not.toContain('Entregar Prólogo</button>');
  const complete=render({...initial,nextNumber:null,canSubmit:false,scopeConfirmed:true,rawChaptersComplete:true,canSubmitPreliminaries:true});
  expect(complete).toContain('Entregar Prólogo</button>');expect(complete).toContain('Entregar Sobre el autor</button>');expect(complete).not.toContain('Entregar capítulo');
 });
 it('ofrece revisar la edición pendiente y bloquea el siguiente capítulo hasta aprobarla',()=>{
  const html=render({...initial,nextNumber:2,canSubmit:false,chapters:[{number:1,source:null,state:'pending',approvalId:'review-one'}]});
  expect(html).toContain('/autor/aprobaciones/review-one');expect(html).toContain('Revisar versión editada');expect(html).toContain('disabled="">Entregar capítulo 2</button>');
 });
});
