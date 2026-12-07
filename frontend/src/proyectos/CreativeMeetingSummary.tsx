import type {CreativeMeetingRecord} from '../../../shared/creativeMeeting';
import './creativeMeeting.css';
export function CreativeMeetingSummary({meeting}:{meeting:CreativeMeetingRecord|null|undefined}){
 if(!meeting)return null;
 const manual=meeting.files.filter(f=>f.kind==='brand_manual'),references=meeting.files.filter(f=>f.kind==='reference');
 return <section className="cm-summary" aria-label="Formulario de reunión creativa"><h3>Reunión creativa acordada</h3><dl>
  <div><dt>Fecha y hora · Caracas</dt><dd>{new Intl.DateTimeFormat('es-VE',{timeZone:'America/Caracas',dateStyle:'medium',timeStyle:'short'}).format(new Date(meeting.meetingAt))}</dd></div>
  <div><dt>Autor</dt><dd>{meeting.authorName}</dd></div><div><dt>Título del libro</dt><dd>{meeting.bookTitle}</dd></div><div><dt>Subtítulo</dt><dd>{meeting.subtitleMode==='custom'?meeting.subtitle:meeting.subtitleMode==='none'?'No lleva subtítulo':'Subtítulo por definir'}</dd></div>
  <div><dt>Manual de marca / identidad gráfica</dt><dd>{meeting.hasBrandManual?manual.length?'Sí · Recibido del Autor':'Sí · Pendiente de envío por el Autor':'No'}</dd></div>
  <div><dt>Redes sociales</dt><dd>{Object.entries(meeting.socialNetworks).map(([platform,value])=><p key={platform}>{platform}: {value}</p>)}{!Object.keys(meeting.socialNetworks).length&&'Sin redes registradas'}</dd></div>
 </dl><h4>Sinopsis del libro</h4><p className="cm-prose">{meeting.synopsis}</p><h4>Ejemplos del Autor</h4><p className="cm-prose">{meeting.examplesText||'Sin notas adicionales.'}</p>
 {references.length>0&&<ul className="cm-files">{references.map(f=><li key={f.id}><a href={f.url} target="_blank" rel="noreferrer">Descargar {f.name} ↗</a><small>{Math.ceil(f.size/1024)} KB</small></li>)}</ul>}
 {manual.length>0&&<><h4>Manual de marca enviado por el Autor</h4><ul className="cm-files">{manual.map(f=><li key={f.id}><a href={f.url} target="_blank" rel="noreferrer">Descargar {f.name} ↗</a></li>)}</ul></>}
 </section>;
}
