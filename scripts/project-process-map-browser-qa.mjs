// Uses only the disposable project-guide QA server, with both portfolio and process-map fixtures enabled.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
const {chromium}=await import(process.env.PANHOUSE_PLAYWRIGHT_MODULE??'playwright');
const origin=process.env.PANHOUSE_QA_ORIGIN??'http://127.0.0.1:5177';
const output='docs/evidencias/project-process-map';await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.PANHOUSE_QA_BROWSER?{channel:process.env.PANHOUSE_QA_BROWSER}:{})});
const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'es-VE',timezoneId:'America/Caracas'});
const page=await context.newPage();page.setDefaultTimeout(30000);
const report={checks:[],screens:[],errors:[]};page.on('pageerror',e=>report.errors.push(e.message));
const check=(label,condition)=>{assert.ok(condition,label);report.checks.push(label);};
const shot=async name=>{await page.screenshot({path:output+'/'+name+'.png'});report.screens.push(name);};
const openMap=async id=>{await page.goto(origin+'/proyectos/'+id+'?procesos=1');await page.locator('.process-map').waitFor();};
try {
 const fixture=await (await context.request.get(origin+'/api/__qa/context')).json();assert.ok(fixture.portfolio.creative);
 await context.request.get(origin+'/api/__qa/session/especialista');
 const reset=await context.request.patch(origin+'/api/proyectos/'+fixture.portfolio.creative+'/datos-editoriales',{data:{titulo:null,subtitulo:null}});assert.equal(reset.status(),200);
 await openMap(fixture.portfolio.chapters);
 check('Completed preparation is green and can be consulted',await page.locator('[data-process=preparacion_inicial]').getAttribute('class').then(c=>c.includes('flow-node-done')));
 check('Available correction is white and clickable',await page.getByRole('button',{name:'Abrir Corrección',exact:true}).isEnabled());
 const creative=page.locator('[data-process=direccion_creativa]');
 check('Creative stage is locked and explains missing title',await creative.getByRole('button').isDisabled()&&await creative.innerText().then(t=>t.includes('Título y subtítulo')));
 const url=page.url();await creative.getByRole('button').evaluate(button=>button.click());assert.equal(page.url(),url);report.checks.push('Locked stage does not navigate');
 await page.locator('.process-map').scrollIntoViewIfNeeded();await shot('desktop');
 await page.getByRole('region',{name:'Contenido y concepto',exact:true}).scrollIntoViewIfNeeded();await shot('desktop-branches');
 const mapHeight=await page.locator('.process-map').evaluate(el=>el.scrollHeight);
 await page.setViewportSize({width:1440,height:Math.ceil(mapHeight)+500});
 await page.locator('.process-map').screenshot({path:output+'/desktop-full-map.png'});report.screens.push('desktop-full-map');
 await page.setViewportSize({width:1440,height:1000});
 await page.getByRole('button',{name:'Abrir Corrección',exact:true}).click();await page.waitForURL(url=>url.searchParams.get('proceso')==='correccion');
 await page.getByRole('heading',{name:'Seleccionar y contactar Corrector',exact:true}).waitFor();report.checks.push('Available stage opens its actual operation');
 await openMap(fixture.portfolio.chapters);await page.getByRole('button',{name:'Consultar Preparación inicial',exact:true}).click();
 await page.waitForURL(url=>url.searchParams.get('proceso')==='preparacion_inicial');
 await page.getByText('Consultar preparación registrada',{exact:true}).waitFor();report.checks.push('Completed stage opens saved history');
 for(const [width,height,label] of [[768,1024,'tablet'],[375,812,'mobile']]) {
  await page.setViewportSize({width,height});await openMap(fixture.portfolio.chapters);
  const metrics=await page.evaluate(()=>({width:innerWidth,document:document.documentElement.scrollWidth,overflow:[...document.querySelectorAll('.process-map,.flow-stage,.flow-node')].filter(e=>e.scrollWidth>e.clientWidth+2).map(e=>e.className)}));
  assert.equal(metrics.document,width);assert.deepEqual(metrics.overflow,[]);
  check(label+': parallel branches use a connected vertical spine',await page.locator('.flow-mobile-connectors').first().isVisible());
  await page.getByRole('region',{name:'Contenido y concepto',exact:true}).scrollIntoViewIfNeeded();await shot(label+'-branches');
 }
 await page.setViewportSize({width:1440,height:1000});await openMap(fixture.portfolio.creative);
 await page.locator('[data-process=direccion_creativa] button').waitFor();assert.ok(await page.locator('[data-process=direccion_creativa] button').isDisabled());
 const response=await context.request.patch(origin+'/api/proyectos/'+fixture.portfolio.creative+'/datos-editoriales',{data:{titulo:'El jardín de las posibilidades',subtitulo:'Historias para volver a empezar'}});
 assert.equal(response.status(),200,await response.text());
 await page.waitForFunction(()=>{const button=document.querySelector('[data-process=direccion_creativa] button');return button&&!button.disabled;},null,{timeout:22000});
 check('Saving confirmed titles unlocks Creative through normal server polling',await page.locator('[data-process=direccion_creativa]').getAttribute('class').then(c=>c.includes('flow-node-available')));
 await page.getByRole('region',{name:'Contenido y concepto',exact:true}).scrollIntoViewIfNeeded();await shot('desktop-creative-unlocked');
 await page.getByRole('button',{name:'Abrir Dirección creativa',exact:true}).click();await page.waitForURL(url=>url.searchParams.get('proceso')==='direccion_creativa');
 await page.getByRole('heading',{name:'Solicitar reunión creativa',exact:true}).waitFor();report.checks.push('Newly unlocked Creative stage opens its real operation');
 check('No browser runtime errors',report.errors.length===0);
 await writeFile(output+'/report.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
} finally {await browser.close();}
