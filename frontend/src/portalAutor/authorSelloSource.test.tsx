import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,it,expect,vi} from 'vitest';
import {AuthorSelloSourceContent} from './AuthorSelloSource';
vi.stubGlobal('React',React);
describe('Entrega del Autor para Sello Editorial',()=>{
 it('pide título y tripa y muestra la recepción sin propuestas de edición',()=>{
  const render=(source:any=null)=>renderToStaticMarkup(<AuthorSelloSourceContent projectId="project" data={{source,canSubmit:!source,blockedReason:null}} onSaved={async()=>{}}/>);
  let html=render();expect(html).toContain('Título definitivo del libro');expect(html).toContain('Tu tripa completa para Corrección');expect(html).toContain('Entregar tripa y título');expect(html).toMatch(/disabled=""[^>]*>Entregar tripa/);
  html=render({title:'Mi título',subtitle:'',name:'Tripa.pdf',fileId:'source'});expect(html).toContain('Mi título');expect(html).toContain('/sello-source/content');expect(html).not.toContain('Entregar tripa y título</button>');expect(html).not.toContain('propuestas de título');
 });
});
