import {ensure} from './authorPortal.js';
import type {ProjectDriveStorageProvider} from '../modules/integrations/google-drive/provider.js';

/** PDF e imagen de la portada comparten la misma carpeta dentro de Diseño. */
export async function approvedCoverFolder(storage:ProjectDriveStorageProvider,projectId:string,designFolderId:string){
 const existing=(await storage.listFolders({parentFolderId:designFolderId})).find(f=>f.name==='Portada aprobada'&&!f.trashed&&f.parents.includes(designFolderId));
 if(existing)return existing.providerFileId;
 const created=await storage.createFolder({name:'Portada aprobada',parentFolderId:designFolderId,appProperties:{panhouseProjectId:projectId,panhouseFolderKey:'DESIGN_APPROVED_COVER'}});
 ensure(created.providerFileId,'No se pudo crear la carpeta Portada aprobada.');
 return created.providerFileId;
}
