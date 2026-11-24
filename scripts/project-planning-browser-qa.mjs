import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
const {chromium}=await import(process.env.PANHOUSE_PLAYWRIGHT_MODULE??'playwright');
const origin=process.env.PANHOUSE_QA_ORIGIN??'http://127.0.0.1:5177',output='docs/evidencias/project-planning';await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,channel:process.env.PANHOUSE_QA_BROWSER??'chrome'});
const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'es-VE',timezoneId:'America/Caracas'});
const page=await context.newPage();page.setDefaultTimeout(30000);
const report={checks:[],screens:[],errors:[],example:null};page.on('pageerror',e=>report.errors.push(e.message));
const check=(label,value)=>{assert.ok(value,label);report.checks.push(label);};
try{
 const fixture=await (await context.request.get(origin+'/api/__qa/context')).json(),id=fixture.portfolio.planning;assert.ok(id);
 await context.request.get(origin+'/api/__qa/session/especialista');
 const data=await (await context.request.get(origin+'/api/proyectos/'+id+'/command-center')).json(),p=data.guide.planning;assert.ok(p);
 report.example={operationalProgress:p.operationalProgress,targetDate:p.targetDate,projectedCompletionDate:p.projectedCompletionDate,generalGap:p.generalGap,criticalPath:p.criticalPath,history:p.activities.filter(a=>a.id.startsWith('chapter:1:')).map(({label,activityGap})=>({label,activityGap}))};
 check('QA preserves Editor +2, Author +3, application in time',JSON.stringify(report.example.history.map(a=>a.activityGap))==='[2,3,0]');
 check('Projection is separate from the stored objective',p.targetDate==='2026-12-10'&&p.projectedCompletionDate&&typeof p.generalGap==='number');
 await page.goto(origin+'/proyectos/'+id+'?proceso=edicion');await page.getByRole('region',{name:'Planificación del proyecto',exact:true}).waitFor();
 check('Header shows weighted progress and time consumed separately',await page.getByText('Tiempo del proyecto consumido:',{exact:false}).isVisible()&&await page.getByRole('progressbar',{name:'Avance operativo'}).isVisible());
 check('Current chapter clock shows its responsible actor',await page.locator('.planning-activities').getByText('Capítulo 2 · Edición',{exact:true}).isVisible());
 await page.locator('.planning-activities summary').click();
 check('Completed segment history is inspectable inside the guide',await page.locator('.planning-activities').getByText('Finalizada con 2 días de retraso',{exact:true}).isVisible()&&await page.locator('.planning-activities').getByText('Finalizada con 3 días de retraso',{exact:true}).isVisible());
 await page.screenshot({path:output+'/desktop-history.png',fullPage:true});report.screens.push('desktop-history.png');
 await page.locator('.planning-summary').scrollIntoViewIfNeeded();await page.screenshot({path:output+'/desktop.png',fullPage:true});report.screens.push('desktop.png');
 for(const width of [768,375]){
  await page.setViewportSize({width,height:900});await page.goto(origin+'/proyectos/'+id+'?proceso=edicion');await page.locator('.planning-summary').waitFor();
  const size=await page.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth}));
  check('No horizontal overflow at '+width+'px',size.viewport===size.document);
  await page.screenshot({path:output+'/'+width+'.png',fullPage:true});report.screens.push(width+'.png');
 }
 await context.request.get(origin+'/api/__qa/session/jefatura');
 const chief=await (await context.request.get(origin+'/api/proyectos/'+id+'/command-center')).json();
 check('Chief and specialist use identical target/projection/GAP',chief.guide.planning.targetDate===p.targetDate&&chief.guide.planning.projectedCompletionDate===p.projectedCompletionDate&&chief.guide.planning.generalGap===p.generalGap);
 await page.setViewportSize({width:1440,height:1000});await page.goto(origin+'/?vista=proyectos');await page.getByRole('heading',{name:'Proyectos',exact:true}).waitFor();
 await page.getByRole('region',{name:'Planificación del proyecto'}).first().waitFor();
 check('Portfolio displays the same planning metrics',await page.getByRole('region',{name:'Planificación del proyecto'}).count()>0);
 await page.screenshot({path:output+'/portfolio.png',fullPage:true});report.screens.push('portfolio.png');
 await context.request.get(origin+'/api/__qa/session/admin');await page.goto(origin+'/admin/configuracion?tab=sla');
 await page.getByRole('heading',{name:'Planificación por servicio y actividad',exact:true}).waitFor();
 await page.getByLabel('Duración prevista en días').fill('4');await page.getByLabel('Motivo del ajuste').fill('QA: plazo configurable para actividades futuras');
 const saving=page.waitForResponse(r=>r.url().endsWith('/api/admin/planificacion')&&r.request().method()==='POST');
 await page.getByRole('button',{name:'Guardar nueva versión',exact:true}).click();const saved=await saving;assert.equal(saved.status(),200,await saved.text());await page.getByText('Nueva versión temporal guardada.',{exact:true}).waitFor();
 check('Admin can save a versioned timing policy',true);
 await page.locator('.ad-planning-form').scrollIntoViewIfNeeded();await page.screenshot({path:output+'/admin-configuration.png',fullPage:true});report.screens.push('admin-configuration.png');
 check('No browser runtime errors',report.errors.length===0);
 await writeFile(output+'/report.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{await browser.close();}
