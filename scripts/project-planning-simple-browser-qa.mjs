import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
const {chromium}=await import(process.env.PANHOUSE_PLAYWRIGHT_MODULE??'playwright');
const origin='http://127.0.0.1:5177',output='docs/evidencias/project-planning-simple';
await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,channel:'chrome'});
const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'es-VE',timezoneId:'America/Caracas'});
const page=await context.newPage();
const report={checks:[],screens:[],errors:[]};
page.on('pageerror',e=>report.errors.push(e.message));
const check=(label,value)=>{assert.ok(value,label);report.checks.push(label);};
try{
 const fixture=await (await context.request.get(origin+'/api/__qa/context')).json();
 await context.request.get(origin+'/api/__qa/session/especialista');
 const scenarios=[{id:fixture.initial,process:'primer_contacto',heading:'Primer contacto',tone:'normal',screen:'contacto-verde'},
  {id:fixture.portfolio.planning,process:'edicion',heading:'Edición',tone:'late',screen:'edicion-roja'}];
 for(const scenario of scenarios){
  await page.goto(origin+'/proyectos/'+scenario.id+'?proceso='+scenario.process);
  await page.locator('.stage-timing').waitFor();
  check(scenario.process+' selects its own heading',(await page.locator('.pg-position h2').textContent())===scenario.heading);
  check(scenario.process+' shows '+scenario.tone,await page.locator('.stage-timing-'+scenario.tone).isVisible());
  check('Compact general GAP is present',await page.locator('.planning-general').getByText('GAP general',{exact:true}).isVisible());
  check('Ghost service duration stays at 180 days',(await page.locator('.planning-service').textContent()).includes('180 días'));
  check('Old large metrics are absent',await page.getByText('Avance operativo',{exact:true}).count()===0&&await page.getByText('Principal impacto actual:',{exact:true}).count()===0);
  check('Desktop summary is compact',(await page.locator('.planning-summary').boundingBox()).height<=100);
  if(scenario.process==='primer_contacto')check('Contact uses the configured 24-hour deadline',(await page.locator('.stage-timing').textContent()).includes('24 horas'));
  else check('Editing clock identifies the current chapter',(await page.locator('.stage-timing').textContent()).includes('Capítulo 2'));
  await page.screenshot({path:output+'/'+scenario.screen+'.png',fullPage:true});report.screens.push(scenario.screen+'.png');
 }
 for(const width of [768,375]){
  await page.setViewportSize({width,height:900});
  await page.goto(origin+'/proyectos/'+fixture.initial+'?proceso=primer_contacto');await page.locator('.stage-timing').waitFor();
  const size=await page.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth}));
  check('No horizontal overflow at '+width+'px',size.viewport===size.document);
  check('Compact summary at '+width+'px',(await page.locator('.planning-summary').boundingBox()).height<=130);
  await page.screenshot({path:output+'/'+width+'.png',fullPage:true});report.screens.push(width+'.png');
 }
 check('No browser runtime errors',report.errors.length===0);
 await writeFile(output+'/report.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{await browser.close();}
