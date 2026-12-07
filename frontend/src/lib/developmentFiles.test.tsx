import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {EditorialFileSourceField,editorialSourcePayload,emptyFileSource} from './EditorialFileSourceField';

vi.stubGlobal('React',React);
afterEach(()=>vi.unstubAllEnvs());
describe('Omisión de archivos de desarrollo',()=>{
 it('ofrece el atajo solo en desarrollo y conserva las dos formas de carga',()=>{
  const render=()=>renderToStaticMarkup(<EditorialFileSourceField value={emptyFileSource()} onChange={()=>{}} label="Documento"/>);
  vi.stubEnv('DEV',true);
  const html=render();expect(html).toContain('Archivo ya enviado · desarrollo');expect(html).toContain('Subir archivo');expect(html).toContain('Enlace de Drive');
  vi.stubEnv('DEV',false);expect(render()).not.toContain('Archivo ya enviado');
 });
 it('envía una omisión explícita sin leer archivos ni adjuntar un enlace',async()=>{
  const reader=vi.fn();
  expect(await editorialSourcePayload({...emptyFileSource(),omitUpload:true},reader)).toEqual({omitUpload:true});
  expect(reader).not.toHaveBeenCalled();
  await expect(editorialSourcePayload(emptyFileSource(),reader)).rejects.toThrow('Selecciona un archivo');
 });
});
