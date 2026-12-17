// Interactive regression with isolated API fixtures; no user data or Drive writes.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {mkdir,writeFile} from 'node:fs/promises';
const modulePath=process.env.PANHOUSE_PLAYWRIGHT_MODULE||join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const {chromium}=await import(pathToFileURL(modulePath));
const browser=await chromium.launch({headless:true,channel:'chrome'});
const projectId='11111111-1111-4111-8111-111111111111',workId='22222222-2222-4222-8222-222222222222',sessionId='33333333-3333-4333-8333-333333333333';
const output='docs/evidencias/extraction-continue',errors=[],checks=[];
await mkdir(output,{recursive:true});
const session={id:sessionId,numero:1,tipo:'capitulo',fechaHora:'2026-12-01T04:34:00Z',duracionMinutos:90,realizada:true,meetUrl:'https://meet.google.com/abc-defg-hij',videoUrl:null,notasGeminiUrl:null,solicitudCambio:null,solicitudCambioPropia:null};
const guide={projectId,title:'Proyecto de prueba',authors:'Autor de prueba',serviceCode:'EF',currentStep:'interviews',blockedReason:null,authorHasAccount:true,chapters:[{number:1,latest:null,history:[]}],manuscript:null,titles:null,history:[],selectedTitle:null,extraction:{sesiones:[session]}};
const work={id:workId,workItemId:workId,projectId,title:guide.title,authors:guide.authors,code:'QA-EX',service:'Escritura Fantasma',label:'Inicio de edición',editorId:'qa-editor',editor:'Pedro',state:'En edición',dueDate:null,overdue:false,atRisk:false,actionable:true,needsAssignment:false,requestedAt:null,situation:null,cta:'Abrir',chapter:null,deliveredAt:null,block:null,interventionType:'default'};
let setupCalls=0,videoCalls=0,notesCalls=0,releaseVideo,videoStarted,releaseRefresh,refreshStarted;
const videoGate=new Promise(resolve=>{releaseVideo=resolve;});
const videoRequest=new Promise(resolve=>{videoStarted=resolve;});
const refreshGate=new Promise(resolve=>{releaseRefresh=resolve;});
const refreshRequest=new Promise(resolve=>{refreshStarted=resolve;});
let holdRefresh=false;
const check=(name,value)=>{assert.ok(value,name);checks.push(name);};
const waitRequest=async(promise,label)=>{
 let timer;
 try{await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Timed out: '+label)),15000);})]);}
 finally{clearTimeout(timer);}
};
try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/**',async route=>{
  const req=route.request(),path=new URL(req.url()).pathname;let body={},status=200;
  if(path==='/api/auth/me')body={user:{id:'qa-editor',nombre:'Pedro',email:'qa@example.test',rol:'editor',autorId:null,accountType:'internal'}};
  else if(path==='/api/notificaciones')body={notificaciones:[]};
  else if(path==='/api/editores/mi-trabajo')body={items:[{...work,lastActivity:null}],total:1,pages:1,page:1,counts:{all:1,inProgress:1},options:{states:[],types:[],services:[],projects:[]}};
  else if(path==='/api/editores/mi-trabajo/'+workId)body={item:work,folders:[],deliveries:[],blocker:null,history:[]};
  else if(path.endsWith('/guia')){
   if(holdRefresh){refreshStarted();await refreshGate;holdRefresh=false;}
   body=guide;
  }else if(path.endsWith('/preparar-edicion')){setupCalls++;status=409;body={error:'Hay otra operación de Google Drive en curso. Espera a que termine.'};}
  else if(path.endsWith('/video')){
   assert.equal(req.postDataJSON().omitUpload,true);videoCalls++;videoStarted();await videoGate;
   session.videoUrl='https://drive.google.com/drive/folders/chapter-folder#panhouse-development-omitted';holdRefresh=true;body={reunion:session};
  }else if(path.endsWith('/notas')){
   assert.equal(req.postDataJSON().omitUpload,true);notesCalls++;
   if(notesCalls===1){status=409;body={error:'Hay otra operación de Google Drive en curso. Espera a que termine.'};}
   else{session.notasGeminiUrl=session.videoUrl;guide.currentStep='chapters';body={reunion:session};}
  }else body={items:[]};
  await route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
 });
 await page.goto('http://localhost:5173/?vista=mi-trabajo&workItem='+workId+'&guideProject='+projectId);
 const next=page.getByRole('button',{name:'Continuar a subir los capítulos →'});
 await next.waitFor();check('Continue is visible and disabled while material is missing',await next.isDisabled());
 const options=page.getByRole('button',{name:'Archivo ya enviado · desarrollo',exact:true});
 await options.nth(0).click();await options.nth(1).click();
 check('Selecting development mode does not claim unsaved files are complete',await next.isDisabled());
 await page.getByRole('button',{name:'Guardar grabación en el proyecto',exact:true}).click();await waitRequest(videoRequest,'video save');
 check('Notes cannot race the video save',await page.getByRole('button',{name:'Guardar notas de Gemini',exact:true}).isDisabled());
 releaseVideo();await waitRequest(refreshRequest,'guide refresh');
 check('The second save waits for the updated guide',await page.getByRole('button',{name:'Guardar notas de Gemini',exact:true}).isDisabled());
 releaseRefresh();
 await page.getByText('Grabación registrada sin archivo en desarrollo.',{exact:false}).waitFor();
 await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent==='Guardar notas de Gemini'&&!b.disabled));
 check('Video alone does not unlock Continue',await next.isDisabled());
 await page.getByRole('button',{name:'Guardar notas de Gemini',exact:true}).click();await page.getByRole('alert').waitFor();
 check('A failed save leaves Continue disabled and permits retry',await next.isDisabled()&&await page.getByRole('button',{name:'Guardar notas de Gemini',exact:true}).isEnabled());
 await page.getByRole('button',{name:'Guardar notas de Gemini',exact:true}).click();
 await page.getByText('Completaste todas las sesiones de extracción.',{exact:false}).waitFor();
 check('Both saved development records unlock Continue',await next.isEnabled());
 check('Rendering under StrictMode does not start a competing Drive setup',setupCalls===0);
 check('Retrying notes does not resubmit the successful video',videoCalls===1&&notesCalls===2);
 for(const [width,height,label]of [[1440,1000,'desktop'],[390,844,'mobile']]){
  await page.setViewportSize({width,height});await next.scrollIntoViewIfNeeded();
  check(label+' has no horizontal overflow',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:output+'/'+label+'.png',fullPage:true});
 }
 await next.click();await page.getByRole('heading',{name:'Capítulos para revisar con el Autor'}).waitFor();
 check('Continue advances to chapter upload',await page.getByRole('button',{name:'Guardar v1 y enviar al Autor'}).isVisible());
 check('No browser runtime errors',errors.length===0);
 await writeFile(output+'/report.json',JSON.stringify({checks,errors},null,2));console.log(JSON.stringify({checks,errors},null,2));
}finally{releaseVideo();releaseRefresh();await browser.close();}
