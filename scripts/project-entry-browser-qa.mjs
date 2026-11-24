import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
const {chromium}=await import(process.env.PANHOUSE_PLAYWRIGHT_MODULE??'playwright');
const origin='http://127.0.0.1:5177',out='docs/evidencias/project-entry';await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'es-VE'});
const page=await context.newPage(),report={checks:[],errors:[]};
page.on('pageerror',e=>report.errors.push(e.message));
const check=(label,ok)=>{assert.ok(ok,label);report.checks.push(label);};
try{
 const fixture=await(await context.request.get(origin+'/api/__qa/context')).json();
 await context.request.get(origin+'/api/__qa/session/especialista');
 const id=fixture.initial,base=await(await context.request.get(origin+'/api/proyectos/'+id+'/command-center')).json();
 let center=structuredClone(base);
 // UI transitions use a disposable fixture and simulated saved responses, never corporate Drive.
 await page.route('**/api/proyectos/'+id+'/command-center',route=>route.fulfill({json:center}));
 await page.route('**/api/proyectos/'+id+'/workspace',route=>route.fulfill({json:center.preparacion.workspace}));
 await page.route('**/api/proyectos/'+id+'/preparacion-inicial',async route=>{
  assert.equal(route.request().method(),'PATCH');center.preparacion.primerContactoEn=new Date().toISOString();
  const contact=center.guide.paths.find(p=>p.id==='primer_contacto');contact.state='Completado';contact.canOperate=false;contact.requirements.forEach(r=>r.satisfied=true);
  await route.fulfill({json:{}});
 });
 await page.goto(origin+'/proyectos/'+id);await page.getByRole('heading',{name:'Bienvenido al proyecto '+base.ficha.project.title,exact:true}).waitFor();
 check('New project opens welcome directly',await page.locator('.process-map').count()===0);
 center.preparacion.workspace={...center.preparacion.workspace,status:'READY',contextChanged:false};
 await page.goto(origin+'/proyectos/'+id);await page.getByRole('button',{name:'Registrar primer contacto',exact:true}).waitFor();
 check('Ready folders open contact instead of the timeline',await page.locator('.process-map').count()===0);
 await page.goto(origin+'/proyectos/'+id+'?proceso=primer_contacto');await page.getByRole('button',{name:'Registrar primer contacto',exact:true}).click();
 await page.getByRole('button',{name:'Continuar →',exact:true}).waitFor();await page.getByRole('button',{name:'Continuar →',exact:true}).click();
 await page.locator('.pg-position h2').filter({hasText:'Registrar cronogramas'}).waitFor();
 check('Continue advances from saved contact directly to schedules',await page.locator('.process-map').count()===0&&!page.url().includes('procesos=1'));
 await page.screenshot({path:out+'/siguiente-paso.png',fullPage:true});
 const editing=structuredClone(base.guide.paths.find(p=>p.id==='edicion'));
 Object.assign(editing,{state:'Esperando tercero',waitingFor:'Editor',currentStep:'Esperando entrega del Editor',action:null,canOperate:false});
 center.guide.currentPath='edicion';center.guide.paths=[editing,{...structuredClone(editing),id:'correccion',label:'Corrección'},{...structuredClone(editing),id:'direccion_creativa',label:'Dirección creativa'}];
 await page.goto(origin+'/proyectos/'+id);await page.locator('.pg-detail[aria-label="Edición"]').waitFor();
 check('Editing stays linear while waiting',await page.locator('.process-map').count()===0);
 center.guide.currentPath='correccion';center.guide.paths[0].state='Completado';center.guide.paths[0].waitingFor=null;
 await page.goto(origin+'/proyectos/'+id);await page.locator('.process-map').waitFor();
 check('Divergence after editing opens the timeline',await page.locator('.pg-detail').count()===0);
 await page.screenshot({path:out+'/divergencia.png',fullPage:true});
 await page.locator('[data-process="correccion"] button').click();await page.locator('.pg-detail[aria-label="Corrección"]').waitFor();
 check('A branch can be opened explicitly',page.url().includes('proceso=correccion')&&await page.locator('.process-map').count()===0);
 await page.getByRole('button',{name:'Cambiar de proceso',exact:true}).click();await page.locator('.process-map').waitFor();
 check('Explicit timeline navigation remains available',page.url().includes('procesos=1'));
 check('No browser runtime errors',report.errors.length===0);
 await writeFile(out+'/report.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{await browser.close();}
