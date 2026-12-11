import {useState} from 'react';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {apiFetch} from '../lib/api';
import {useMe} from '../auth/useAuth';
import {invalidarOperacion} from './operacionQueries';
import {DesignContactPicker} from './DesignContactPicker';
import {DesignFileUpload} from './DesignFileUpload';
import {LegacyDesignHandoffPanel} from './LegacyDesignHandoffPanel';
import {GuideStepLayout,guideStageCopy} from './GuideStepLayout';
import type {GuideStageContext} from './guideStageContext';
import {DESIGN_SOURCE_LABELS,DESIGN_DELIVERY_LABELS,type DesignHandoffView} from '../../../shared/designHandoff';
import './designHandoff.css';
import './editorialTracking.css';
export const designDecisionLabel=(status:string)=>({pending:'Esperando aprobación del Autor',approved:'Aprobado',changes_requested:'Aplicando feedback',cancelled:'Preparando nueva versión'}[status]??status);
function Person(){return <svg viewBox="0 0 64 72" aria-hidden="true"><circle cx="32" cy="21" r="14"/><path d="M8 68V57a24 24 0 0 1 48 0v11Z"/></svg>;}
export function DesignTracking({data:d}:{data:DesignHandoffView}){
 const approved=d.reviews?.cover?.status==='approved'&&d.reviews?.sample?.status==='approved',second=d.specialistContinued,complete=second?!!d.finalReview?.approved:approved;
 const feedback=Object.values(d.reviews??{}).some(v=>v.status==='changes_requested'),pending=Object.values(d.reviews??{}).some(v=>v.status==='pending');
 const authorChanges=d.authorReview?.number===d.manuscript?.number&&d.authorReview?.status==='changes_requested';
 const designerStatus=second?d.finalPackage?.received?'Paquete final entregado':d.finalPackage?.requested?'Preparando paquete final':complete?'Esperando solicitud de paquete final':authorChanges?'Esperando comentarios del Validador':d.stage==='manuscript_author'?'Esperando aprobación del Autor':d.manuscript?.status==='changes_requested'?`Aplicando comentarios de V${d.manuscript.number}`:d.manuscript?.number===0?'Esperando V0 con comentarios del Validador':d.manuscript?'Tripa entregada · esperando respuesta del Validador':'Esperando asignación y comentarios V0':approved?'Autor aprobó · listo para continuar':feedback?'Aplicando feedback del Autor':pending?'Archivos enviados al Autor':d.designerStarted?'Preparando los archivos':d.slack?.inviteStatus==='sent'?'Link enviado':'Envío del link pendiente';
 const people=[{role:'DISEÑADOR',name:d.designerName??'Diseño editorial',status:second&&d.tracking?d.tracking.designer:designerStatus},...(second?[{role:'VALIDADOR',name:d.validator?.name??'Por asignar',status:d.tracking?.validator??d.validator?.status??'Por asignar'}]:[]),{role:'AUTOR',name:d.authorName??'Autor',status:second&&d.tracking?d.tracking.author:second?d.authorReview?.status==='approved'?'Tripa aprobada':authorChanges?'Comentarios enviados al Validador':d.stage==='manuscript_author'?'Revisando tripa para aprobación':'Esperando la validación de la tripa':approved?'Cubierta y muestra aprobadas':pending?'Revisando archivos para aprobación':'Esperando para aprobación'}];
 return <section className="editorial-tracking" aria-label={second?'Seguimiento de Diseñador y Validador':'Seguimiento de Diseñador y Autor'}><h2>{complete?'Autor y Revisión Final listos':second?d.finalReview?.started?'Revisión Final en curso':'Validación y aprobación del Autor':'Autor y diseñador'}</h2><div className={'editorial-people'+(second?' dh-three-people':'')} aria-live="polite">{people.map(p=><article key={p.role} className={complete?'is-complete':''}><div className="editorial-person"><Person/></div><span>{p.role}</span><h3>{p.name}</h3><p>{p.status}</p></article>)}</div></section>;
}
export function DesignHandoffPanel({projectId,frame}:{projectId:string;frame?:{context:GuideStageContext;onBack:()=>void};onComplete?:()=>void}){
 const {data:user}=useMe(),cache=useQueryClient(),[busy,setBusy]=useState(false),[chooseAgain,setChooseAgain]=useState(false),[packageStep,setPackageStep]=useState(false);
 const base='/proyectos/'+projectId+'/design-handoff',query=useQuery({queryKey:['design-handoff',projectId],queryFn:()=>apiFetch<DesignHandoffView>(base),enabled:user?.rol==='especialista',refetchInterval:3000});
 const refresh=async()=>{await query.refetch();invalidarOperacion(cache,projectId);void cache.invalidateQueries({queryKey:['diseno']});void cache.invalidateQueries({queryKey:['validaciones']});};
 const action=useMutation({mutationFn:(path:string)=>apiFetch(base+'/'+path,{method:'POST',body:'{}'}),onSuccess:refresh});
 if(user?.rol!=='especialista')return null;
 if(query.isPending)return <p role="status">Consultando Diseño…</p>;
 if(query.error)return <div role="alert"><p>{query.error.message}</p><button className="pg-secondary" onClick={()=>query.refetch()}>Reintentar Diseño</button></div>;
 const d=query.data;if(d.issuedAt&&!d.stage&&!d.legacyPending)return <LegacyDesignHandoffPanel projectId={projectId}/>;
 const current=chooseAgain||!d.designerId?0:!d.issuedAt||d.slack?.inviteStatus==='not_sent'?1:2;
 const steps=['Elegir diseñador','Preparar archivos',d.finalReview?.approved?'Paquete final':d.specialistContinued?'Aprobación y Revisión Final':'Autor y diseñador'].map((label,i)=>({label,complete:i<current}));
 const readyToShare=d.ready&&!!d.designerId&&(['sample','manuscript','synopsis'] as const).every(s=>d.files[s]);
 const content=<section className="dh-panel" aria-label="Preparación y seguimiento de Diseño">
 {!frame&&<ol className="dh-setup-steps" aria-label="Pasos de Diseño">{steps.map((s,i)=><li key={s.label} aria-current={i===current?'step':undefined}>{s.complete?'✓':i+1} · {s.label}</li>)}</ol>}
 {!d.ready&&<div className="dh-note"><h3>Antes de pasar a Diseño</h3><ul>{d.requirements.map(r=><li key={r.label}>{r.satisfied?'✓':'○'} {r.label}</li>)}</ul></div>}
 {current===0?<><header><p className="pg-eyebrow">PASO 1 · EQUIPO DE DISEÑO</p><h2>Elige al diseñador de este libro</h2><p>Recibirá en Slack la invitación y los avisos del proyecto.</p></header><DesignContactPicker projectId={projectId} designerId={d.designerId} canAssign={d.ready} onSaved={async()=>{setChooseAgain(false);await refresh();}}/></>:current===1?<>
 <header><p className="pg-eyebrow">PASO 2 · MATERIAL PARA DISEÑAR</p><h2>Prepara los archivos de {d.designerName}</h2><p>Primero trabajará la cubierta y la muestra. La tripa completa y la sinopsis quedan reservadas para la fase con Validador.</p><button className="pg-secondary" disabled={busy||action.isPending} onClick={()=>setChooseAgain(true)}>Cambiar diseñador</button></header>
 <div className="dh-files">{(['sample','manuscript','synopsis'] as const).map(slot=><DesignFileUpload key={slot} label={DESIGN_SOURCE_LABELS[slot]} name={d.files[slot]?.name} disabled={!d.ready||busy||action.isPending} onBusy={setBusy} onSave={async body=>{await apiFetch(base+'/archivos/'+slot,{method:'POST',body:JSON.stringify(body)});await refresh();}}/>)}</div>
 <div className="dh-note"><p>Al continuar, PanHouse enviará la guía directamente al Slack de {d.designerName}.</p><button className="pg-primary" disabled={!readyToShare||busy||action.isPending||!d.slack?.configured} onClick={()=>action.mutate('enviar')}>{action.isPending?'Enviando por Slack…':'Enviar al diseñador por Slack →'}</button>{!d.slack?.configured&&<p>La conexión de Slack y el destino del diseñador deben estar configurados.</p>}</div>
 </>:<>
 <DesignTracking data={d}/>
 {d.slack?.inviteStatus==='pending'&&<div className="dh-note" role="status">El envío por Slack está pendiente. PanHouse lo reintentará automáticamente.</div>}
 <ul className="dh-documents">{(['cover','sample'] as const).map(s=><li key={s}><strong>{DESIGN_DELIVERY_LABELS[s]}</strong> · {d.reviews?.[s]?`V${d.reviews[s]!.number} · ${designDecisionLabel(d.reviews[s]!.status)}`:'Pendiente de entrega'}</li>)}</ul>
 {!d.specialistContinued&&<div className="dh-note"><p>{d.reviews?.cover?.status==='approved'&&d.reviews?.sample?.status==='approved'?'El Autor aprobó ambos archivos. Continúa para solicitar Validador a Jefatura.':'Podrás continuar cuando el Autor apruebe la cubierta y la muestra.'}</p><button className="pg-primary" disabled={d.reviews?.cover?.status!=='approved'||d.reviews?.sample?.status!=='approved'||action.isPending} onClick={()=>action.mutate('continuar')}>Continuar →</button></div>}
 {d.stage==='validator_request'&&<div className="dh-assignment"><h3>El siguiente paso necesita un Validador</h3><p>Envía la solicitud. Jefatura elegirá al Validador de este proyecto.</p><button className="pg-primary" disabled={action.isPending} onClick={()=>action.mutate('solicitar-validador')}>Solicitar Validador</button></div>}
 {d.stage==='validator_assignment'&&<div className="dh-assignment" role="status"><h3>Jefatura está asignando al Validador</h3><p>La asignación aparecerá aquí automáticamente.</p><button className="pg-primary" disabled>Esperando asignación</button></div>}
 {d.specialistContinued&&d.validator?.assigned&&<div className="dh-assignment" role="status"><h3>Se te asignó a {d.validator.name}</h3><p>{d.validator.status}. El Validador ya puede entrar a su guía.</p></div>}
 {d.manuscript&&<p role="status"><strong>{d.manuscript.name}</strong> · {d.validator?.status}</p>}
 <details><summary>Material preparado y entregas</summary><ul className="dh-documents">{[...Object.values(d.files),...Object.values(d.deliveries)].map(f=><li key={f.name}><a href={f.url} target="_blank" rel="noreferrer">{f.name} ↗</a></li>)}</ul></details>
 {d.stage==='package_ready'&&<div className="dh-note"><h3>El Autor y la Revisión Final están listos</h3>{packageStep?<><p>Solicita al diseñador el paquete final de las versiones aprobadas.</p><button className="pg-primary" disabled={action.isPending} onClick={()=>action.mutate('solicitar-paquete-final')}>{action.isPending?'Solicitando…':'Solicitar paquete final'}</button></>:<><p>Ya puedes continuar para solicitar el paquete final.</p><button className="pg-primary" onClick={()=>setPackageStep(true)}>Continuar →</button></>}</div>}
 {d.stage==='final_package'&&<div className="dh-note" role="status"><h3>En espera del diseñador</h3><p>Paquete final solicitado. El diseñador ya tiene la solicitud y las dos versiones aprobadas en su guía.</p></div>}
 {d.stage==='package_received'&&<div className="dh-note" role="status"><h3>Paquete final recibido</h3><p>{d.finalPackage?.name}</p>{d.finalPackage?.url&&<a className="pg-secondary" href={d.finalPackage.url} target="_blank" rel="noreferrer">Abrir paquete final ↗</a>}</div>}
 </>}{action.error&&<p role="alert" className="dh-error">{action.error.message}</p>}</section>;
 const context=frame?{...frame.context,person:current<2||frame.context.responsible==='Especialista'||frame.context.responsible==='Jefatura'?null:frame.context.responsible==='Autor'?d.authorName??null:frame.context.responsible==='Validador'?d.validator?.name??null:d.designerName??null,...(current<2?{label:current===0?'Preparar el equipo':'Preparar el material',summary:current===0?'Elige quién recibirá este proyecto por Slack.':'Guarda los documentos y envía la invitación al diseñador.',responsible:'Especialista',tone:'active' as const,dueAt:null}:{})}:undefined;
 return frame?<GuideStepLayout stage={guideStageCopy('diseno')} context={context} onBack={frame.onBack} steps={steps} current={current}>{content}</GuideStepLayout>:content;
}
