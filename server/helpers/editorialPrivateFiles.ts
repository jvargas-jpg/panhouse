import {randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile,unlink} from 'node:fs/promises';
import {resolve} from 'node:path';
const root=()=>resolve(process.env.PANHOUSE_EDITORIAL_FILES_DIR||'.data/editorial-private');
export const isPrivateEditorialFile=(id:string)=>/^private_[a-f0-9-]{36}$/i.test(id);
function path(id:string){if(!isPrivateEditorialFile(id))throw new Error('Invalid editorial file');return resolve(root(),id);}
export async function saveEditorialPrivateFile(content:Buffer){const id='private_'+randomUUID();await mkdir(root(),{recursive:true});await writeFile(path(id),content,{flag:'wx',mode:0o600});return {driveFileId:id,revisionId:'immutable',};}
export async function readEditorialPrivateFile(id:string){return readFile(path(id));}
export async function deleteEditorialPrivateFile(id:string){await unlink(path(id));}
