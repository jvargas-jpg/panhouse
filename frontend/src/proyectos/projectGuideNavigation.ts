import type { ProjectGuide } from '../../../shared/projectGuide';
import type { PreparacionProyecto } from '../../../shared/operacionEspecialista';
import { processMapStages } from './ProjectProcessMap';

export function canonicalGuideProcess(guide:Pick<ProjectGuide,'paths'>,requested:string|null){
 if(requested==='registrar_cronogramas')return 'organizar_documentos';
 if(['calidad','aprobacion_autor'].includes(requested??'')&&guide.paths.some(p=>p.id==='diseno'&&p.designHandoff))return 'diseno';
 return requested;
}

/** Default entry follows the line; explicit process/map links remain available. */
export function projectEntryPath(guide:ProjectGuide,preparation:PreparacionProyecto):string|null {
 if(guide.mode!=='operate')return null;
 const main=guide.paths.find(p=>p.id===guide.currentPath);
 const welcome=guide.paths.find(p=>p.id==='preparacion_inicial');
 // La agenda sigue siendo editable después de Edición; eso no la convierte en el siguiente paso.
 const inPreparation=!main||main.id==='preparacion_inicial'||!!main.preparationTask||main.id==='edicion'&&!welcome?.historicalReadOnly;
 if(welcome?.state==='Completado'&&!welcome.historicalReadOnly&&inPreparation){
  const task=processMapStages(guide.paths).flatMap(s=>s.paths).find(p=>p.preparationTask&&!p.historicalReadOnly&&['Disponible','En curso'].includes(p.state));
  if(task)return task.id;
 }
 if(main?.id==='preparacion_inicial'&&main.state!=='Completado'){
  if(!preparation.recibidoEn||preparation.workspace?.status!=='READY'||preparation.workspace.contextChanged)return main.id;
  const next=processMapStages(guide.paths).flatMap(s=>s.paths).find(p=>p.preparationTask&&!p.historicalReadOnly&&p.state!=='Completado'&&p.state!=='No aplica');
  if(next)return next.id;
  const editing=guide.paths.find(p=>p.id==='edicion'&&p.state!=='Bloqueado'&&p.state!=='No aplica'&&p.state!=='Completado');
  return editing?.id??main.id;
 }
 // Editing remains on the main line, including waits for Editor/Author.
 if(main?.id==='edicion'&&main.state!=='Completado')return main.id;
 const open=guide.paths.filter(p=>!p.preparationTask&&p.id!=='preparacion_inicial'&&['Disponible','En curso','Esperando tercero'].includes(p.state));
 if(open.length>1)return null;
 return open[0]?.id??main?.id??null;
}
