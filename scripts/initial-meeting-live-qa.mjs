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
const name='panhouse_meeting_live_qa_'+Date.now();assert.match(name,/^panhouse_meeting_live_qa_\d+$/);
const admin=new Pool({connectionString:source.toString()});await admin.query(`CREATE DATABASE "${name}"`);await admin.end();
source.pathname='/'+name;process.env.DATABASE_URL=source.toString();process.env.NODE_ENV='development';process.env.SMTP_URL='';
const showcase=process.env.PANHOUSE_QA_SHOWCASE==='1';
const root=resolve('frontend/dist'),output=resolve(showcase?'docs/evidencias/author-home':'docs/evidencias/initial-meeting-live');await mkdir(output,{recursive:true});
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
 await db.update(s.servicios).set({codigo:'SE',nombre:'Servicio Editorial'}).where(eq(s.servicios.id,project.servicioId));
 await db.update(s.proyectos).set({titulo:'Una historia compartida',notificadoJefatura:true}).where(eq(s.proyectos.id,project.id));
 await db.insert(s.fichasTrazabilidad).values({proyectoId:project.id});
 await db.insert(s.projectAssignments).values({proyectoId:project.id,tipo:'especialista',usuarioId:specialist.id,asignadoPorId:specialist.id});
 await completarPreparacionDePrueba(project.id);
 await db.update(s.preparacionesProyecto).set({primerContactoEn:null,reunionOperativaRealizada:false,reunionOperativaFecha:null}).where(eq(s.preparacionesProyecto.proyectoId,project.id));
 if(showcase){
  const titles=['El mapa de los días','Donde empieza el viento','La memoria del agua','Las horas que nos quedan','Una vida entre líneas','El arte de volver'];
  for(let i=0;i<titles.length;i++){
   const extra=await crearProyectoDePrueba({especialistaId:specialist.id,createdAt:new Date(Date.now()-(i+1)*86400000)});
   await db.update(s.proyectos).set({autorId:project.autorId,titulo:titles[i],estado:i>3?'culminado':'en_proceso'}).where(eq(s.proyectos.id,extra.id));
   await db.insert(s.proyectosAutores).values({proyectoId:extra.id,autorId:project.autorId});
  }
 }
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
 const authorPage=await page(authorToken,'/autor');await until(authorPage,"document.querySelector('.ap-hero')!==null");
 for(let i=0;i<100&&!received.some(e=>e.session===authorPage&&e.event==='ready');i++)await new Promise(r=>setTimeout(r,50));
 assert.ok(received.some(e=>e.session===authorPage&&e.event==='ready'),'Author connected to backend events');
 assert.equal(await evaluate(authorPage,"!!document.querySelector('.ap-meeting-initial')"),false);
 const staffPage=await page(staffToken,'/proyectos/'+project.id+'?proceso=primer_contacto');await until(staffPage,"!!document.querySelector('input[id^=meet-inicial]')");
 const meetUrl='https://meet.google.com/abc-defg-hij';
 await evaluate(staffPage,`(()=>{const input=document.querySelector('input[id^=meet-inicial]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(meetUrl)});input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
 await until(staffPage,"[...document.querySelectorAll('button')].some(b=>b.textContent==='Enviar'&&!b.disabled)");
 const sendStarted=Date.now();await evaluate(staffPage,"[...document.querySelectorAll('button')].find(b=>b.textContent==='Enviar').click()");
 await until(authorPage,"!!document.querySelector('.ap-meeting-initial')");const invitationMs=Date.now()-sendStarted;
 assert.ok(invitationMs<3000,'Invitation arrives before the fallback polling interval');
 assert.equal(await evaluate(authorPage,"document.querySelector('.ah-hero-actions a[target=\"_blank\"]').href"),meetUrl);
 assert.ok(await evaluate(authorPage,"document.querySelector('.ap-hero').contains(document.querySelector('.ap-meeting-initial'))"),'Invitation is integrated into the current project');
 const invited=await call('Page.captureScreenshot',{format:'png'},authorPage);await writeFile(join(output,'author-invited.png'),Buffer.from(invited.data,'base64'));
 await until(staffPage,"[...document.querySelectorAll('button')].some(b=>b.textContent==='Parar'&&!b.disabled)");
 const stopStarted=Date.now();await evaluate(staffPage,"[...document.querySelectorAll('button')].find(b=>b.textContent==='Parar').click()");
 await until(authorPage,"!document.querySelector('.ap-meeting-initial')");const removalMs=Date.now()-stopStarted;assert.ok(removalMs<3000,'Completion is pushed before polling');
 await until(staffPage,"[...document.querySelectorAll('button')].some(b=>b.textContent.includes('Continuar')&&!b.disabled)");
 const stopped=await call('Page.captureScreenshot',{format:'png'},authorPage);await writeFile(join(output,'author-completed.png'),Buffer.from(stopped.data,'base64'));
 const layout=[];
 if(showcase){
  for(const [width,height,label]of [[1920,1080,'desktop'],[1280,900,'laptop'],[390,844,'mobile']]){
   await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600},authorPage);
   await evaluate(authorPage,"document.querySelector('.ph-content-scroll').scrollTop=0");
   await until(authorPage,"document.querySelector('.ah-hero-backdrop').complete&&document.querySelector('.ah-hero-backdrop').naturalWidth>0");
   const sizes=await evaluate(authorPage,"(()=>{const hero=document.querySelector('.ap-hero'),shelf=document.querySelector('.ah-library'),scroll=document.querySelector('.ph-content-scroll');return {viewport:innerWidth,pageWidth:document.documentElement.scrollWidth,contentWidth:scroll.clientWidth,contentScroll:scroll.scrollWidth,heroHeight:hero.getBoundingClientRect().height,shelfBelowHero:shelf.getBoundingClientRect().top>=hero.getBoundingClientRect().bottom-1,tiles:document.querySelectorAll('.ah-project-tile').length};})()");
   assert.ok(sizes.pageWidth<=width+1&&sizes.contentScroll<=sizes.contentWidth+1,label+': no horizontal page overflow');assert.equal(sizes.tiles,7);assert.ok(sizes.shelfBelowHero);
   let shot=await call('Page.captureScreenshot',{format:'png'},authorPage);await writeFile(join(output,label+'-hero.png'),Buffer.from(shot.data,'base64'));
   await evaluate(authorPage,"document.querySelector('.ah-library').scrollIntoView({block:'start'})");
   shot=await call('Page.captureScreenshot',{format:'png'},authorPage);await writeFile(join(output,label+'-library.png'),Buffer.from(shot.data,'base64'));layout.push({label,...sizes});
  }
  await call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false},authorPage);
  await until(authorPage,"!document.querySelector('button[aria-label=\"Proyectos siguientes\"]').disabled");
  await evaluate(authorPage,"document.querySelector('button[aria-label=\"Proyectos siguientes\"]').click()");
  await until(authorPage,"document.querySelector('.ah-shelf').scrollLeft>50");
  await evaluate(authorPage,"document.querySelector('.ah-project-tile').click()");await until(authorPage,"location.pathname.includes('/autor/proyectos/')&&!!document.querySelector('.ap-timeline')");
 }
 const report={database:name,invitationMs,removalMs,events:received.filter(e=>e.session===authorPage).map(e=>e.event),layout,checks:['Two isolated authenticated browser sessions','Real UI sends Meet to real backend','SSE delivers confirmed change','Author receives invitation inside the current project without reload','Parar removes invitation without reload','Continue enabled after confirmation','No workers or outbound mail',...(showcase?['Seven owned projects in horizontal library','Library arrows scroll to more projects','Library cards open the corresponding project','Desktop, laptop and mobile without page overflow']:[])]};
 await writeFile(join(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));await call('Browser.close');
}finally{
 ws?.close();browser?.kill();front.closeAllConnections();await new Promise(r=>front.close(r));await api?.close();await pool.end();
}
