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
const name='panhouse_editor_assignment_qa_'+Date.now();assert.match(name,/^panhouse_editor_assignment_qa_\d+$/);
const admin=new Pool({connectionString:source.toString()});await admin.query(`CREATE DATABASE "${name}"`);await admin.end();
source.pathname='/'+name;process.env.DATABASE_URL=source.toString();process.env.NODE_ENV='development';process.env.SMTP_URL='';

const root=resolve('frontend/dist'),output=resolve('docs/evidencias/editor-assignment');await mkdir(output,{recursive:true});
let backend,api,commands,ws,browser;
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
const profile=await mkdtemp(join(tmpdir(),'panhouse-editor-assignment-'));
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
 const chief=await crearUsuario('jefe_edicion'),editor=await crearUsuario('editor');
 await db.update(s.users).set({nombre:'Luis Mendoza'}).where(eq(s.users.id,editor.id));
 commands=buildApp();await commands.ready();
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


 const chiefToken=await createSession(chief.id);
 const staffPage=await page(staffToken,'/proyectos/'+project.id+'?proceso=edicion');
 await until(staffPage,"!!document.querySelector('.ea-phase-0')");
 for(let i=0;i<100&&!received.some(e=>e.session===staffPage&&e.event==='ready');i++)await new Promise(r=>setTimeout(r,50));
 assert.ok(received.some(e=>e.session===staffPage&&e.event==='ready'));
 const shot=async(label)=>{await evaluate(staffPage,"document.querySelector('.pg-assignment-detail').scrollIntoView({block:'center'})");await new Promise(r=>setTimeout(r,250));const result=await call('Page.captureScreenshot',{format:'png'},staffPage);await writeFile(join(output,label+'.png'),Buffer.from(result.data,'base64'));};
 await call('Emulation.setDeviceMetricsOverride',{width:1440,height:1080,deviceScaleFactor:1,mobile:false},staffPage);await shot('desktop-request');
 await evaluate(staffPage,"document.querySelector('.ea-primary').click()");
 await until(staffPage,"!!document.querySelector('.ea-phase-1')");
 assert.ok(await evaluate(staffPage,"document.querySelector('.ea-primary').disabled"));
 assert.equal(await evaluate(staffPage,"document.querySelectorAll('.pg-detail h2').length"),1);await shot('desktop-waiting');
 const start=Date.now();
 const assigned=await commands.inject({method:'PATCH',url:'/api/proyectos/'+project.id+'/editor',headers:{cookie:'panhouse_sid='+chiefToken},payload:{editorId:editor.id}});
 assert.equal(assigned.statusCode,200,assigned.body);
 await until(staffPage,"!!document.querySelector('.ea-phase-2')&&document.querySelector('.ea-person strong').textContent==='Luis Mendoza'&&!document.querySelector('.ea-primary').disabled");
 const assignmentMs=Date.now()-start;assert.ok(assignmentMs<3000,'Confirmed assignment arrives before the 15-second polling fallback');
 assert.ok(await evaluate(staffPage,"!!document.querySelector('.ea-person')"));await shot('desktop-assigned');
 const layouts=[];
 for(const [width,height,label] of [[1280,900,'laptop'],[390,844,'mobile']]){
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600},staffPage);await shot(label+'-assigned');
  const sizes=await evaluate(staffPage,"(()=>{const content=document.querySelector('.ph-content-scroll'),card=document.querySelector('.pg-assignment-detail');return {pageWidth:document.documentElement.scrollWidth,contentWidth:content.clientWidth,contentScroll:content.scrollWidth,cardWidth:card.clientWidth,cardScroll:card.scrollWidth};})()");
  assert.ok(sizes.pageWidth<=width+1&&sizes.contentScroll<=sizes.contentWidth+1&&sizes.cardScroll<=sizes.cardWidth+1,label+': no horizontal overflow');layouts.push({label,...sizes});
 }
 await evaluate(staffPage,"document.querySelector('.ea-primary').click()");await until(staffPage,"!document.querySelector('.editor-assignment')&&!!document.querySelector('.pg-detail')");
 const report={database:name,assignmentMs,checks:['Real specialist UI sends editor request','Request switches to Jefatura assigning state','Continue disabled while awaiting assignment','Separate backend instance assigns Luis Mendoza','SSE updates confirmed editor name without reload in under 3 seconds','Assigned confirmation stays visible until Continue is clicked','Continue opens editorial coordination','Desktop, laptop and mobile layouts without horizontal overflow','Disposable database; no actual project or email changes'],layouts};
 await writeFile(join(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));await call('Browser.close');
}finally{
 ws?.close();browser?.kill();front.closeAllConnections();await new Promise(r=>front.close(r));await api?.close();await commands?.close();await pool.end();
}
