import { drive, type drive_v3 } from '@googleapis/drive';
import { Readable } from 'node:stream';
import type { OAuth2Client } from 'google-auth-library';
import { DriveIntegrationError, safeDriveError } from './errors.js';
import type { ProjectDriveStorageProvider, StorageItem } from './provider.js';
import { downloadPublicVideo, VIDEO_TRANSFER_TIMEOUT } from './publicVideo.js';
import {downloadPublicDriveFile} from './publicFile.js';

export const FOLDER_MIME='application/vnd.google-apps.folder';
export const SMOKE_PURPOSE='panhouse_connection_smoke_v1';
const fields='id,name,mimeType,webViewLink,parents,appProperties,trashed,size,modifiedTime,owners(emailAddress),lastModifyingUser(emailAddress)';
const escapeQuery=(s:string)=>s.replace(/\\/g,'\\\\').replace(/'/g,"\\'");
function item(f:drive_v3.Schema$File):StorageItem {
  if(!f.id||!f.name||!f.mimeType)throw new DriveIntegrationError('INVALID_RESPONSE',502);
  return {modifiedAt:f.modifiedTime??undefined,contributorEmails:[...(f.owners??[]).map(u=>u.emailAddress),f.lastModifyingUser?.emailAddress].filter((s):s is string=>!!s),size:f.size ? Number(f.size) : undefined,trashed:f.trashed??false,providerFileId:f.id,name:f.name,mimeType:f.mimeType,webViewLink:f.webViewLink ?? null,parents:f.parents ?? [],appProperties:f.appProperties ?? {}};
}
export class GoogleDriveAdapter implements ProjectDriveStorageProvider {
  private client:drive_v3.Drive;
  constructor(auth:OAuth2Client) { this.client=drive({version:'v3',auth,timeout:15000,retry:false}); }
  async pinAuthorRevision(fileId:string){
    const file=(await this.client.files.get({fileId,supportsAllDrives:true,fields:'headRevisionId,mimeType,trashed,size'})).data;
    if(file.trashed||!file.headRevisionId||!['application/pdf','image/png','image/jpeg','image/webp','image/gif','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document'].includes(file.mimeType??'')||Number(file.size??0)>50*1024*1024)throw new Error('Comparte un PDF, Word o imagen de hasta 50 MB para conservar una revisión exacta.');
    await this.client.revisions.update({fileId,revisionId:file.headRevisionId,requestBody:{keepForever:true}});
    return {revisionId:file.headRevisionId,mimeType:file.mimeType!};
  }
  async readAuthorRevision(fileId:string,revisionId:string){
    const response=await this.client.revisions.get({fileId,revisionId,alt:'media'},{responseType:'arraybuffer'});
    return Buffer.from(response.data as unknown as ArrayBuffer);
  }
  async validateConnection() {
    try {const r=await this.client.about.get({fields:'user(emailAddress,permissionId)'});return {accountEmail:r.data.user?.emailAddress ?? null,accountId:r.data.user?.permissionId ?? null};}
    catch(e){throw safeDriveError(e);}
  }
  async allocateFolderIds(count:number) {
    if(!Number.isInteger(count)||count<1||count>1000)throw new DriveIntegrationError('INVALID_RESPONSE',400);
    try{const ids=(await this.client.files.generateIds({count,space:'drive',type:'files'})).data.ids;
      if(!ids||ids.length!==count||new Set(ids).size!==count)throw new DriveIntegrationError('INVALID_RESPONSE',502);
      return ids;
    }catch(e){throw safeDriveError(e);}
  }
  async createFolder(input:{name:string;parentFolderId?:string;appProperties?:Record<string,string>;providerFileId?:string}) {
    try {
      const r=await this.client.files.create({supportsAllDrives:true,requestBody:{name:input.name,mimeType:FOLDER_MIME,...(input.providerFileId?{id:input.providerFileId}:{}),...(input.parentFolderId?{parents:[input.parentFolderId]}:{}),...(input.appProperties?{appProperties:input.appProperties}:{})},fields});
      return item(r.data);
    }catch(e){throw safeDriveError(e);}
  }
  async listFolders(input:{parentFolderId?:string;testRootsOnly?:boolean}) {
    const q=[`mimeType='${FOLDER_MIME}'`,'trashed=false'];
    if(input.parentFolderId)q.push(`'${escapeQuery(input.parentFolderId)}' in parents`);
    if(input.testRootsOnly)q.push(`appProperties has { key='panhousePurpose' and value='${SMOKE_PURPOSE}' }`);
    const results:StorageItem[]=[];let pageToken:string|undefined;
    try {
      do {const r=await this.client.files.list({q:q.join(' and '),fields:'nextPageToken,files('+fields+')',pageSize:100,...(pageToken?{pageToken}:{})});results.push(...(r.data.files ?? []).map(item));pageToken=r.data.nextPageToken ?? undefined;
        if(results.length>1000)throw new DriveIntegrationError('INVALID_RESPONSE',502);
      }while(pageToken);
      return results;
    }catch(e){throw safeDriveError(e);}
  }
  async getMetadata(id:string) {try{return item((await this.client.files.get({fileId:id,fields,supportsAllDrives:true})).data);}catch(e){throw safeDriveError(e);}}
  async listFiles(input:{parentFolderId:string;pageToken?:string}) {
    try {
      const r=await this.client.files.list({q:`'${escapeQuery(input.parentFolderId)}' in parents and trashed=false and mimeType!='${FOLDER_MIME}'`,
        fields:'nextPageToken,files('+fields+')',pageSize:50,supportsAllDrives:true,includeItemsFromAllDrives:true,
        ...(input.pageToken?{pageToken:input.pageToken}:{})});
      return {items:(r.data.files??[]).map(item),nextPageToken:r.data.nextPageToken??null};
    } catch(e) {throw safeDriveError(e);}
  }
  async uploadFile(input:{name:string;mimeType:string;parentFolderId:string;content:Buffer|Readable;appProperties?:Record<string,string>}) {
    try {
      const response=await this.client.files.create({supportsAllDrives:true,fields,
        requestBody:{name:input.name,mimeType:input.mimeType,parents:[input.parentFolderId],appProperties:input.appProperties},
        media:{mimeType:input.mimeType,body:Buffer.isBuffer(input.content)?Readable.from(input.content):input.content}}, {timeout:VIDEO_TRANSFER_TIMEOUT,retry:false});
      return item(response.data);
    }catch(e){throw safeDriveError(e);}
  }
  async downloadFile(input:{fileId:string;resourceKey?:string}) {
    const headers=input.resourceKey?{'X-Goog-Drive-Resource-Keys':`${input.fileId}/${input.resourceKey}`} : undefined;
    try {
      const metadata=(await this.client.files.get({fileId:input.fileId,supportsAllDrives:true,fields:'id,name,mimeType,size,trashed,capabilities(canDownload)'},{headers})).data;
      if(metadata.trashed||metadata.capabilities?.canDownload===false||!metadata.name||!metadata.mimeType||[FOLDER_MIME,'application/vnd.google-apps.shortcut'].includes(metadata.mimeType)) throw new DriveIntegrationError('INVALID_RESPONSE',400);
      const exports:Record<string,{mimeType:string;extension:string}>={
        'application/vnd.google-apps.document':{mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',extension:'.docx'},
        'application/vnd.google-apps.spreadsheet':{mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',extension:'.xlsx'},
      };
      const format=exports[metadata.mimeType];
      if(metadata.mimeType.startsWith('application/vnd.google-apps.')&&!format)throw new DriveIntegrationError('INVALID_RESPONSE',400);
      const options={responseType:'stream' as const,timeout:VIDEO_TRANSFER_TIMEOUT,retry:false,headers};
      const response=format
        ?await this.client.files.export({fileId:input.fileId,mimeType:format.mimeType},options)
        :await this.client.files.get({fileId:input.fileId,alt:'media',supportsAllDrives:true},options);
      const binaryExtensions:Record<string,string>={'application/pdf':'.pdf','application/msword':'.doc','application/vnd.openxmlformats-officedocument.wordprocessingml.document':'.docx','application/vnd.ms-excel':'.xls','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'.xlsx','text/plain':'.txt','application/vnd.oasis.opendocument.text':'.odt','application/rtf':'.rtf','video/mp4':'.mp4','video/quicktime':'.mov','video/webm':'.webm','video/x-matroska':'.mkv'};
      const suffix=format?.extension??binaryExtensions[metadata.mimeType];
      return {name:metadata.name+(suffix&&!metadata.name.toLowerCase().endsWith(suffix)?suffix:''),mimeType:format?.mimeType??metadata.mimeType,size:format?undefined:metadata.size?Number(metadata.size):undefined,content:response.data};
    }catch(e){throw safeDriveError(e);}
  }
  async downloadPublicFile(input:{fileId:string;resourceKey?:string}){return downloadPublicDriveFile(input.fileId,input.resourceKey);}
  async copyFile(input:{fileId:string;name:string;parentFolderId:string;resourceKey?:string}) {
    try {
      const r=await this.client.files.copy({fileId:input.fileId,supportsAllDrives:true,fields,requestBody:{name:input.name,parents:[input.parentFolderId]}},
        input.resourceKey ? {headers:{'X-Goog-Drive-Resource-Keys':`${input.fileId}/${input.resourceKey}`}} : {});
      return item(r.data);
    }catch(e){throw safeDriveError(e);}
  }
  async importPublicVideo(input:{fileId:string;name:string;parentFolderId:string;resourceKey?:string}) {
    let download:Awaited<ReturnType<typeof downloadPublicVideo>>|undefined;
    try {
      download=await downloadPublicVideo(input.fileId,input.resourceKey);
      const response=await this.client.files.create({supportsAllDrives:true,fields,
        requestBody:{name:input.name+(download.extension?'.'+download.extension:''),mimeType:download.mimeType,parents:[input.parentFolderId]},
        media:{mimeType:download.mimeType,body:download.content}}, {timeout:VIDEO_TRANSFER_TIMEOUT,retry:false});
      return item(response.data);
    }catch(e){throw safeDriveError(e);}
    finally{download?.content.destroy();}
  }
  async deleteFileOrFolder(id:string) {try{await this.client.files.delete({fileId:id,supportsAllDrives:true});}catch(e){throw safeDriveError(e);}}
  async shareFolder(id:string,email:string) {
    try{const r=await this.client.permissions.create({fileId:id,supportsAllDrives:true,sendNotificationEmail:false,
      requestBody:{type:'user',role:'writer',emailAddress:email},fields:'id,emailAddress,role'});
      if(!r.data.id||r.data.role!=='writer')throw new DriveIntegrationError('INVALID_RESPONSE',502);
      return {permissionId:r.data.id,email:r.data.emailAddress??email,role:r.data.role};
    }catch(e){throw safeDriveError(e);}
  }
  async listFolderPermissions(id:string) {
    try{const permissions:{permissionId:string;email:string|null;role:string}[]=[];let pageToken:string|undefined;
      do{const r=await this.client.permissions.list({fileId:id,supportsAllDrives:true,fields:'nextPageToken,permissions(id,emailAddress,role)',pageSize:100,...(pageToken?{pageToken}:{})});
        for(const p of r.data.permissions??[])if(p.id&&p.role)permissions.push({permissionId:p.id,email:p.emailAddress??null,role:p.role});
        pageToken=r.data.nextPageToken??undefined;if(permissions.length>1000)throw new DriveIntegrationError('INVALID_RESPONSE',502);
      }while(pageToken);return permissions;
    }catch(e){throw safeDriveError(e);}
  }
}
