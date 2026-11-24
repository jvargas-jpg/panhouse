import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OAuth2Client } from 'google-auth-library';
import { Readable } from 'node:stream';
const sdk=vi.hoisted(()=>({files:{export:vi.fn(),copy:vi.fn(),create:vi.fn(),list:vi.fn(),get:vi.fn(),delete:vi.fn(),generateIds:vi.fn()},about:{get:vi.fn()},permissions:{create:vi.fn(),list:vi.fn()}}));
vi.mock('@googleapis/drive',()=>({drive:vi.fn(()=>sdk)}));
import { GoogleDriveAdapter, FOLDER_MIME } from '../server/modules/integrations/google-drive/adapter.js';

describe('Google Drive · adapter oficial mockeado',()=>{
  const adapter=new GoogleDriveAdapter(new OAuth2Client());
  const file={id:'unit-file',name:'Prueba API',mimeType:FOLDER_MIME,parents:['unit-parent']};
  beforeEach(()=>vi.resetAllMocks());
  it('valida cuenta mediante llamada liviana a about.get sin ampliar scope',async()=>{
    sdk.about.get.mockResolvedValue({data:{user:{emailAddress:'unit@example.test',permissionId:'unit-account'}}});
    expect(await adapter.validateConnection()).toEqual({accountEmail:'unit@example.test',accountId:'unit-account'});
    expect(sdk.about.get).toHaveBeenCalledWith({fields:'user(emailAddress,permissionId)'});
  });
  it('crea carpeta con MIME, padre y metadata explícita',async()=>{
    sdk.files.create.mockResolvedValue({data:file});const result=await adapter.createFolder({name:'Prueba API',parentFolderId:'unit-parent'});
    expect(sdk.files.create).toHaveBeenCalledWith(expect.objectContaining({requestBody:{name:'Prueba API',mimeType:FOLDER_MIME,parents:['unit-parent']}}));
    expect(result).toMatchObject({providerFileId:'unit-file',parents:['unit-parent'],webViewLink:null});
  });
  it('lista todas las páginas y escapa padre en query',async()=>{
    sdk.files.list.mockResolvedValueOnce({data:{files:[file],nextPageToken:'page-2'}}).mockResolvedValueOnce({data:{files:[{...file,id:'unit-2'}]}});
    expect(await adapter.listFolders({parentFolderId:"parent'quoted"})).toHaveLength(2);
    expect(sdk.files.list.mock.calls[0]![0].q).toContain("'parent\\'quoted' in parents");
    expect(sdk.files.list.mock.calls[1]![0].pageToken).toBe('page-2');
  });
  it('selección contextual lista archivos de una sola carpeta, sin carpetas ni papelera y con paginación',async()=>{
    sdk.files.list.mockResolvedValue({data:{files:[{...file,mimeType:'application/pdf'}],nextPageToken:'next-file-page'}});
    const result=await adapter.listFiles({parentFolderId:"project'folder",pageToken:'first-page'});
    expect(result.items).toHaveLength(1);expect(result.nextPageToken).toBe('next-file-page');
    expect(sdk.files.list).toHaveBeenCalledWith(expect.objectContaining({q:"'project\\'folder' in parents and trashed=false and mimeType!='application/vnd.google-apps.folder'",pageSize:50,pageToken:'first-page',supportsAllDrives:true,includeItemsFromAllDrives:true}));
  });
  it('carga un documento como archivo de la app en la carpeta autorizada usando el adaptador existente',async()=>{
    sdk.files.create.mockResolvedValue({data:{...file,mimeType:'application/pdf'}});
    const result=await adapter.uploadFile({name:'Entrega.pdf',mimeType:'application/pdf',parentFolderId:'unit-parent',content:Buffer.from('contenido')});
    expect(result.providerFileId).toBe('unit-file');expect(sdk.files.create).toHaveBeenCalledWith(expect.objectContaining({requestBody:{name:'Entrega.pdf',mimeType:'application/pdf',parents:['unit-parent']},media:{mimeType:'application/pdf',body:expect.anything()}}),expect.objectContaining({timeout:1800000,retry:false}));
  });
  it('recupera únicamente carpetas de smoke etiquetadas por la app',async()=>{
    sdk.files.list.mockResolvedValue({data:{files:[]}});await adapter.listFolders({testRootsOnly:true});
    expect(sdk.files.list.mock.calls[0]![0].q).toContain("appProperties has { key='panhousePurpose'");
  });
  it('metadata y eliminación usan IDs propios; respuesta incompleta no se inventa',async()=>{
    sdk.files.get.mockResolvedValue({data:file});expect((await adapter.getMetadata('unit-file')).name).toBe('Prueba API');
    sdk.files.delete.mockResolvedValue({});await adapter.deleteFileOrFolder('unit-file');expect(sdk.files.delete).toHaveBeenCalledWith({fileId:'unit-file',supportsAllDrives:true});
    sdk.files.create.mockResolvedValue({data:{id:'incomplete'}});await expect(adapter.createFolder({name:'x'})).rejects.toMatchObject({code:'INVALID_RESPONSE'});
  });
  it('errores SDK no filtran credenciales',async()=>{
    sdk.files.get.mockRejectedValue({response:{status:401},config:{headers:{authorization:'DO_NOT_LEAK'}}});
    await expect(adapter.getMetadata('unit-file')).rejects.toMatchObject({code:'REAUTH_REQUIRED'});
  });
  it('reserva IDs oficiales y los usa al crear carpetas idempotentes',async()=>{
    sdk.files.generateIds.mockResolvedValue({data:{ids:['reserved-id']}});expect(await adapter.allocateFolderIds(1)).toEqual(['reserved-id']);
    expect(sdk.files.generateIds).toHaveBeenCalledWith({count:1,space:'drive',type:'files'});
    sdk.files.create.mockResolvedValue({data:{...file,id:'reserved-id'}});await adapter.createFolder({name:'Prueba API',providerFileId:'reserved-id',parentFolderId:'unit-parent'});
    expect(sdk.files.create).toHaveBeenCalledWith(expect.objectContaining({requestBody:expect.objectContaining({id:'reserved-id',parents:['unit-parent']}),supportsAllDrives:true}));
  });
  it('rechaza reservas vacías, duplicadas e inválidas',async()=>{
    await expect(adapter.allocateFolderIds(0)).rejects.toBeDefined();sdk.files.generateIds.mockResolvedValue({data:{ids:['one','one']}});
    await expect(adapter.allocateFolderIds(2)).rejects.toMatchObject({code:'INVALID_RESPONSE'});
  });
  it('sharing preparado concede writer sobre un solo ID sin enviar notificación',async()=>{
    sdk.permissions.create.mockResolvedValue({data:{id:'unit-permission',emailAddress:'fixture@example.test',role:'writer'}});
    expect(await adapter.shareFolder('unit-root','fixture@example.test')).toEqual({permissionId:'unit-permission',email:'fixture@example.test',role:'writer'});
    expect(sdk.permissions.create).toHaveBeenCalledWith(expect.objectContaining({fileId:'unit-root',sendNotificationEmail:false,requestBody:{type:'user',role:'writer',emailAddress:'fixture@example.test'}}));
  });
  it('consulta permisos mínimos para una validación posterior de sharing',async()=>{
    sdk.permissions.list.mockResolvedValue({data:{permissions:[{id:'unit-permission',emailAddress:'fixture@example.test',role:'writer'}]}});
    expect(await adapter.listFolderPermissions('unit-root')).toEqual([{permissionId:'unit-permission',email:'fixture@example.test',role:'writer'}]);
  });
  it('copia dentro de Drive conservando la clave de recurso del enlace',async()=>{
    sdk.files.copy.mockResolvedValue({data:{...file,mimeType:'video/mp4'}});
    await adapter.copyFile({fileId:'unit-file',name:'Grabación',parentFolderId:'unit-parent',resourceKey:'key'});
    expect(sdk.files.copy).toHaveBeenCalledWith(expect.objectContaining({fileId:'unit-file',requestBody:{name:'Grabación',parents:['unit-parent']}}),{headers:{'X-Goog-Drive-Resource-Keys':'unit-file/key'}});
  });
  it('descarga un archivo binario por streaming con permisos y clave de recurso',async()=>{
    const content=Readable.from(Buffer.from('%PDF-1.7\nsource'));
    sdk.files.get.mockResolvedValueOnce({data:{id:'source-id',name:'Diagnóstico.pdf',mimeType:'application/pdf',size:'15',capabilities:{canDownload:true}}}).mockResolvedValueOnce({data:content});
    const result=await adapter.downloadFile({fileId:'source-id',resourceKey:'resource-key'});
    expect(result).toMatchObject({name:'Diagnóstico.pdf',mimeType:'application/pdf',size:15,content});
    expect(sdk.files.get).toHaveBeenLastCalledWith({fileId:'source-id',alt:'media',supportsAllDrives:true},expect.objectContaining({responseType:'stream',headers:{'X-Goog-Drive-Resource-Keys':'source-id/resource-key'}}));
  });
  it.each([
    ['application/vnd.google-apps.document','application/vnd.openxmlformats-officedocument.wordprocessingml.document','.docx'],
    ['application/vnd.google-apps.spreadsheet','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','.xlsx'],
  ])('exporta %s antes de subirlo como archivo al proyecto',async(original,mimeType,extension)=>{
    sdk.files.get.mockResolvedValue({data:{id:'source-id',name:'Gemini',mimeType:original,capabilities:{canDownload:true}}});
    const content=Readable.from(Buffer.from('PK-export'));sdk.files.export.mockResolvedValue({data:content});
    const result=await adapter.downloadFile({fileId:'source-id'});
    expect(result).toMatchObject({name:'Gemini'+extension,mimeType,content});
    expect(sdk.files.export).toHaveBeenCalledWith({fileId:'source-id',mimeType},expect.objectContaining({responseType:'stream'}));
  });
  it.each([{mimeType:FOLDER_MIME},{mimeType:'application/vnd.google-apps.shortcut'},{mimeType:'application/pdf',trashed:true},{mimeType:'application/pdf',capabilities:{canDownload:false}}])('no descarga carpetas, accesos directos, papelera ni archivos con descarga deshabilitada (%j)',async invalid=>{
    sdk.files.get.mockResolvedValue({data:{id:'source-id',name:'Archivo',...invalid}});
    await expect(adapter.downloadFile({fileId:'source-id'})).rejects.toMatchObject({code:'INVALID_RESPONSE',statusCode:400});
    expect(sdk.files.get).toHaveBeenCalledTimes(1);expect(sdk.files.export).not.toHaveBeenCalled();
  });
  it('importa video público por streaming y conserva el destino, MIME y extensión',async()=>{
    const fetchMock=vi.fn().mockResolvedValue(new Response('video-bytes',{headers:{'content-type':'video/mp4'}}));
    vi.stubGlobal('fetch',fetchMock);
    try {
      let received='';
      sdk.files.create.mockImplementation(async(input)=>{
        for await(const chunk of input.media.body)received+=chunk.toString();
        return {data:{...file,mimeType:'video/mp4'}};
      });
      await adapter.importPublicVideo({fileId:'public-video-id',name:'Grabación',parentFolderId:'chapter-folder',resourceKey:'resource-key'});
      expect(received).toBe('video-bytes');
      const url=new URL(fetchMock.mock.calls[0]![0]);
      expect(url.hostname).toBe('drive.usercontent.google.com');expect(url.searchParams.get('resourcekey')).toBe('resource-key');
      expect(sdk.files.create).toHaveBeenCalledWith(expect.objectContaining({requestBody:{name:'Grabación.mp4',mimeType:'video/mp4',parents:['chapter-folder']}}),expect.objectContaining({timeout:1800000,retry:false}));
    }finally{vi.unstubAllGlobals();}
  });
  it.each([200,403,404])('no guarda una página HTML ni un error HTTP %s como video',async(status)=>{
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response('<html>Sign in</html>',{status,headers:{'content-type':'text/html'}})));
    try {
      await expect(adapter.importPublicVideo({fileId:'public-video-id',name:'Grabación',parentFolderId:'chapter-folder'})).rejects.toMatchObject({code:'PUBLIC_VIDEO_UNAVAILABLE'});
      expect(sdk.files.create).not.toHaveBeenCalled();
    }finally{vi.unstubAllGlobals();}
  });
  it('no sigue redirecciones de descarga a destinos ajenos a Google',async()=>{
    const fetchMock=vi.fn().mockResolvedValue(new Response(null,{status:302,headers:{location:'http://127.0.0.1/private'}}));
    vi.stubGlobal('fetch',fetchMock);
    try {
      await expect(adapter.importPublicVideo({fileId:'public-video-id',name:'Grabación',parentFolderId:'chapter-folder'})).rejects.toMatchObject({code:'PUBLIC_VIDEO_UNAVAILABLE'});
      expect(fetchMock).toHaveBeenCalledTimes(1);expect(sdk.files.create).not.toHaveBeenCalled();
    }finally{vi.unstubAllGlobals();}
  });
});
