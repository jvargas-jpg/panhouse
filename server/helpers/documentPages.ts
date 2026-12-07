import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {PDFDocument} from 'pdf-lib';
import {AuthorPortalError,ensure} from './authorPortal.js';
const run=promisify(execFile);
async function pdfPages(content:Buffer){
 try{const doc=await PDFDocument.load(content,{updateMetadata:false,throwOnInvalidObject:true});const pages=doc.getPageCount();ensure(pages>0,'La tripa no contiene páginas',422);return pages;}
 catch(e){if(e instanceof AuthorPortalError)throw e;throw new AuthorPortalError(422,'No se pudieron leer las páginas del PDF aprobado. Comprueba que sea válido y no esté protegido.');}
}
export async function countDocumentPages(content:Buffer,name:string){
 if(content.subarray(0,5).toString()==='%PDF-')return pdfPages(content);
 const ext=name.split('.').pop()?.toLowerCase();ensure(ext==='doc'||ext==='docx','La tripa aprobada debe ser Word o PDF',422);
 const directory=await mkdtemp(join(tmpdir(),'panhouse-pagecount-'));
 try{
  const input=join(directory,'tripa.'+ext);await writeFile(input,content);
  const binary=process.env.PANHOUSE_SOFFICE_PATH||(process.platform==='win32'?'C:\\Program Files\\LibreOffice\\program\\soffice.exe':'soffice');
  try{await run(binary,['-env:UserInstallation='+pathToFileURL(join(directory,'profile')).href,'--headless','--convert-to','pdf:writer_pdf_Export','--outdir',directory,input],{timeout:120000,windowsHide:true,maxBuffer:1024**2});}
  catch{
   if(process.platform==='win32'){
    try{
     const script=resolve('scripts/count-word-pages.ps1');
     const result=await run('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',script,'-DocumentPath',input],{timeout:120000,windowsHide:true,maxBuffer:1024**2});
     const count=Number(result.stdout.trim());if(Number.isInteger(count)&&count>0)return count;
    }catch{/* Fall through to a clear configuration error. */}
   }
   throw new AuthorPortalError(503,'No se pudo contar el Word aprobado. El servidor necesita LibreOffice (PANHOUSE_SOFFICE_PATH) o Microsoft Word en Windows.');
  }
  try{return await pdfPages(await readFile(join(directory,'tripa.pdf')));}
  catch(e){if(e instanceof AuthorPortalError)throw e;throw new AuthorPortalError(422,'No se pudo paginar el Word aprobado. Revisa el documento o usa su versión PDF.');}
 }finally{
  // Only the absolute directory returned by mkdtemp in this named temp area is removed.
  ensure(resolve(directory).startsWith(resolve(tmpdir(),'panhouse-pagecount-')),'Directorio temporal inválido',500);
  await rm(directory,{recursive:true,force:true});
 }
}
