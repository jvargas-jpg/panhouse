// Render real components with isolated fixtures. No login, database writes or outbound mail.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, writeFile, mkdir, mkdtemp, readdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from '../frontend/node_modules/vite/dist/node/index.js';
const require=createRequire(resolve('frontend/package.json'));
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
globalThis.React=React;
const output=resolve('docs/evidencias/initial-meeting');await mkdir(output,{recursive:true});
const vite=await createServer({root:resolve('frontend'),server:{middlewareMode:true},appType:'custom'});
const assets=await readdir('frontend/dist/assets');
const css=(await Promise.all([
 readFile('frontend/dist/assets/'+assets.find(f=>/^index-.*\.css$/.test(f)),'utf8'),
 readFile('frontend/src/proyectos/projectGuide.css','utf8'),
 readFile('frontend/src/portalAutor/authorPortal.css','utf8'),
])).join('\n');
const chrome=process.env.PANHOUSE_QA_CHROME??'C:/Program Files/Google/Chrome/Application/chrome.exe';
const profile=await mkdtemp(join(tmpdir(),'panhouse-meeting-layout-'));
let child,ws;
try{
 const {QueryClient,QueryClientProvider}=await import('../frontend/node_modules/@tanstack/react-query/build/modern/index.js');
 const {WizardContacto}=await vite.ssrLoadModule('/src/proyectos/ProjectGuide.tsx');
 const {MeetingCard}=await vite.ssrLoadModule('/src/portalAutor/AuthorPortalViews.tsx');
 const preparation={primerContactoDueAt:new Date(Date.now()+22*3600000).toISOString(),primerContactoEn:null,reunionOperativaMeetUrl:null,reunionOperativaEnviadaEn:null};
 const data={preparacion:preparation,ficha:{authors:[{id:'author',name:'Autora de prueba',email:['autor@panhouse.test'],telefono:null}]}};
 const states=[
  ['before-send',()=>React.createElement(WizardContacto,{id:'qa',data,onContinue:()=>{}})],
  ['invited',()=>React.createElement(WizardContacto,{id:'qa',data:{...data,preparacion:{...preparation,reunionOperativaMeetUrl:'https://meet.google.com/abc-defg-hij',reunionOperativaEnviadaEn:'2026-11-24T12:00:00Z'}},onContinue:()=>{}})],
  ['stopped',()=>React.createElement(WizardContacto,{id:'qa',data:{...data,preparacion:{...preparation,primerContactoEn:'2026-11-24T12:30:00Z'}},onContinue:()=>{}})],
  ['author',()=>React.createElement(MeetingCard,{meeting:{id:'meeting',projectId:'qa',projectTitle:'Mi libro',kind:'operativa_inicial',fechaHora:null,meetUrl:'https://meet.google.com/abc-defg-hij'}})],
 ];
 for(const[name,element]of states){const client=new QueryClient();try{
  const content=renderToStaticMarkup(React.createElement(QueryClientProvider,{client},element()));
  const html=`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}\nhtml,body{height:auto;overflow:visible}body{margin:0;background:#f5f7f8;padding:32px;font-family:system-ui,sans-serif}.project-guide{width:100%}.pg-detail{margin:0}@media(max-width:640px){body{padding:16px}}</style></head><body><main class="project-guide"><section class="pg-detail">${content}</section></main></body></html>`;
  await writeFile(join(output,name+'.html'),html);
 }finally{client.clear();}}
 child=spawn(chrome,['--headless=new','--no-first-run','--no-default-browser-check','--disable-gpu','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:'ignore'});
 let port;for(let i=0;i<100;i++){try{port=Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);break;}catch{await new Promise(r=>setTimeout(r,100));}}
 assert.ok(port,'Chrome dev tools started');
 const targets=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json();
 ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
 let sequence=0;const pending=new Map();ws.onmessage=({data})=>{const message=JSON.parse(String(data)),p=pending.get(message.id);if(p){pending.delete(message.id);message.error?p.reject(Error(JSON.stringify(message.error))):p.resolve(message.result);}};
 const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
 await call('Page.enable');
 const report=[];
 for(const width of [1440,390])for(const[name]of states){
  await call('Emulation.setDeviceMetricsOverride',{width,height:1100,deviceScaleFactor:1,mobile:width<500});
  await call('Page.navigate',{url:pathToFileURL(join(output,name+'.html')).href});
  for(let i=0;i<60;i++){const state=await call('Runtime.evaluate',{expression:'document.readyState'});if(state.result.value==='complete')break;await new Promise(r=>setTimeout(r,50));}
  const layout=await call('Runtime.evaluate',{expression:'JSON.stringify({viewport:innerWidth,scroll:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,buttons:[...document.querySelectorAll("button")].map(b=>({text:b.textContent,disabled:b.disabled}))})',returnByValue:true});
  const result=JSON.parse(layout.result.value);assert.ok(result.scroll<=width+1,`${name} ${width}: no horizontal overflow`);
  const screenshot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,fromSurface:true});await writeFile(join(output,`${name}-${width}.png`),Buffer.from(screenshot.data,'base64'));report.push({state:name,width,...result});
 }
 await writeFile(join(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
 await call('Browser.close');
}finally{ws?.close();child?.kill();await vite.close();}
