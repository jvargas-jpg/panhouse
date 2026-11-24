// Real browser UI + real backend + disposable database. No workers or outbound email.
import 'dotenv/config';
import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { eq } from 'drizzle-orm';
import { createServer, request } from 'node:http';
import { readFile, writeFile, mkdir, mkdtemp } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve, extname, sep } from 'node:path';
const source=new URL(process.env.DATABASE_URL);
assert.ok(['localhost','127.0.0.1'].includes(source.hostname),'Only local PostgreSQL');
const name='panhouse_schedule_qa_'+Date.now();assert.match(name,/^panhouse_schedule_qa_\d+$/);
const admin=new Pool({connectionString:source.toString()});await admin.query(`CREATE DATABASE "${name}"`);await admin.end();
source.pathname='/'+name;process.env.DATABASE_URL=source.toString();process.env.NODE_ENV='development';process.env.SMTP_URL='';

const root=resolve('frontend/dist'),output=resolve('docs/evidencias/extraction-schedule');await mkdir(output,{recursive:true});
let backend,api,ws,browser;
const front=createServer(async(req,res)=>{
 if(req.url.startsWith('/api/')){
  const proxy=request(new URL(req.url,backend),{method:req.method,headers:req.headers},upstream=>{res.writeHead(upstream.statusCode,upstream.headers);upstream.pipe(res);res.on('close',()=>upstream.destroy());});
  proxy.on('error',()=>{res.writeHead(502);res.end();});req.pipe(proxy);return;
 }
 try{
  const path=new URL(req.url,'http://local').pathname,file=extname(path)?resolve(root,'.'+path):join(root,'index.html');
  assert.ok(file.startsWith(root+sep));const contents=await readFile(file);res.setHeader('Content-Type',({'.js':'application/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.woff2':'font/woff2'})[extname(file)]??'application/octet-stream');res.end(contents);
 }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>front.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+front.address().port;process.env.APP_FRONTEND_URL=origin;
const {db,pool}=await import('../server/db/client.ts');
const profile=await mkdtemp(join(tmpdir(),'panhouse-meeting-live-'));
try{
 await migrate(db,{migrationsFolder:'./server/db/migrations'});
 const s=await import('../server/db/schema/index.ts');
 const {crearUsuario,crearProyectoDePrueba,completarPreparacionDePrueba}=await import('../tests/helpers/fixtures.ts');
 const {createSession}=await import('../server/helpers/session.ts');
 const {buildApp}=await import('../server/app.ts');
 const specialist=await crearUsuario('especialista'),project=await crearProyectoDePrueba({especialistaId:specialist.id});
 const author=await crearUsuario('autor',project.autorId);
 await db.update(s.users).set({nombre:'Especialista QA'}).where(eq(s.users.id,specialist.id));await db.update(s.users).set({nombre:'Autora QA'}).where(eq(s.users.id,author.id));
 await db.update(s.autores).set({nombre:'Autora QA',email:['autor@panhouse.test']}).where(eq(s.autores.id,project.autorId));
 await db.update(s.servicios).set({codigo:'EF',nombre:'Escritura Fantasma'}).where(eq(s.servicios.id,project.servicioId));
 await db.update(s.proyectos).set({titulo:'Una historia compartida',notificadoJefatura:true}).where(eq(s.proyectos.id,project.id));
 await db.insert(s.fichasTrazabilidad).values({proyectoId:project.id});
 await db.insert(s.projectAssignments).values({proyectoId:project.id,tipo:'especialista',usuarioId:specialist.id,asignadoPorId:specialist.id});
 await completarPreparacionDePrueba(project.id);
 await db.delete(s.reunionesExtraccion).where(eq(s.reunionesExtraccion.proyectoId,project.id));
 api=buildApp();backend=await api.listen({port:0,host:'127.0.0.1'});
 const staffToken=await createSession(specialist.id),authorToken=await createSession(author.id);
 browser=spawn(process.env.PANHOUSE_QA_CHROME??'C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--no-first-run','--no-default-browser-check','--disable-gpu','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:'ignore'});
 let endpoint;for(let i=0;i<100;i++){try{const lines=(await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n');endpoint='ws://127.0.0.1:'+lines[0]+lines[1];break;}catch{await new Promise(r=>setTimeout(r,100));}}
 assert.ok(endpoint);ws=new WebSocket(endpoint);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
 let serial=0;const pending=new Map(),received=[];
 ws.onmessage=({data})=>{const m=JSON.parse(String(data)),p=pending.get(m.id);if(p){pending.delete(m.id);clearTimeout(p.timeout);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}else if(m.method==='Network.eventSourceMessageReceived')received.push({session:m.sessionId,event:m.params.eventName});};
 const call=(method,params={},sessionId)=>new Promise((resolve,reject)=>{const id=++serial;const timeout=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method));},20000);pending.set(id,{resolve,reject,timeout});ws.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));});
 const evaluate=async(sessionId,expression)=>{const result=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true},sessionId);if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));return result.result.value;};
 const until=async(sessionId,expression)=>{for(let i=0;i<150;i++){if(await evaluate(sessionId,expression))return;await new Promise(r=>setTimeout(r,100));}throw Error('UI condition timed out: '+expression);};
 const page=async(token,path)=>{
  const {browserContextId}=await call('Target.createBrowserContext');const {targetId}=await call('Target.createTarget',{url:'about:blank',browserContextId});const {sessionId}=await call('Target.attachToTarget',{targetId,flatten:true});
  await call('Network.enable',{},sessionId);await call('Page.enable',{},sessionId);await call('Emulation.setDeviceMetricsOverride',{width:1280,height:1000,deviceScaleFactor:1,mobile:false},sessionId);
  await call('Network.setCookie',{name:'panhouse_sid',value:token,url:origin,path:'/',httpOnly:true},sessionId);await call('Page.navigate',{url:origin+path},sessionId);return sessionId;
 };

 const staffPage=await page(staffToken,'/proyectos/'+project.id+'?proceso=programar_extraccion');
 await until(staffPage,"!!document.querySelector('.pg-schedule-form')");
 const setInput=async(selector,value)=>evaluate(staffPage,"(()=>{const input=document.querySelector("+JSON.stringify(selector)+");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,"+JSON.stringify(value)+");input.dispatchEvent(new Event('input',{bubbles:true}));})()");
 const click=async text=>evaluate(staffPage,"[...document.querySelectorAll('.pg-detail button')].find(b=>b.textContent==="+JSON.stringify(text)+").click()");
 await setInput('.pg-schedule-form input[type=datetime-local]','2026-11-25T10:00');await click('Programar sesiones');
 await until(staffPage,"document.querySelectorAll('.pg-schedule-item').length===1&&!!document.querySelector('.pg-schedule-item button[aria-label]')");
 await until(staffPage,"[...document.querySelectorAll('.pg-detail button')].some(b=>b.textContent.startsWith('Continuar')&&!b.disabled)");
 assert.equal(await evaluate(staffPage,"document.querySelectorAll('.pg-detail h2').length"),1);
 assert.equal(await evaluate(staffPage,"[...document.querySelectorAll('.pg-detail button')].filter(b=>b.textContent.startsWith('Continuar')).length"),1);
 assert.ok(await evaluate(staffPage,"!!document.querySelector('.pg-schedule-form')"));
 await setInput('.pg-schedule-form input[type=datetime-local]','2026-11-26T11:30');
 await until(staffPage,"[...document.querySelectorAll('.pg-detail button')].find(b=>b.textContent.startsWith('Continuar')).disabled");
 await evaluate(staffPage,"[...document.querySelectorAll('.pg-schedule-form button')].find(b=>b.type==='button').click()");await until(staffPage,"document.querySelectorAll('.pg-schedule-form input[type=datetime-local]').length===2");
 await setInput('.pg-schedule-form .pg-upload-slot:nth-child(2) input[type=datetime-local]','2026-11-27T09:00');await click('Programar sesiones');
 await until(staffPage,"document.querySelectorAll('.pg-schedule-item').length===3");
 await evaluate(staffPage,"document.querySelector('.pg-schedule-item button[aria-label]').click()");await until(staffPage,"!!document.querySelector('.pg-schedule-item form')");
 await setInput('.pg-schedule-item input[type=datetime-local]','2026-11-28T15:30');await setInput('.pg-schedule-item input[type=number]','120');await click('Guardar cambios');
 await until(staffPage,"!document.querySelector('.pg-schedule-item form')&&document.querySelector('.pg-schedule-item').textContent.includes('120 min')");
 await call('Page.reload',{},staffPage);await until(staffPage,"document.querySelectorAll('.pg-schedule-item').length===3&&document.querySelector('.pg-schedule-item').textContent.includes('120 min')");
 const response=await api.inject({method:'GET',url:'/api/proyectos/'+project.id+'/extraccion',headers:{cookie:'panhouse_sid='+staffToken}}),saved=response.json().reuniones;
 assert.deepEqual(saved.map(s=>s.numero),[1,2,3]);assert.equal(saved[0].fechaHora,'2026-11-28T19:30:00.000Z');assert.equal(saved[0].duracionMinutos,120);
 assert.equal(saved[1].fechaHora,'2026-11-26T15:30:00.000Z');assert.equal(saved[2].fechaHora,'2026-11-27T13:00:00.000Z');
 const layout=[];
 for(const [width,height,label]of [[1440,1000,'desktop'],[390,844,'mobile']]){
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600},staffPage);
  await evaluate(staffPage,"document.querySelector('.pg-schedule-form').scrollIntoView({block:'center'})");
  const sizes=await evaluate(staffPage,"(()=>{const detail=document.querySelector('.pg-detail'),form=document.querySelector('.pg-schedule-form'),next=[...detail.querySelectorAll('button')].find(b=>b.textContent.startsWith('Continuar'));return {pageWidth:document.documentElement.scrollWidth,detailWidth:detail.clientWidth,detailScroll:detail.scrollWidth,continueBelowForm:next.getBoundingClientRect().top>=form.getBoundingClientRect().bottom};})()");
  assert.ok(sizes.pageWidth<=width+1&&sizes.detailScroll<=sizes.detailWidth+1,label+': no horizontal overflow');assert.ok(sizes.continueBelowForm);
  const shot=await call('Page.captureScreenshot',{format:'png'},staffPage);await writeFile(join(output,label+'.png'),Buffer.from(shot.data,'base64'));layout.push({label,...sizes});
 }
 await call('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false},staffPage);
 await evaluate(staffPage,"[...document.querySelectorAll('.pg-detail button')].find(b=>b.textContent.startsWith('Continuar')).click()");await until(staffPage,"!location.search.includes('programar_extraccion')");
 const report={database:name,checks:['Save first session keeps schedule editable after backend refetch','Single Continue below form','Append two more sessions','Continue blocked while unsaved dates exist','Edit first session without changing the others','Reload preserves dates, durations and numbering','Continue advances only when clicked','Desktop and mobile without horizontal overflow','Disposable database; no user project changes or outbound mail'],layout};
 await writeFile(join(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));await call('Browser.close');
}finally{
 ws?.close();browser?.kill();front.closeAllConnections();await new Promise(r=>front.close(r));await api?.close();await pool.end();
}
