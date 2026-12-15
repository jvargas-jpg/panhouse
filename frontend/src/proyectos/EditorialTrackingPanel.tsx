import type {EditorialTracking} from '../../../shared/editorialAssets';
import './editorialTracking.css';
import {EditorialInteraction} from './EditorialInteraction';
type TrackingSummary=Pick<EditorialTracking,'editorName'|'authorName'|'editorStatus'|'authorStatus'|'complete'>;
export function EditorialTrackingPanel({tracking:t,canContinue,busy,onContinue,title,handoff=false}:{tracking:TrackingSummary;canContinue:boolean;busy:boolean;onContinue:()=>void;title?:string;handoff?:boolean}){
 const ready=t.complete&&canContinue;
 return <section className="editorial-tracking" aria-label="Seguimiento de Editor y Autor">
  <h2>{t.complete?'Edición completada':title??'El libro se construye entre los dos'}</h2>
  <EditorialInteraction interaction={t} handoff={handoff}/>
  <button type="button" className={'editorial-continue'+(ready?' is-ready':'')} disabled={!ready||busy} onClick={onContinue}>{busy?'Continuando…':'Continuar'}</button>
 </section>;
}
