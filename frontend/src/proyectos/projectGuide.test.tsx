import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StaticRouter } from 'react-router-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { SpecialistSidebarNav } from '../layout/RoleProjectNavigation';
import { JefaturaSidebar } from '../jefatura/JefaturaSidebar';
import { ProjectPortfolioRow } from './ProjectPortfolio';
import { ProjectProcessMap, processMapStages } from './ProjectProcessMap';
import { OperationHomeContent } from './OperationHomePage';
import type { OperationHome } from '../../../shared/operationHome';
import { PreparacionWizard, ProjectGuide, WizardContacto, WizardCronograma, WizardSolicitarEditor } from './ProjectGuide';
import type { ProjectCommandCenter } from '../../../shared/projectCommandCenter';
import type { GuidedProjectSummary } from '../../../shared/projectPortfolio';
import type { ProjectPlanning,PlanningActivity } from '../../../shared/projectPlanning';
import { ProjectPlanningSummary,StageTiming } from './ProjectPlanning';
import { PreparationFiles } from './PreparationFiles';
import { INITIAL_PREPARATION_DOCUMENTS } from '../../../shared/preparationDocuments';
import { guideStageCopy } from './GuideStepLayout';
import { EditorialInteraction, initialEditorialInteraction } from './EditorialInteraction';
import type { PreparacionProyecto } from '../../../shared/operacionEspecialista';
vi.stubGlobal('React',React);
vi.mock('../auth/useAuth',()=>({useMe:()=>({data:{id:'spec',rol:'especialista'}})}));
vi.mock('./CommandCenterProceso',()=>({CommandCenterProceso:({especialista}:{especialista:boolean})=><p>{especialista?'Operación autorizada':'Consulta del proceso'}</p>}));
vi.mock('../portalAutor/AuthorWorkflowPanel',()=>({AuthorWorkflowPanel:()=>null}));
function render(component: React.ReactElement, location='/', prepare?: (client:QueryClient)=>void) {
 const client=new QueryClient();
 prepare?.(client);
 const html=renderToStaticMarkup(<QueryClientProvider client={client}><StaticRouter location={location}>{component}</StaticRouter></QueryClientProvider>);
 client.clear();return html;
}
const summary:GuidedProjectSummary={id:'one',title:'Libro QA',authors:'Autora QA',code:'EF-QA',service:'Escritura Fantasma',specialist:'Elena',macroState:'en_proceso',alert:null,overdue:false,dueAt:'2026-11-13',actionable:true,mainProcess:null,parallelProcesses:[],risks:[],nextMilestones:[],newAssignment:null};
function data(supervise=false):ProjectCommandCenter {
 return {
  preparacion:{},salud:{especialista:{nombre:'Elena'}},atencion:[],datosEditoriales:{},procesos:[],
  guide:{mode:supervise?'supervise':'operate',editable:!supervise,currentPath:'edicion',position:'Esperando asignación de Jefatura de Edición',nextMilestone:'Asignación de Editor',paths:[{
   id:'edicion',label:'Edición',state:'Esperando tercero',currentStep:'Esperando asignación de Jefatura de Edición',instruction:'Puedes trabajar otro proceso.',responsible:'Jefatura de Edición',waitingFor:'Jefatura de Edición',requirements:[{id:'editor',label:'Editor asignado por Jefatura de Edición',satisfied:false,source:'project_assignments'}],steps:[{id:'editor',label:'Solicitar Editor',completed:false,requirements:[]}],canContinue:false,canOperate:false,requiresAction:false,action:null,historicalReadOnly:supervise,editWarning:null,
  }],finalPackage:{requirements:[],canPrepare:false,prepared:false,canRelease:false,financialSatisfied:false,financialMessage:'No hay solvencia administrativa confirmada.',configurationSource:'unconfirmed'}},
 } as unknown as ProjectCommandCenter;
}
describe('Navegación y guía editorial',()=>{
 it('conserva la espera de asignación y marca la edición terminada sin animar entregas',()=>{
  const path=data().guide!.paths[0];
  let html=render(<EditorialInteraction interaction={initialEditorialInteraction(path,'Autora')}/>);
  expect(html).toContain('Esperando asignación de Editor');expect(html).not.toContain('is-moving');
  html=render(<EditorialInteraction interaction={initialEditorialInteraction({...path,state:'Completado'},'Autora')}/>);
  expect(html).toContain('editorial-interaction is-complete');expect(html).not.toContain('is-moving');
 });
 it('representa el feedback de vuelta al Editor con la espera del Autor',()=>{
  const html=render(<EditorialInteraction interaction={{editorName:'Pedro',authorName:'Autora',complete:false,editorStatus:'Aplicando feedback de capítulos 2',authorStatus:'Esperando capítulos 2 con feedback aplicado para revisar o aprobar'}}/>);
  expect(html).toContain('editorial-interaction to-editor');expect(html).toContain('Ajustes del Editor');expect(html).toContain('editorial-actor editorial-actor-0 is-active');expect(html).not.toContain('editorial-actor editorial-actor-1 is-active');
 });
 it('muestra Editor y Autor desde el inicio de edición sin materiales ni seguimiento nuevo',()=>{
  const center=data(),base=center.guide!.paths[0];
  center.ficha={...center.ficha,authors:[{id:'author',name:'Autora de prueba'}]} as ProjectCommandCenter['ficha'];
  center.guide!.paths=[{...base,assignee:'Pedro',assignedAt:'2026-12-14T11:33:00Z',waitingSince:'2026-12-14T11:33:00Z',waitingFor:'Editor',currentStep:'Inicio de edición',requirements:[{id:'editor',label:'Editor asignado por Jefatura de Edición',satisfied:true,source:'project_assignments'},{id:'manuscript',label:'Material editorial disponible',satisfied:false,source:'proyectos'}]}];
  const html=render(<ProjectGuide id="qa" data={center}/>,'/proyectos/qa?proceso=edicion');
  expect(html).toContain('aria-label="Interacción entre Editor y Autor"');expect(html).toContain('Pedro');expect(html).toContain('Autora de prueba');
  expect(html).toContain('Preparando el inicio de edición');expect(html).toContain('Esperando la entrega del Editor');expect(html).toContain('Preparando entrega');
  expect(html.match(/class="editorial-silhouette"/g)).toHaveLength(2);
  const section=html.split('aria-label="Edición"')[1].split('class="pg-final-disclosure"')[0];
  for(const removed of ['Asignado a','Asignación</dt>','Editor asignado por Jefatura','Material editorial disponible','Para continuar necesitas','No necesitas hacer nada aquí','Esperando desde:','Trabajar en otro proceso'])expect(section).not.toContain(removed);
  expect(section).toMatch(/class="editorial-continue" disabled="">Continuar<\/button>/);
  expect(section.match(/>Continuar<\/button>/g)).toHaveLength(1);
  Object.assign(center.guide!.paths[0],{state:'Completado',waitingFor:null,canContinue:true});
  const completed=render(<ProjectGuide id="qa" data={center}/>,'/proyectos/qa?proceso=edicion');
  expect(completed).toContain('class="editorial-continue is-ready">Continuar</button>');
  center.guide!.editable=false;
  const supervise=render(<ProjectGuide id="qa" data={center}/>,'/proyectos/qa?proceso=edicion');
  expect(supervise).toContain('class="editorial-continue" disabled="">Continuar</button>');
 });
 it('muestra revisión del Autor y conserva el envío de capítulos pendiente',()=>{
  const center=data(),base=center.guide!.paths[0];
  center.guide!.paths=[{...base,assignee:'Pedro',waitingFor:'Autor',currentStep:'Esperando feedback del Autor · Capítulo 2',requirements:[{id:'editor',label:'Editor asignado',satisfied:true,source:'project_assignments'}]}];
  let html=render(<ProjectGuide id="qa" data={center}/>,'/proyectos/qa?proceso=edicion');
  expect(html).toContain('Revisión del Autor');expect(html).toContain('Revisando la entrega editorial · Capítulo 2');expect(html).toContain('Esperando la respuesta del Autor');
  Object.assign(center.guide!.paths[0],{waitingFor:null,canOperate:true,action:{kind:'chapter_author',chapter:2,label:'Enviar capítulo'}});
  html=render(<ProjectGuide id="qa" data={center}/>,'/proyectos/qa?proceso=edicion');
  expect(html).toContain('Envío al Autor pendiente');expect(html).toContain('Esperando el envío del capítulo 2');expect(html).toContain('Fecha de envío al Autor');expect(html).not.toContain('Revisión del Autor');
 });
 it.each(['package_ready','final_package'] as const)('Diseño tiene una sola guía de paquete final en %s, sin el registro manual anticipado',stage=>{
  const center=data(),base=center.guide!.paths[0];
  center.guide!.currentPath='diseno';center.guide!.paths=[{...base,id:'diseno',label:'Diseño',designHandoff:true,waitingFor:stage==='final_package'?'Diseñador externo':null,requirements:[],currentStep:stage==='package_ready'?'Solicitar paquete final':'En espera del diseñador'}];
  center.guide!.finalPackage.canPrepare=true;
  const html=render(<ProjectGuide id="qa" data={center}/>,'/proyectos/qa?proceso=diseno',cache=>cache.setQueryData(['design-handoff','qa'],{id:'handoff',title:'Libro QA',ready:true,requirements:[],files:{},deliveries:{},designerId:'designer',designerName:'Mateo',designerUrl:null,issuedAt:'2026-12-09T12:00:00Z',completedAt:null,specialistContinued:true,stage,finalReview:{started:true,approved:true},finalPackage:{requested:stage==='final_package',received:false,approvedFiles:[]}}));
  expect(html).toContain(stage==='package_ready'?'El Autor y la Revisión Final están listos':'En espera del diseñador');
  expect(html).not.toContain('data-guide-stage="PAQUETE FINAL"');expect(html).not.toContain('Registrar paquete preparado');expect(html).not.toContain('Liberar paquete');expect(html).not.toContain('pg-final-disclosure');
 });
 it('permite saltar entre Corrección y Reunión creativa sin habilitar Continuar mientras hay entregas pendientes',()=>{
  const center=data(),base=center.guide!.paths[0];
  center.guide!.paths=[{...base,id:'correccion',label:'Corrección',waitingFor:'Corrector externo',currentStep:'Corrección en proceso',correctionExternal:true},{...base,id:'direccion_creativa',label:'Reunión creativa',waitingFor:'Líder Creativo',currentStep:'Esperando reunión creativa'}];
  const correction=render(<ProjectGuide id="qa" data={center}/>,'/proyectos/qa?proceso=correccion');
  expect(correction).toContain('Ir a proceso de Reunión creativa');expect(correction).toMatch(/<button\b(?=[^>]*disabled)[^>]*>Continuar<\/button>/);
  const creative=render(<ProjectGuide id="qa" data={center}/>,'/proyectos/qa?proceso=direccion_creativa');expect(creative).toContain('Ir a proceso de Corrección');
 });
 it('la bienvenida completada queda verde y al abrirla solo muestra las carpetas',()=>{
  const center=data(),base=center.guide!.paths[0];
  center.preparacion={recibidoEn:'2026-11-24T12:00:00Z',workspace:{status:'READY',contextChanged:false,rootFolderUrl:'https://drive.google.com/drive/folders/qa'}} as PreparacionProyecto;
  center.guide!.paths.unshift({...base,id:'preparacion_inicial',label:'Bienvenida',state:'Completado',currentStep:'Carpetas creadas',waitingFor:null,requirements:[],steps:[],action:null,historicalReadOnly:true});
  const map=render(<ProjectGuide id="qa" data={center}/>,'/proyectos/qa?procesos=1');
  expect(map).toMatch(/class="flow-node flow-node-done[^"]*" data-process="preparacion_inicial"/);
  const detail=render(<ProjectGuide id="qa" data={center}/>,'/proyectos/qa?proceso=preparacion_inicial');
  expect(detail).toContain('Bienvenida completada');expect(detail).toContain('Continuar →');
  expect(detail).not.toContain('Solicitar Editor');expect(detail).not.toContain('Programar sesiones');
 });
 it.each(['READY','PENDING','ERROR'] as const)('conserva la bienvenida sin recepción aunque las carpetas estén %s',status=>{
  const center=data();center.preparacion.workspace={status,contextChanged:false} as PreparacionProyecto['workspace'];
  const html=render(<PreparacionWizard id="qa" data={center} title="Libro de Jhosep" onContinue={()=>{}}/>);
  expect(html).toContain('Preparación de Libro de Jhosep');expect(html).toContain('Prepara el espacio de trabajo');expect(html).toContain('Comencemos');expect(html).not.toContain('Carpetas creadas');
 });
 it('explica en el lateral el bloqueo real sin ofrecer operaciones',()=>{
  const center=data(true),base=center.guide!.paths[0];
  center.guide!.paths=[{...base,id:'diseno',label:'Diseño',state:'Bloqueado',waitingFor:null,blockingReasons:['Aprobar el brief'],requirements:[{id:'brief',label:'Aprobar el brief',satisfied:false,source:'qa'}]}];
  const html=render(<ProjectGuide id="qa" data={center}/>,'/proyectos/qa?proceso=diseno');
  expect(html).toContain('Orientación · DISEÑO');expect(html).toContain('Antes de continuar');expect(html).toContain('Para habilitar esta etapa');expect(html).toContain('Aprobar el brief');expect(html).not.toContain('<form');
 });
 it.each(['edicion','correccion','direccion_creativa','diseno','revision_interna_cubierta','validacion_cubierta','calidad','soporte_digital','lanzamiento','impresion','distribucion','proceso_adicional'])('usa el diseño editorial compartido en %s sin cambiar los permisos',id=>{
  const center=data(true),base=center.guide!.paths[0];
  center.guide!.paths=[{...base,id,label:id,currentStep:'Revisar entrega',requirements:[],waitingFor:'Editor',steps:[{id:'recibido',label:'Entrega recibida',completed:true,requirements:[]},{id:'revision',label:'Revisar entrega',completed:false,requirements:[]}]}];
  center.guide!.currentPath=id;
  const html=render(<ProjectGuide id="qa" data={center}/>,'/proyectos/qa?proceso='+id);
  expect(html).toContain('data-guide-stage="'+guideStageCopy(id,id).label+'"');expect(html).toContain(guideStageCopy(id,id).title);
  const sidebar=html.match(/<aside class="guide-orientation"[\s\S]*?<\/aside>/)?.[0]??'';
  expect(sidebar).toContain(guideStageCopy(id,id).title);expect(sidebar).toContain('Situación de esta etapa');expect(sidebar).toContain('Responsable del siguiente paso');expect(sidebar).toContain('El siguiente avance depende de Editor');
  expect(html).not.toContain('guide-compact-help');expect(html).not.toContain('Orientación y requisitos</summary>');
  expect(html).toContain('aria-label="Avance de esta etapa"');expect(html).toContain('aria-current="step"');
  expect(html).toContain('aria-label="Situación de esta etapa"');expect(html).toContain('El siguiente avance depende de Editor');
  expect(html).not.toContain('<form');expect(html).not.toContain('Operación autorizada');
  expect(html).toContain('data-guide-stage="PAQUETE FINAL"');
 });
 it('contacto exige enviar Meet antes de Parar, y muestra Continuar solo al detenerse',()=>{
  const center=data();center.ficha={...center.ficha,authors:[]};
  let html=render(<WizardContacto id="qa" data={center} onContinue={()=>{}}/>);
  expect(html).toContain('Enlace de Google Meet');expect(html).toMatch(/disabled="">Parar<\/button>/);expect(html).not.toContain('Continuar');
  center.preparacion.reunionOperativaMeetUrl='https://meet.google.com/abc-defg-hij';center.preparacion.reunionOperativaEnviadaEn='2026-11-24T12:00:00Z';
  html=render(<WizardContacto id="qa" data={center} onContinue={()=>{}}/>);
  expect(html).toContain('Invitación enviada al autor');expect(html).toContain('>Parar</button>');expect(html).not.toMatch(/disabled="">Parar<\/button>/);expect(html).not.toContain('Continuar');
  center.preparacion.primerContactoEn='2026-11-24T12:30:00Z';
  html=render(<WizardContacto id="qa" data={center} onContinue={()=>{}}/>);
  expect(html).toContain('Reloj detenido');expect(html).toContain('Continuar');expect(html).not.toContain('>Enviar</button>');expect(html).not.toContain('>Parar</button>');
 });
 it('al completar contacto conserva su confirmación y un solo botón Continuar',()=>{
  const center=data();center.ficha={...center.ficha,authors:[]};center.preparacion.primerContactoEn='2026-11-24T12:30:00Z';
  const base=center.guide!.paths[0];center.guide!.paths.push({...base,id:'primer_contacto',label:'Primer contacto',preparationTask:'contact',state:'Completado',canOperate:false});
  const html=render(<ProjectGuide id="qa" data={center}/>,'/proyectos/qa?proceso=primer_contacto');
  expect(html).toContain('Primer contacto completado');expect(html.match(/Continuar/g)).toHaveLength(1);expect(html).toContain('ya no verá esta reunión como pendiente');
 });
 it('los siete archivos iniciales ofrecen subida y enlace de Drive con destino raíz',()=>{
  const preparation={...Object.fromEntries(INITIAL_PREPARATION_DOCUMENTS.map(d=>[d.field,null])),editable:true,workspace:{status:'READY',contextChanged:false,rootFolderUrl:'https://drive.google.com/drive/folders/project-root'}} as PreparacionProyecto;
  const html=render(<PreparationFiles id="qa" preparation={preparation} onSaved={()=>{}}/>);
  for(const document of INITIAL_PREPARATION_DOCUMENTS)expect(html).toContain(document.label);
  expect(html.match(/>Enlace de Drive<\/button>/g)).toHaveLength(7);
  expect(html.match(/>Subir archivo<\/button>/g)).toHaveLength(7);
  expect(html).toContain('0 de 7 archivos guardados');expect(html).toContain('raíz de la carpeta del proyecto');
  expect(html).not.toContain('Registrar enlace existente');expect(html).not.toContain('Estructura de preliminares');
  expect(html).toContain('.mp4,.webm,.mov,.mkv');expect(html).toContain('Hasta 500 MB');
 });
 it('impide subir o importar antes de crear las carpetas',()=>{
  const preparation={...Object.fromEntries(INITIAL_PREPARATION_DOCUMENTS.map(d=>[d.field,null])),editable:true} as PreparacionProyecto;
  const html=render(<PreparationFiles id="qa" preparation={preparation} onSaved={()=>{}}/>);
  expect(html).toContain('Crea primero las carpetas');
  const controls=html.match(/<(?:button|input)\b[^>]*>/g)??[];
  expect(controls.length).toBeGreaterThan(0);
  expect(controls.every(control=>control.includes('disabled=""'))).toBe(true);
 });
 it('los enlaces antiguos de cronogramas abren la pantalla unificada de archivos',()=>{
  const center=data(),base=center.guide!.paths[0];
  center.guide!.paths.push({...base,id:'organizar_documentos',label:'Archivos iniciales del proyecto',state:'Disponible',preparationTask:'documents',canOperate:true});
  center.preparacion={...center.preparacion,editable:true};
  const html=render(<ProjectGuide id="qa" data={center}/>,'/proyectos/qa?proceso=registrar_cronogramas');
  expect(html).toContain('Archivos iniciales del proyecto');expect(html).toContain('Cuadro de retos');
 });
 it('entra al proceso actual y permite abrir el recorrido explícitamente',()=>{
  const html=render(<ProjectGuide id="qa" data={data()}/>,'/proyectos/qa');
  expect(html).toContain('aria-label="Edición"');expect(html).not.toContain('aria-label="Procesos del proyecto"');
  const map=render(<ProjectGuide id="qa" data={data()}/>,'/proyectos/qa?procesos=1');
  expect(map).toContain('aria-label="Procesos del proyecto"');expect(map).not.toContain('class="pg-detail"');
 });
 it('entra al mapa con ramas abiertas y respeta una rama elegida explícitamente',()=>{
  const center=data(),base=center.guide!.paths[0];
  center.guide!.currentPath='correccion';center.guide!.paths=[{...base,id:'edicion',state:'Completado',waitingFor:null},
   {...base,id:'correccion',label:'Corrección'}, {...base,id:'direccion_creativa',label:'Dirección creativa'}];
  expect(render(<ProjectGuide id="qa" data={center}/>,'/proyectos/qa')).toContain('aria-label="Procesos del proyecto"');
  const direct=render(<ProjectGuide id="qa" data={center}/>,'/proyectos/qa?proceso=correccion');
  expect(direct).toContain('aria-label="Corrección"');expect(direct).not.toContain('aria-label="Procesos del proyecto"');
 });
 it('la planificación explica el plazo y la duración del servicio',()=>{
  const planning={generalGap:null,gapMessage:'Confirma la cantidad pactada de capítulos',paused:false,serviceLabel:'Escritura Fantasma',serviceDurationDays:180} as ProjectPlanning;
  const html=render(<ProjectPlanningSummary planning={planning}/>);
  expect(html).toContain('GAP general');expect(html).toContain('Por calcular');expect(html).toContain('180 días');
  expect(html).not.toContain('Avance operativo');expect(html).not.toContain('Finalización proyectada');expect(html).not.toContain('Sin datos suficientes');
  expect(html).not.toContain('Principal impacto');expect(html).not.toContain('<details');
 });
 it.each([[-3,'normal','3 días de margen'],[0,'normal','En fecha'],[2,'late','2 días de retraso proyectado'],[null,'neutral','Por calcular']] as const)('muestra el GAP %s arriba y usa el estado %s', (generalGap,tone,message)=>{
  const center=data();
  center.guide!.planning={generalGap,gapMessage:message,paused:false,activities:[]} as unknown as ProjectPlanning;
  const html=render(<ProjectGuide id="qa" data={center}/>);
  expect(html).toContain('planning-summary planning-'+tone);expect(html).toContain(message);
  expect(html.indexOf('GAP general')).toBeLessThan(html.indexOf('class="pg-guide-header"'));
  expect(html.match(/GAP general/g)).toHaveLength(1);expect(html).not.toContain('Plazos del proyecto');
 });
 it('el plazo de etapa usa verde dentro del tiempo y rojo solo al superar su duración',()=>{
  const clock={label:'Capítulo 2 · Edición',activityGap:-1,isLate:false,riskLevel:'risk',state:'in_progress',startedAt:'2026-11-20',plannedDuration:3,plannedLabel:'3 días hábiles',elapsedLabel:'Día 2 de 3',message:'Queda 1 día'} as PlanningActivity;
  const green=render(<StageTiming activity={clock}/>);expect(green).toContain('stage-timing-normal');expect(green).toContain('Queda 1 día');
  const red=render(<StageTiming activity={{...clock,activityGap:2,isLate:true,message:'2 días de retraso',elapsedLabel:'Día 5 de 3'}}/>);
  expect(red).toContain('stage-timing-late');expect(red).toContain('2 días de retraso');
 });
 it('al abrir otra etapa, el título y el reloj corresponden a esa etapa, no al contenedor principal',()=>{
  const center=data(true),clock={id:'correction',processId:'correccion',label:'Corrección',activityGap:-2,isLate:false,state:'in_progress',startedAt:'2026-11-20',plannedDuration:5,plannedLabel:'5 días de calendario',elapsedLabel:'Día 3 de 5',message:'Quedan 2 días'} as PlanningActivity;
  center.guide!.paths.push({...center.guide!.paths[0],id:'correccion',label:'Corrección',timingActivityId:'correction'});
  center.guide!.planning={generalGap:0,gapMessage:'En fecha',paused:false,activities:[clock]} as ProjectPlanning;
  const html=render(<ProjectGuide id="qa" data={center}/>,'/proyectos/qa?proceso=correccion');
  expect(html).toContain('<h2>Corrección</h2>');expect(html).not.toContain('<h2>Edición</h2>');expect(html).toContain('Quedan 2 días');
 });
 const cronograma = (center:ProjectCommandCenter, sesiones=true) => render(<WizardCronograma id="qa" data={center} onContinue={()=>{}}/>,'/',client=>{
  client.setQueryData(['extraccion','qa'],{reuniones:sesiones?[{id:'sesion',numero:1,fechaHora:'2026-11-20T14:00:00Z',duracionMinutos:90,realizada:false}]:[]});
 });
 it('antes de guardar sesiones no permite solicitar Editor ni continuar',()=>{
  const html=cronograma(data(),false);
  expect(html).toContain('Programar sesiones');expect(html).not.toContain('>Solicitar Editor</button>');expect(html).not.toContain('Continuar →');
 });
 it('el cronograma permite editar reuniones y continuar hacia una pantalla separada',()=>{
  const center=data();center.guide!.paths[0]={...center.guide!.paths[0],waitingFor:null,requestedAt:null,action:{kind:'request_editor',label:'Solicitar Editor'}};
  const html=cronograma(center);
  expect(html).toContain('aria-label="Editar reunión 1"');expect(html).toContain('Continuar →');expect(html).not.toContain('>Solicitar Editor</button>');
 });
 it('el proceso completado conserva edición y nuevas sesiones, con un único Continuar debajo del formulario',()=>{
  const center=data(),base=center.guide!.paths[0];
  center.guide!.paths.push({...base,id:'programar_extraccion',label:'Cronograma de extracciones',preparationTask:'extraction_schedule',state:'Completado',canOperate:true,historicalReadOnly:false});
  const html=render(<ProjectGuide id="qa" data={center}/>,'/proyectos/qa?proceso=programar_extraccion',client=>client.setQueryData(['extraccion','qa'],{reuniones:[{id:'sesion',numero:1,fechaHora:'2026-11-20T14:00:00Z',duracionMinutos:90,realizada:false}]}));
  expect(html).toContain('aria-label="Editar reunión 1"');expect(html).toContain('Añadir otra sesión');expect(html).toContain('Sesión 2');
  expect(html.match(/Continuar →/g)).toHaveLength(1);
  expect(html.match(/<h2>Cronograma de extracciones<\/h2>/g)).toHaveLength(2); // Cabecera de etapa y formulario, sin resumen duplicado.
  expect(html.indexOf('Continuar →')).toBeGreaterThan(html.indexOf('Programar sesiones'));
  expect(html).not.toContain('Proceso completado');
 });
 it('la consulta del cronograma conserva las sesiones sin ofrecer operaciones de escritura',()=>{
  const center=data(true),base=center.guide!.paths[0];
  center.guide!.paths.push({...base,id:'programar_extraccion',label:'Cronograma de extracciones',preparationTask:'extraction_schedule',state:'Completado',canOperate:false});
  const html=render(<ProjectGuide id="qa" data={center}/>,'/proyectos/qa?proceso=programar_extraccion',client=>client.setQueryData(['extraccion','qa'],{reuniones:[{id:'sesion',numero:1,fechaHora:'2026-11-20T14:00:00Z',duracionMinutos:90,realizada:false}]}));
  expect(html).toContain('Extracción 1');expect(html).not.toContain('Editar reunión');expect(html).not.toContain('Añadir otra sesión');expect(html.match(/Continuar →/g)).toHaveLength(1);
 });
 const solicitudEditor=(center:ProjectCommandCenter)=>render(<WizardSolicitarEditor id="qa" data={center} onBack={()=>{}} onContinue={()=>{}}/>);
 it('la pantalla de Editor ofrece solicitar antes del envío',()=>{
  const center=data();center.guide!.paths[0]={...center.guide!.paths[0],waitingFor:null,requestedAt:null,action:{kind:'request_editor',label:'Solicitar Editor'}};
  const html=solicitudEditor(center);
  expect(html).toContain('Solicitar Editor<span');expect(html).not.toContain('>Continuar');expect(html).not.toContain('Programar sesiones');
 });
 it('una solicitud pendiente conserva la espera sin permitir Continuar ni duplicar el envío',()=>{
  const html=solicitudEditor(data());
  expect(html).toContain('<h2>Jefatura de Edición está asignando</h2>');expect(html).toContain('La asignación aparecerá aquí automáticamente');
  expect(html).not.toContain('Solicitar Editor<span');expect(html).toMatch(/disabled="">Continuar /);
 });
 it('Continúa únicamente con asignación confirmada, aunque el Editor esté trabajando',()=>{
  const center=data();center.guide!.paths[0]={...center.guide!.paths[0],waitingFor:'Editor',assignee:'Editor asignado',requirements:[{id:'editor',label:'Editor asignado por Jefatura de Edición',satisfied:true,source:'project_assignments'}]};
  const html=solicitudEditor(center);
  expect(html).toContain('Tu editor ya está asignado');expect(html).toContain('<strong>Editor asignado</strong>');
  expect(html).not.toMatch(/disabled="">Continuar /);expect(html).not.toContain('Solicitar Editor<span');
 });
 it('un nombre de Editor sin asignación confirmada no desbloquea el cronograma',()=>{
  const center=data();center.guide!.paths[0].assignee='Editor anterior';
  expect(solicitudEditor(center)).toMatch(/disabled="">Continuar /);
 });
 it('ofrece estructura como reunión opcional y conserva la siguiente sesión de capítulo',()=>{
  const empty=render(<WizardCronograma id="qa" data={data()} onContinue={()=>{}}/>,'/',client=>client.setQueryData(['extraccion','qa'],{reuniones:[]}));
  expect(empty).toContain('¿Quieres agregar una reunión de estructura?');
  expect(empty).toContain('Sí, agregar una reunión de estructura');
  const scheduled=render(<WizardCronograma id="qa" data={data()} onContinue={()=>{}}/>,'/',client=>client.setQueryData(['extraccion','qa'],{reuniones:[{id:'structure',tipo:'estructura',numero:1,fechaHora:'2026-12-10T14:00:00Z',duracionMinutos:60,realizada:false}]}));
  expect(scheduled).toContain('Editar reunión de estructura');
  expect(scheduled).toContain('Sesión 1');
  expect(scheduled).not.toContain('¿Quieres agregar');
 });
 it('muestra acciones independientes para editar cada sesión programada y ninguna para las realizadas',()=>{
  const html=render(<WizardCronograma id="qa" data={data()} onContinue={()=>{}}/>,'/',client=>client.setQueryData(['extraccion','qa'],{reuniones:[1,2,3].map(numero=>({id:'sesion-'+numero,numero,fechaHora:'2026-11-20T14:00:00Z',duracionMinutos:90,realizada:numero===3}))}));
  expect(html).toContain('aria-label="Editar reunión 1"');expect(html).toContain('aria-label="Editar reunión 2"');expect(html).not.toContain('aria-label="Editar reunión 3"');
  expect(html).toContain('Hora: 10:00');expect(html).toContain('Fecha y hora · Caracas');
 });
 it('ofrece borrar sesiones pendientes y protege el último capítulo aunque haya estructura',()=>{
  const base={fechaHora:'2026-12-10T14:00:00Z',duracionMinutos:60,realizada:false};
  const html=render(<WizardCronograma id="qa" data={data()} onContinue={()=>{}}/>,'/',client=>client.setQueryData(['extraccion','qa'],{reuniones:[{...base,id:'structure',tipo:'estructura',numero:1},{...base,id:'chapter',tipo:'capitulo',numero:1}]}));
  expect(html).toMatch(/<button\b(?=[^>]*aria-label="Borrar sesión 1")(?=[^>]*disabled)/);
  expect(html).toMatch(/<button\b(?=[^>]*aria-label="Borrar reunión de estructura")(?![^>]*disabled)/);
  const several=render(<WizardCronograma id="qa" data={data()} onContinue={()=>{}}/>,'/',client=>client.setQueryData(['extraccion','qa'],{reuniones:[1,2,3].map(numero=>({...base,id:'s-'+numero,numero,realizada:numero===3}))}));
  expect(several).toMatch(/<button\b(?=[^>]*aria-label="Borrar sesión 1")(?![^>]*disabled)/);
  expect(several).toContain('Borrar sesión 2');expect(several).not.toContain('Borrar sesión 3');
 });
 it('no ofrece borrar sesiones en la vista de consulta',()=>{
  const html=render(<WizardCronograma id="qa" data={data()} readOnly onContinue={()=>{}}/>,'/',client=>client.setQueryData(['extraccion','qa'],{reuniones:[1,2].map(numero=>({id:'s-'+numero,numero,fechaHora:'2026-12-10T14:00:00Z',duracionMinutos:60,realizada:false}))}));
  expect(html).not.toContain('Borrar sesión');
 });
 it('Especialista ofrece una única sección Proyectos y Solicitudes como seguimiento',()=>{
  const html=render(<SpecialistSidebarNav/>,'/?vista=proyectos');
  expect(html).toContain('Proyectos');expect(html).toContain('Solicitudes');
  expect(html).not.toContain('Mi trabajo');expect(html).not.toContain('Mis proyectos');
  expect(html).toMatch(/<a\b(?=[^>]*aria-current="page")(?=[^>]*href="\/\?vista=proyectos")/);
 });
 it('Jefatura no duplica Seguimiento y los objetivos están bajo Indicadores',()=>{
  const html=render(<JefaturaSidebar vista="indicadores"/>,'/?vista=indicadores&subvista=objetivos');
  expect(html).toContain('Objetivos del mes');expect(html).toContain('vista=indicadores&amp;subvista=objetivos');
  expect(html).not.toContain('vista=seguimiento');expect(html).toContain('Asignaciones y carga');
 });
 it('una espera identifica destinatario, ofrece volver y mantiene Continuar bloqueado',()=>{
  const html=render(<ProjectGuide id="qa" data={data()}/>);
  expect(html).toContain('Jefatura de Edición está asignando');expect(html).toContain('Volver al recorrido');
  expect(html).toMatch(/disabled="">Continuar/);expect(html).not.toContain('>Solicitar Editor</button>');
 });
 it('supervisión muestra los mismos hechos sin formularios del Especialista',()=>{
  const html=render(<ProjectGuide id="qa" data={data(true)}/>,'/proyectos/qa?proceso=edicion');
  expect(html).toContain('Esperando a Jefatura de Edición');expect(html).toContain('Consultar otros procesos');
  expect(html).not.toContain('<form');expect(html).not.toContain('>Continuar</button>');expect(html).not.toContain('Operación autorizada');
 });
 it('Inicio usa una bandeja de acciones y esperas por proceso, distinta del portafolio',()=>{
  const path=data().guide!.paths[0];
  const home:OperationHome={role:'especialista',summary:{active:1,actionable:1,waiting:1,overdue:0,newAssignments:0},actions:[{project:summary,process:{...path,id:'correccion',currentStep:'Seleccionar Corrector',waitingFor:null},reason:'Corrección disponible en paralelo.',overdue:false,availableElsewhere:0}],waiting:[{project:summary,process:path,reason:'',overdue:false,availableElsewhere:1}],newAssignments:[],risks:[],interventions:[],team:[]};
  const html=render(<OperationHomeContent data={home}/>);
  expect(html).toContain('Tu operación editorial');expect(html).toContain('Nuevos proyectos');expect(html).toContain('Esperando respuestas o entregas');
  expect(html).toContain('href="/proyectos/one?proceso=correccion"');expect(html).toContain('Ver proyecto');expect(html).not.toContain('Responsable ahora');expect(html).not.toContain('Buscar proyectos');
  const portfolio=render(<ProjectPortfolioRow project={{...summary,mainProcess:path,parallelProcesses:[{...path,id:'correccion',label:'Corrección',waitingFor:null,requiresAction:true,state:'Disponible'}]}}/>);
  expect(portfolio).toContain('Esperando a Jefatura de Edición');expect(portfolio).toContain('Abrir proyecto Libro QA');expect(portfolio).toContain('href="/proyectos/one?proceso=edicion"');
  expect(portfolio).not.toContain('Responsable ahora');expect(portfolio).not.toContain('Tu operación editorial');
 });
 it('Inicio de Jefatura concentra intervenciones y no reutiliza el portafolio',()=>{
  const home:OperationHome={role:'jefe_area',summary:{active:1,actionable:1,waiting:1,overdue:0,newAssignments:0},actions:[],waiting:[],newAssignments:[],risks:[],interventions:[{id:'a',projectId:'one',title:'Libro QA',kind:'assignment',reason:'Asignar Especialista',href:'/?vista=asignaciones&proyecto=one'}],team:[]};
  const html=render(<OperationHomeContent data={home}/>);
  expect(html).toContain('¿Dónde debo intervenir?');expect(html).toContain('Asignar Especialista');expect(html).toContain('Decisiones que requieren tu intervención');expect(html).toContain('Carga del equipo');
  expect(html).not.toContain('Proceso principal');expect(html).not.toContain('Actividad reciente');expect(html).not.toContain('Registrar envío');
 });
 it('muestra el envío del capítulo dentro del paso sin otra recepción manual',()=>{
  const center=data();center.guide!.paths[0]={...center.guide!.paths[0],requirements:[{id:'editor',label:'Editor asignado',satisfied:true,source:'project_assignments'}],waitingFor:null,canOperate:true,requiresAction:true,action:{kind:'chapter_author',chapter:3,label:'Enviar capítulo 3 al Autor'},currentStep:'Enviar capítulo 3 al Autor',delivery:{receivedAt:'2026-11-13T12:00:00Z',url:'https://example.test/chapter',label:'Capítulo 3'}};
  const html=render(<ProjectGuide id="qa" data={center}/>);
  expect(html).toContain('Entrega recibida');expect(html).toContain('Fecha de envío al Autor');expect(html).toContain('Guardar y seguir');expect(html).not.toContain('type="checkbox"');
 });
 it('el portafolio resume la preparación y deja el seguimiento de capítulos dentro del proyecto',()=>{
  const path=data().guide!.paths[0];
  const welcome=render(<ProjectPortfolioRow project={{...summary,mainProcess:{...path,id:'preparacion_inicial',progress:{label:'Bienvenida',detail:'Todo listo para comenzar',tone:'success'}}}}/>);
  expect(welcome).toContain('Preparación pendiente');expect(welcome).toContain('Abrir proyecto Libro QA');
  const chapters=[{chapter:1,label:'Editor envió el capítulo 1 al Autor',detail:'Esperando feedback del Autor',tone:'waiting' as const},{chapter:2,label:'Autor devolvió el capítulo 2 con feedback',detail:'Esperando ajustes del Editor',tone:'waiting' as const}];
  const html=render(<ProjectPortfolioRow project={{...summary,mainProcess:{...path,chapters,progress:{label:'2 capítulos en seguimiento',detail:'Consulta cada capítulo',tone:'info'}}}}/>);
  expect(html).toContain('2 capítulos en seguimiento');expect(html).not.toContain('Estado de cada capítulo');expect(html).not.toContain(chapters[0].label);expect(html).not.toContain(chapters[1].label);
  expect(html).toContain('href="/proyectos/one?proceso=edicion"');
 });
 it('el recorrido distingue historial verde, acciones disponibles y candados con requisitos',()=>{
  const guide=data().guide!,base=guide.paths[0];
  guide.paths=[
   {...base,id:'preparacion_inicial',label:'Preparación inicial',state:'Completado',waitingFor:null,requiresAction:false},
   {...base,id:'correccion',label:'Corrección',state:'Disponible',waitingFor:null,requiresAction:true},
   {...base,id:'direccion_creativa',label:'Dirección creativa',state:'Bloqueado',waitingFor:null,requiresAction:false,blockingReasons:['Confirmar título y subtítulo con el Autor']},
   {...base,id:'diseno',label:'Diseño',state:'No aplica'},
  ];
  const html=render(<ProjectProcessMap guide={guide} onSelect={()=>{}}><p>Paquete Final</p></ProjectProcessMap>);
  expect(html).toMatch(/class="flow-node flow-node-done[^"]*" data-process="preparacion_inicial"/);
  expect(html).toMatch(/class="flow-node flow-node-available[^"]*" data-process="correccion"/);
  expect(html).toMatch(/disabled="" aria-label="Etapa bloqueada: Dirección creativa"/);
  expect(html).toContain('Confirmar título y subtítulo con el Autor');
  expect(html).toContain('Consultar Preparación inicial');expect(html).toContain('Abrir Corrección');
  expect(html).toContain('Caminos en paralelo');expect(html).toContain('flow-connectors');expect(html).toContain('Paquete Final');
  expect(html).not.toContain('data-process="diseno"');
 });
 it('el recorrido conserva procesos adicionales del servicio y no impone gates por la posición visual',()=>{
  const base=data().guide!.paths[0];
  const stages=processMapStages([{...base,id:'edicion',state:'Esperando tercero'}, {...base,id:'correccion',state:'Disponible',requiresAction:true}, {...base,id:'revision_especial',label:'Revisión especial del servicio',state:'Disponible'}]);
  expect(stages.flatMap(g=>g.paths).map(p=>p.id)).toEqual(['edicion','correccion','revision_especial']);
  expect(stages.flatMap(g=>g.paths).find(p=>p.id==='correccion')).toMatchObject({state:'Disponible',requiresAction:true});
 });
 it('los tres procesos de preparación tienen tarjetas y accesos propios',()=>{
  const guide=data().guide!,base=guide.paths[0];
  guide.paths=[
   {...base,id:'primer_contacto',label:'Primer contacto',preparationTask:'contact',state:'Disponible',waitingFor:null,canOperate:true},
   {...base,id:'registrar_cronogramas',label:'Registrar cronogramas',preparationTask:'schedules',state:'Completado',waitingFor:null,canOperate:false},
   {...base,id:'organizar_documentos',label:'Organizar documentos',preparationTask:'documents',state:'Disponible',waitingFor:null,canOperate:true},
  ];
  const html=render(<ProjectProcessMap guide={guide} onSelect={()=>{}}><p>Paquete Final</p></ProjectProcessMap>);
  expect(html).toContain('aria-label="Abrir Primer contacto"');expect(html).toContain('aria-label="Consultar Registrar cronogramas"');expect(html).toContain('aria-label="Abrir Organizar documentos"');
  expect(processMapStages(guide.paths).map(g=>g.paths.length)).toEqual([1,1,1]);
  const sequence=processMapStages([
   {...base,id:'preparacion_inicial'},...guide.paths,{...base,id:'edicion'},
   {...base,id:'correccion'},{...base,id:'direccion_creativa'},
  ]).map(stage=>stage.paths.map(p=>p.id));
  expect(sequence).toEqual([['preparacion_inicial'],['primer_contacto'],['organizar_documentos'],['registrar_cronogramas'],['edicion'],['correccion','direccion_creativa']]);
 });
});
