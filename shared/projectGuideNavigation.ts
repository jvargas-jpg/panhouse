import type {GuidePath} from './projectGuide.js';

type NavigationPath=Pick<GuidePath,'id'|'state'|'preparationTask'>;
const pending=(path:NavigationPath)=>!['Completado','No aplica'].includes(path.state);

/** Navigation follows the guide's production order; opening a wait or block does not bypass it. */
export function nextGuideProcess(paths:NavigationPath[],currentId:string):string|null {
 const index=paths.findIndex(path=>path.id===currentId);
 if(index<0)return null;
 const parallelId=currentId==='correccion'?'direccion_creativa':currentId==='direccion_creativa'?'correccion':null;
 const parallel=parallelId?paths.find(path=>path.id===parallelId):undefined;
 if(parallel&&pending(parallel))return parallel.id;
 const inPreparation=currentId==='preparacion_inicial'||!!paths[index]!.preparationTask;
 return paths.slice(index+1).find(path=>pending(path)&&(inPreparation||!path.preparationTask&&path.id!=='preparacion_inicial'))?.id??null;
}
