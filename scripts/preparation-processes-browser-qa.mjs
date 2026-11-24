// Disposable local QA server only. Registers links and sessions; no Drive or outbound mail.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
const {chromium}=await import(process.env.PANHOUSE_PLAYWRIGHT_MODULE??'playwright');
const origin=process.env.PANHOUSE_QA_ORIGIN??'http://127.0.0.1:5177';
const output='docs/evidencias/preparation-processes';await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.PANHOUSE_QA_BROWSER?{channel:process.env.PANHOUSE_QA_BROWSER}:{})});
const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'es-VE',timezoneId:'America/Caracas'});
const page=await context.newPage();page.setDefaultTimeout(30000);
const report={checks:[],screens:[],errors:[]};page.on('pageerror',e=>report.errors.push(e.message));
const check=(label,condition)=>{assert.ok(condition,label);report.checks.push(label);};
const shot=async name=>{await page.screenshot({path:output+'/'+name+'.png'});report.screens.push(name);};
const node=id=>page.locator('[data-process='+id+']');
const back=async()=>{await page.getByRole('button',{name:'← Volver al recorrido',exact:true}).click();await page.locator('.process-map').waitFor();};
const saveLink=async(label,url)=>{
 const input=page.getByLabel('Enlace de '+label,{exact:true});await input.fill(url);
 await input.locator('xpath=ancestor::form').getByRole('button',{name:'Guardar enlace',exact:true}).click();
 await page.locator('a[href="'+url+'"]').waitFor();
};
try {
 const fixture=await (await context.request.get(origin+'/api/__qa/context')).json();await context.request.get(origin+'/api/__qa/session/especialista');
 await page.goto(origin+'/proyectos/'+fixture.initial+'?procesos=1');await page.locator('.process-map').waitFor();
 for(const id of ['primer_contacto','registrar_cronogramas','organizar_documentos'])check(id+': available independently',await node(id).getByRole('button').isEnabled());
 await node('registrar_cronogramas').scrollIntoViewIfNeeded();await shot('desktop-available');
 await node('organizar_documentos').getByRole('button').click();
 check('Document process contains no schedule fields',await page.getByLabel('Enlace de Cronograma general',{exact:true}).count()===0);
 await saveLink('Minuta operativa','https://example.test/minuta');
 await saveLink('Estructura de preliminares','https://example.test/estructura');
 await saveLink('Solicitud de información para "Sobre el autor"','https://example.test/autor');
 await back();
 check('Documents complete without completing contact or schedules',await node('organizar_documentos').getAttribute('class').then(c=>c.includes('flow-node-done'))&&await node('primer_contacto').getAttribute('class').then(c=>c.includes('flow-node-available'))&&await node('registrar_cronogramas').getAttribute('class').then(c=>c.includes('flow-node-available')));
 await node('registrar_cronogramas').scrollIntoViewIfNeeded();await shot('desktop-documents-completed');
 await node('registrar_cronogramas').getByRole('button').click();
 check('Schedules contain no document fields',await page.getByLabel('Enlace de Minuta operativa',{exact:true}).count()===0);
 await saveLink('Cronograma general','https://example.test/cronograma');await saveLink('Cronograma de entrevistas para EF','https://example.test/entrevistas');
 await page.getByLabel('Fecha y hora · Caracas',{exact:true}).fill('2026-11-25T10:00');
 await page.getByRole('button',{name:'Programar sesiones',exact:true}).click();
 await page.getByText('Proceso completado',{exact:true}).waitFor();await back();
 check('Schedules complete before first contact',await node('registrar_cronogramas').getAttribute('class').then(c=>c.includes('flow-node-done'))&&await node('primer_contacto').getByRole('button').isEnabled());
 for(const [width,height,label] of [[1440,1000,'desktop'],[375,812,'mobile']]) {
  await page.setViewportSize({width,height});await node('registrar_cronogramas').scrollIntoViewIfNeeded();
  const overflow=await page.evaluate(()=>[...document.querySelectorAll('.process-map,.flow-stage,.flow-node')].some(e=>e.scrollWidth>e.clientWidth+2));assert.equal(overflow,false);await shot(label+'-independent-progress');
 }
 await page.setViewportSize({width:1440,height:1000});await node('primer_contacto').getByRole('button').click();
 await page.getByRole('button',{name:'Registrar primer contacto',exact:true}).click();await page.getByText('Proceso completado',{exact:true}).waitFor();await back();
 for(const id of ['primer_contacto','registrar_cronogramas','organizar_documentos'])check(id+': completed after saving its own requirements',await node(id).getAttribute('class').then(c=>c.includes('flow-node-done')));
 await node('registrar_cronogramas').scrollIntoViewIfNeeded();await shot('desktop-all-completed');
 check('No browser runtime errors',report.errors.length===0);await writeFile(output+'/report.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
} finally {await browser.close();}
