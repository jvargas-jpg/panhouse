// Run against project-guide-qa-server.ts with PANHOUSE_QA_PORTFOLIO=1.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
const {chromium}=await import(process.env.PANHOUSE_PLAYWRIGHT_MODULE??'playwright');
const origin=process.env.PANHOUSE_QA_ORIGIN??'http://127.0.0.1:5177';
const output='docs/evidencias/project-portfolio';
await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.PANHOUSE_QA_BROWSER?{channel:process.env.PANHOUSE_QA_BROWSER}:{})});
const context=await browser.newContext({viewport:{width:1440,height:1050},locale:'es-VE',timezoneId:'America/Caracas'});
const page=await context.newPage();page.setDefaultTimeout(30000);
const report={checks:[],screens:[],errors:[]};
page.on('pageerror',e=>report.errors.push(e.message));
const check=(label,condition)=>{assert.ok(condition,label);report.checks.push(label);};
const shot=async name=>{await page.screenshot({path:output+'/'+name+'.png'});report.screens.push(name);};
try {
 const fixture=await (await context.request.get(origin+'/api/__qa/context')).json();
 assert.ok(fixture.portfolio.chapters);
 await context.request.get(origin+'/api/__qa/session/especialista');
 await page.goto(origin+'/?vista=proyectos');
 await page.locator('.portfolio-card').first().waitFor();
 const welcome=page.getByRole('region',{name:'La casa de las palabras',exact:true});
 const assigned=page.getByRole('region',{name:'El mapa de los días',exact:true});
 const chapters=page.getByRole('region',{name:'Donde habitan las historias',exact:true});
 check('Welcome is green',await welcome.locator('.portfolio-progress.portfolio-tone-success').innerText().then(t=>t.includes('Bienvenida')));
 check('Pending editor request is visible',await page.getByRole('region',{name:'El oficio de recordar',exact:true}).innerText().then(t=>t.includes('Esperando Editor')));
 check('Assigned editor is visible',await assigned.innerText().then(t=>t.includes('Editor asignado')&&t.includes('Mateo Ríos')));
 check('Chapters show separate next actors',await chapters.innerText().then(t=>t.includes('Esperando feedback del Autor')&&t.includes('Autor devolvió el capítulo 2 con feedback')&&t.includes('Pendiente de envío al Autor para revisión')));
 await shot('desktop');
 await chapters.scrollIntoViewIfNeeded();await shot('desktop-chapters');
 for(const [width,height,label] of [[768,1024,'tablet'],[375,812,'mobile']]) {
  await page.setViewportSize({width,height});await page.goto(origin+'/?vista=proyectos');await page.locator('.portfolio-card').first().waitFor();
  const overflow=await page.evaluate(()=>({document:document.documentElement.scrollWidth,viewport:innerWidth,items:[...document.querySelectorAll('.portfolio-card,.portfolio-toolbar,.portfolio-progress,.portfolio-chapter')].filter(e=>e.scrollWidth>e.clientWidth+2).map(e=>e.className)}));
  assert.equal(overflow.document,width);assert.deepEqual(overflow.items,[]);report.checks.push(label+': no horizontal overflow');
  await shot(label);await chapters.scrollIntoViewIfNeeded();await shot(label+'-chapters');
 }
 await page.setViewportSize({width:1440,height:1050});
 await page.goto(origin+'/proyectos/'+fixture.initial+'?proceso=preparacion_inicial');
 await page.getByRole('heading',{name:'Bienvenido al proyecto La casa de las palabras',exact:true}).waitFor();
 await page.getByRole('button',{name:'Comencemos →',exact:true}).click();
 await page.getByRole('heading',{name:'Creemos las carpetas primero',exact:true}).waitFor();
 await page.reload();await page.getByRole('heading',{name:'Creemos las carpetas primero',exact:true}).waitFor();
 await page.goto(origin+'/?vista=proyectos');await welcome.waitFor();
 check('Starting persists across reloads and portfolio matches the wizard',await welcome.locator('.portfolio-progress').innerText().then(t=>t.includes('Crear carpetas')&&!t.includes('Bienvenida')));
 // A saved feedback in another view reaches the portfolio through its normal poll.
 const response=await context.request.patch(origin+'/api/capitulos/'+fixture.portfolio.chapters+'/1/autor',{data:{fechaRespuestaReal:'2026-11-23'}});
 assert.equal(response.status(),200,await response.text());
 await chapters.getByText('Autor devolvió el capítulo 1 con feedback',{exact:true}).waitFor({timeout:22000});
 report.checks.push('Feedback updates automatically without reloading the portfolio');
 await chapters.scrollIntoViewIfNeeded();await shot('desktop-feedback-updated');
 await page.getByRole('searchbox',{name:'Buscar proyectos',exact:true}).fill('Donde habitan');
 await page.getByRole('button',{name:'Buscar',exact:true}).click();
 await page.waitForURL(url=>url.searchParams.get('q')==='Donde habitan');
 await page.waitForFunction(()=>document.querySelectorAll('.portfolio-card').length===1);
 report.checks.push('Search filters the portfolio');
 check('No browser runtime errors',report.errors.length===0);
 await writeFile(output+'/report.json',JSON.stringify(report,null,2));
 console.log(JSON.stringify(report,null,2));
} finally {await browser.close();}
