import {afterEach,describe,expect,it,vi} from 'vitest';
import {Readable} from 'node:stream';
import {editorialDriveUrl,readEditorialDriveSource} from '../server/helpers/editorialFileSource.js';
import {downloadPublicDriveFile} from '../server/modules/integrations/google-drive/publicFile.js';
import {DriveIntegrationError} from '../server/modules/integrations/google-drive/errors.js';
import type {ProjectDriveStorageProvider} from '../server/modules/integrations/google-drive/provider.js';
afterEach(()=>vi.unstubAllGlobals());
const url='https://drive.google.com/file/d/source-document-id/view?resourcekey=key';
describe('Archivos editoriales desde Drive',()=>{
 it('admite enlaces de archivos y documentos nativos; rechaza otros destinos y carpetas',()=>{
  for(const value of [url,'https://docs.google.com/document/d/source-document-id/edit','https://drive.google.com/open?id=source-document-id'])expect(editorialDriveUrl.safeParse(value).success).toBe(true);
  for(const value of ['https://example.com/file/d/source-document-id','https://drive.google.com/drive/folders/source-document-id','http://drive.google.com/file/d/source-document-id/view','https://drive.google.com@localhost/file/d/source-document-id'])expect(editorialDriveUrl.safeParse(value).success).toBe(false);
 });
 it('descarga una copia acotada y recurre al enlace público solo ante falta de acceso',async()=>{
  const downloadFile=vi.fn().mockRejectedValue(new DriveIntegrationError('NOT_FOUND',404)),downloadPublicFile=vi.fn(async()=>({name:'Resumen.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',content:Readable.from(Buffer.from('PK-documento'))}));
  const storage={downloadFile,downloadPublicFile} as unknown as ProjectDriveStorageProvider;
  expect((await readEditorialDriveSource(url,storage)).name).toBe('Resumen.docx');expect(downloadPublicFile).toHaveBeenCalledWith({fileId:'source-document-id',resourceKey:'key'});
  downloadFile.mockRejectedValue(new DriveIntegrationError('GOOGLE_UNAVAILABLE',503));downloadPublicFile.mockClear();await expect(readEditorialDriveSource(url,storage)).rejects.toMatchObject({code:'GOOGLE_UNAVAILABLE'});expect(downloadPublicFile).not.toHaveBeenCalled();
 });
 it('aplica el límite aunque el origen no declare su tamaño',async()=>{
  const content=Readable.from([Buffer.alloc(3),Buffer.alloc(3)]),storage={downloadFile:async()=>({name:'x.pdf',mimeType:'application/pdf',content})} as unknown as ProjectDriveStorageProvider;
  await expect(readEditorialDriveSource(url,storage,5)).rejects.toMatchObject({status:413});expect(content.destroyed).toBe(true);
 });
 it('exporta un documento nativo público a Word sin subir la página de acceso',async()=>{
  const fetcher=vi.fn().mockResolvedValueOnce(new Response('<html>Google Docs</html>',{headers:{'content-type':'text/html'}})).mockResolvedValueOnce(new Response('PK-docx',{headers:{'content-type':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','content-disposition':'attachment; filename="Resumen.docx"'}}));
  vi.stubGlobal('fetch',fetcher);const result=await downloadPublicDriveFile('source-document-id');expect(result.name).toBe('Resumen.docx');expect(String(fetcher.mock.calls[1]![0])).toContain('docs.google.com/document/d/source-document-id/export?format=docx');result.content.destroy();
 });
 it('no sigue redirecciones externas ni entrega páginas HTML como archivos',async()=>{
  const fetcher=vi.fn().mockResolvedValue(new Response(null,{status:302,headers:{location:'https://example.com/private'}}));vi.stubGlobal('fetch',fetcher);
  await expect(downloadPublicDriveFile('source-document-id')).rejects.toMatchObject({code:'PUBLIC_FILE_UNAVAILABLE'});expect(fetcher.mock.calls.every(c=>!String(c[0]).includes('example.com'))).toBe(true);
 });
});
