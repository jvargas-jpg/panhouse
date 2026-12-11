import type {DesignJourney} from './designHandoff.js';
type Round={id?:string;aprobado:boolean|null;revisadoEn:unknown;iniciadoEn?:unknown};
// The map, guide and people cards all describe the same saved handoff.
export function manuscriptJourneyState(j:DesignJourney,q:Round|undefined,assigned:boolean){
 const latest=j.manuscriptVersions?.at(-1),review=j.reviews.manuscript?.at(-1);
 const pendingAuthor=!!latest&&review?.versionId===latest.versionId&&review.status==='pending';
 const authorReturned=!!latest&&review?.versionId===latest.versionId&&review.status==='changes_requested';
 let stage:'manuscript'|'manuscript_author'|'author_feedback'|'final_review'|'package_ready'|'final_package'|'package_received'='manuscript';
 let waitingFor:string|null=assigned?'Validador':'Jefatura',currentStep=assigned?latest?.number===0?'Validador preparando V0 con comentarios':'Validador revisando la tripa':'Esperar asignación de Validador';
 let designer=latest?.number===0?'Esperando V0 con comentarios del Validador':'Tripa entregada · esperando respuesta del Validador';
 let validator=assigned?q?.iniciadoEn?'Validador revisando':latest?.number===0?'Preparando comentarios V0':'Esperando revisión del Validador':'Por asignar';
 let author=review?.status==='approved'?'Tripa aprobada':review?.status==='changes_requested'?'Comentarios enviados al Validador · esperando nueva versión validada':'Esperando la validación de la tripa';
 if(q?.revisadoEn&&q.aprobado===false){waitingFor='Diseñador externo';currentStep='Diseñador aplicando comentarios';designer=`Aplicando comentarios de V${latest?.number??0}`;validator='Comentarios enviados · esperando al diseñador';}
 if(q?.aprobado&&!j.finalReviewStartedAt){waitingFor='Autor';currentStep='Envío automático de la tripa validada al Autor';designer='Esperando aprobación del Autor';validator='Cambios confirmados por el Validador';author='Tripa validada · pendiente de aprobación';}
 if(pendingAuthor){stage='manuscript_author';waitingFor='Autor';currentStep='Tripa en aprobación del Autor';designer='Esperando aprobación del Autor';validator='Cambios confirmados · tripa enviada al Autor';author='Revisando tripa para aprobación';}
 if(authorReturned){stage='author_feedback';if(!q?.revisadoEn||q.aprobado){waitingFor='Validador';currentStep='Validador revisando comentarios del Autor';designer='Esperando comentarios del Autor revisados por el Validador';validator='Revisando comentarios del Autor';}else{currentStep='Diseñador aplicando comentarios revisados por el Validador';}}
 if(j.finalReviewStartedAt){stage='final_review';author='Tripa aprobada';currentStep=waitingFor==='Diseñador externo'?'Diseñador aplicando comentarios de Revisión Final':'Validador revisando · Revisión Final';}
 if(j.finalReviewApprovedAt){stage='package_ready';waitingFor=null;currentStep='Solicitar paquete final';designer='Esperando solicitud de paquete final';validator='Revisión Final aprobada';}
 if(j.finalPackageRequestedAt){stage='final_package';waitingFor='Diseñador externo';currentStep='En espera del diseñador · paquete final';designer='Preparando paquete final';}
 if(j.finalPackage){stage='package_received';waitingFor=null;currentStep='Paquete final recibido';designer='Paquete final entregado';}
 return {stage,waitingFor,currentStep,tracking:{designer,validator,author},complete:!!j.finalPackage,canRequestPackage:!!j.finalReviewApprovedAt&&!j.finalPackageRequestedAt};
}
