import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ProjectCommandCenter } from '../../../shared/projectCommandCenter';
import { apiFetch } from '../lib/api';
import { invalidarOperacion } from './operacionQueries';
import { GuideStepLayout, GuideStepIcon as AssignmentIcon, guideStageCopy } from './GuideStepLayout';
import { guideStageContext } from './guideStageContext';

export function EditorAssignment({id,data,onContinue,onBack,backLabel='Volver al cronograma'}:{id:string;data:ProjectCommandCenter;onContinue:()=>void;onBack:()=>void;backLabel?:string}) {
 const cache=useQueryClient(),path=data.guide?.paths.find(p=>p.id==='edicion');
 const assigned=path?.requirements.some(r=>r.id==='editor'&&r.satisfied)??false;
 const resend=path?.action?.label==='Reenviar solicitud de Editor';
 const request=useMutation({mutationFn:()=>apiFetch('/proyectos/'+id+'/solicitar-editor',{method:'POST'}),onSuccess:()=>{invalidarOperacion(cache,id);void cache.invalidateQueries({queryKey:['notificaciones']});}});
 const waiting=!assigned&&!resend&&(path?.waitingFor==='Jefatura de Edición'||request.isSuccess);
 const phase=assigned?2:waiting?1:0;
 const name=path?.assignee??'Editor asignado al proyecto';
 const title=assigned?'Tu editor ya está asignado':waiting?'Jefatura de Edición está asignando':resend?'Completemos la solicitud':'El siguiente capítulo empieza con tu editor';
 const initials=name.split(' ').filter(Boolean).slice(0,2).map(word=>word[0]).join('');
 const timestamp=assigned?path?.assignedAt:path?.requestedAt;
 return <GuideStepLayout stage={guideStageCopy('edicion')} context={path?guideStageContext(path,data.guide!.mode):undefined} className={'editor-assignment ea-phase-'+phase} onBack={onBack} backLabel={backLabel} tracking="Seguimiento automático" showStateIcon={false} steps={['Solicitud','Asignación','Editor confirmado'].map((label,index)=>({label,complete:index<phase||assigned}))} current={phase}>
    <div className="ea-state" role="status" aria-live="polite" aria-atomic="true">
     <span className={'ea-status-icon'+(waiting?' is-waiting':'')}><AssignmentIcon done={assigned}/></span>
     <span className="ea-kicker">{assigned?'ASIGNACIÓN CONFIRMADA':waiting?'SOLICITUD RECIBIDA':'PREPARA EL EQUIPO'}</span>
     <h2>{title}</h2>
     <p>{assigned?'Todo listo para continuar con la coordinación editorial.':waiting?'Estamos esperando a que Jefatura de Edición confirme al editor de este proyecto. La asignación aparecerá aquí automáticamente.':resend?path?.instruction:'Envía la solicitud. Jefatura de Edición elegirá al editor según su disponibilidad y la carga del equipo.'}</p>
     {assigned?<div className="ea-person"><span className="ea-avatar" aria-hidden="true">{initials}</span><div><span>EDITOR ASIGNADO</span><strong>{name}</strong></div><span className="ea-person-check" aria-label="Asignación confirmada">✓</span></div>:waiting?<div className="ea-waiting"><span className="ea-dots" aria-hidden="true"><i/><i/><i/></span><div><strong>Jefatura de Edición</strong><span>Asignando editor</span></div></div>:<div className="ea-note"><AssignmentIcon/><span>La solicitud queda vinculada a este proyecto y se envía a Jefatura de Edición.</span></div>}
     {timestamp&&<p className="ea-date">{assigned?'Asignado':'Solicitado'} el {new Date(timestamp).toLocaleString('es-VE',{timeZone:'America/Caracas',dateStyle:'medium',timeStyle:'short'})}</p>}
    </div>
    {request.error&&<p className="ea-error" role="alert">{request.error.message}</p>}
    <footer className="ea-actions">{!assigned&&!waiting?<button type="button" className="ea-primary" disabled={request.isPending} onClick={()=>request.mutate()}>{request.isPending?'Enviando solicitud…':resend?'Reenviar solicitud de Editor':'Solicitar Editor'}<span aria-hidden="true">→</span></button>:<button type="button" className="ea-primary" disabled={!assigned} onClick={()=>{if(assigned)onContinue();}}>Continuar <span aria-hidden="true">→</span></button>}<p>{assigned?'Continúa cuando estés listo.':waiting?'Podrás continuar en cuanto se confirme la asignación.':'El próximo paso se habilita al confirmar al editor.'}</p></footer>
 </GuideStepLayout>;
}
