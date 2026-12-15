import { PreparationFiles, PreparationFilesSummary } from './PreparationFiles';
import { EditorAssignment } from './EditorAssignment';
import { GuideStepLayout, guideStageCopy } from './GuideStepLayout';
import { finalPackageContext, guideActionTip, guideStageContext } from './guideStageContext';
import { INITIAL_PREPARATION_DOCUMENTS } from '../../../shared/preparationDocuments';
import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import type { ProjectCommandCenter } from '../../../shared/projectCommandCenter';
import type { PreparacionProyecto } from '../../../shared/operacionEspecialista';
import type { GuidePath, GuideRequirement, GuideStep } from '../../../shared/projectGuide';
import type { ReunionExtraccion } from '../../../shared/extraccion';
import { apiFetch } from '../lib/api';
import { CommandCenterProceso } from './CommandCenterProceso';
import { ValidationManagement } from '../validaciones/ValidationManagement';
import { ProjectWorkspaceCard } from './ProjectWorkspaceCard';
import { useProjectWorkspace } from './useProjectWorkspace';
import type { ProjectWorkspaceSummary } from '../../../shared/projectWorkspace';
import { invalidarOperacion } from './operacionQueries';
import { AuthorWorkflowPanel } from '../portalAutor/AuthorWorkflowPanel';
import './projectGuide.css';
import './operationExperience.css';
import { operationalDate } from './OperationHomePage';
import { registrarBriefAutor, registrarConceptoAutor } from './direccionCreativaApi';
import {CreativeMeetingRequestForm} from './CreativeMeetingRequestForm';
import {CorrectionContractPanel} from './CorrectionContractPanel';
import { CorrectionGuideStep } from './SeccionCorreccionOperativa';
import { fetchDecision, responderInfoDecision } from '../jefatura/decisionesApi';
import { ChapterProgress, ProjectProgress, progressFor } from './ProjectProgress';
import { ProjectProcessMap } from './ProjectProcessMap';
import { StageTiming, ProjectPlanningSummary } from './ProjectPlanning';
import { canonicalGuideProcess, projectEntryPath } from './projectGuideNavigation';
import { ProjectBookCover } from './ProjectBookCover';
import {EditorialTrackingPanel} from './EditorialTrackingPanel';
import {initialEditorialInteraction} from './EditorialInteraction';
import {DesignHandoffPanel} from './DesignHandoffPanel';
import './projectGuideClean.css';

export function Requirements({ items }: { items: GuideRequirement[] }) {
 return <ul className="pg-requirements">{items.map(r => <li key={r.id} className={r.satisfied ? 'pg-done' : ''}><span aria-hidden="true">{r.satisfied ? '✓' : '○'}</span>{r.label}</li>)}</ul>;
}
function PreparationStep({ id, data, step }: { id: string; data: ProjectCommandCenter; step: GuideStep }) {
 const p = data.preparacion, cache = useQueryClient();
 const [values, setValues] = useState<Record<string, string | boolean | null | string[]>>({});
 const save = useMutation({ mutationFn: () => apiFetch('/proyectos/'+id+'/preparacion-inicial', { method: 'PATCH', body: JSON.stringify(values) }), onSuccess: () => { setValues({}); invalidarOperacion(cache,id); void cache.invalidateQueries({ queryKey: ['proyecto',id] }); } });
 const check = (key: 'recibidoEn'|'expedienteRevisadoEn'|'primerContactoEn', label: string) => <label><input type="checkbox" checked={key in values ? !!values[key] : !!p[key]} onChange={e=>setValues(v=>({...v,[key]: e.target.checked ? new Date().toISOString() : null}))}/>{label}</label>;
 const requiereExtraccion = step.requirements.some(r => r.id === 'estructuraPreliminaresUrl');
 return <form className="pg-form" onSubmit={e=>{e.preventDefault();save.mutate();}}>
  {step.id==='recepcion' && <>{check('recibidoEn','Proyecto recibido')}{check('expedienteRevisadoEn','Expediente revisado')}</>}
  {step.id==='contacto' && <>{check('primerContactoEn','Primer contacto realizado')}{p.primerContactoDueAt && <p>Plazo: {new Date(p.primerContactoDueAt).toLocaleString('es-VE')}</p>}</>}
  {step.id==='reunion' && <><label>Fecha y hora de la reunión (Caracas)<input type="datetime-local" required defaultValue={p.reunionOperativaFecha ? new Date(new Date(p.reunionOperativaFecha).getTime()-4*3600000).toISOString().slice(0,16) : ''} onChange={e=>setValues(v=>({...v,reunionOperativaFecha:e.target.value ? new Date(e.target.value+'-04:00').toISOString() : null}))}/></label><label><input type="checkbox" checked={!!(values.reunionOperativaRealizada ?? p.reunionOperativaRealizada)} onChange={e=>setValues(v=>({...v,reunionOperativaRealizada:e.target.checked}))}/>Reunión operativa realizada</label></>}
  {step.id==='documentos' && <><ProjectWorkspaceCard id={id} editable initial={p.workspace}/>{(['minutaUrl','cronogramaUrl','grabacionUrl','transcripcionUrl'] as const).map((key,i)=><label key={key}>{['Minuta operativa','Cronograma','Grabación','Transcripción'][i]}<input type="url" placeholder="https://…" value={String(values[key] ?? p[key] ?? '')} onChange={e=>setValues(v=>({...v,[key]:e.target.value || null}))}/></label>)}
   {requiereExtraccion && (['estructuraPreliminaresUrl','solicitudInformacionAutorUrl'] as const).map((key,i)=><label key={key}>{['Estructura de preliminares','Solicitud de información para "Sobre el autor"'][i]}<input type="url" placeholder="https://…" value={String(values[key] ?? p[key] ?? '')} onChange={e=>setValues(v=>({...v,[key]:e.target.value || null}))}/></label>)}
  </>}
  <button className="pg-primary" disabled={save.isPending || !Object.keys(values).length}>{save.isPending ? 'Guardando…' : 'Guardar y seguir'}</button>
  {save.error && <p role="alert">{save.error.message}</p>}
 </form>;
}
function EditorialTitles({ id, data }: { id: string; data: ProjectCommandCenter }) {
 const cache=useQueryClient(),[title,setTitle]=useState(data.datosEditoriales.titulo??''),[subtitle,setSubtitle]=useState(data.datosEditoriales.subtitulo??'');
 const locked=data.procesos.some(p=>['direccion_creativa','diseno','calidad','validacion_cubierta'].includes(p.tipo)&&p.trabajos.length);
 const save=useMutation({mutationFn:()=>apiFetch('/proyectos/'+id+'/datos-editoriales',{method:'PATCH',body:JSON.stringify({titulo:title.trim()||null,subtitulo:subtitle.trim()||null})}),onSuccess:()=>{void cache.invalidateQueries({queryKey:['proyecto',id]});}});
 if(data.datosEditoriales.authorSuppliesTitle)return <div className="pg-native"><h3>Título proporcionado por el Autor</h3><p>{data.datosEditoriales.titulo??'El Autor debe entregar el título definitivo junto con su tripa desde el portal.'}</p>{data.datosEditoriales.subtitulo&&<p>{data.datosEditoriales.subtitulo}</p>}</div>;
 return <details className="pg-native" open={!title || !subtitle}><summary>Título y subtítulo definitivos</summary>{locked || !data.guide?.editable ? <><p>{data.datosEditoriales.titulo??'Título pendiente'} · {data.datosEditoriales.subtitulo??'Subtítulo pendiente'}</p>{locked&&<p className="pg-warning">Este cambio puede afectar procesos posteriores. Los títulos son de solo lectura desde el inicio de Creativa o Diseño.</p>}</> : <form className="pg-form" onSubmit={e=>{e.preventDefault();save.mutate();}}><p>Registra los títulos acordados con el Autor para habilitar la reunión creativa.</p><label>Título definitivo<input required maxLength={300} value={title} onChange={e=>setTitle(e.target.value)}/></label><label>Subtítulo definitivo<input required maxLength={300} value={subtitle} onChange={e=>setSubtitle(e.target.value)}/></label><button className="pg-primary" disabled={save.isPending}>Guardar títulos</button>{save.error&&<p role="alert">{save.error.message}</p>}{save.isSuccess&&<p role="status">Títulos registrados en el proyecto.</p>}</form>}</details>;
}
function AuthorHandoff({id,path,onSaved}:{id:string;path:GuidePath;onSaved:()=>void}) {
 const [date,setDate]=useState('');
 const action=path.action!;
 const save=useMutation({mutationFn:()=>action.kind==='chapter_author'?apiFetch('/capitulos/'+id+'/'+action.chapter+'/autor',{method:'PATCH',body:JSON.stringify({fechaEnvioAutor:date})}):action.kind==='brief_author'?registrarBriefAutor(action.targetId!,{fechaBriefEnviadoAutor:date}):registrarConceptoAutor(action.targetId!,{fechaEnviadaAutor:date}),onSuccess:onSaved});
 return <form className="pg-form" onSubmit={e=>{e.preventDefault();save.mutate();}}><p>Comparte el documento con el Autor y registra la fecha del envío para iniciar el seguimiento de su respuesta.</p><label>Fecha de envío al Autor<input required type="date" value={date} onChange={e=>setDate(e.target.value)}/></label><button className="pg-primary" disabled={!date||save.isPending}>{save.isPending?'Guardando…':'Guardar y seguir'}</button>{save.error&&<p role="alert">{save.error.message}</p>}</form>;
}
function DecisionResponse({id,onSaved}:{id:string;onSaved:()=>void}) {
 const [message,setMessage]=useState('');
 const query=useQuery({queryKey:['decisiones','detalle',id],queryFn:()=>fetchDecision(id)});
 const save=useMutation({mutationFn:()=>responderInfoDecision(id,message.trim(),query.data?.version),onSuccess:onSaved});
 return <form className="pg-form" onSubmit={e=>{e.preventDefault();save.mutate();}}><label>Información para Jefatura<textarea required maxLength={2000} value={message} onChange={e=>setMessage(e.target.value)}/></label><button className="pg-primary" disabled={!message.trim()||!query.data||save.isPending}>Guardar y reenviar a Jefatura</button>{(query.error||save.error)&&<p role="alert">{query.error?.message??save.error?.message}</p>}</form>;
}
// La bienvenida prepara el espacio documental. Contacto, cronogramas y
// documentos se abren de forma independiente desde el recorrido.
function WizardCarpetas({ id, initialRequested, onContinue }: { id: string; initialRequested: boolean; onContinue: () => void }) {
 // "requested" exige el clic real del Especialista: aunque el espacio ya
 // esté listo (p. ej. creación automática previa), no se salta directo a
 // "Carpetas creadas" sin que la persona haya presionado el botón. Al
 // volver a entrar con una solicitud ya en curso (PENDING/PROVISIONING/
 // ERROR), initialRequested llega en true para reflejar ese estado real
 // en vez de mostrar "Crear carpetas" como si nada hubiera pasado.
 const [requested, setRequested] = useState(initialRequested);
 const cache = useQueryClient();
 const workspace = useProjectWorkspace(id);
 const recovery = useMutation({
  mutationFn: () => apiFetch<ProjectWorkspaceSummary>('/proyectos/'+id+'/workspace/retry', { method: 'POST', body: '{}' }),
  onSuccess: result => { cache.setQueryData(workspace.queryKey, result); invalidarOperacion(cache, id); },
  onError: () => { void cache.invalidateQueries({ queryKey: workspace.queryKey }); invalidarOperacion(cache, id); },
 });
 const w = workspace.data;
 const pending = requested && (recovery.isPending || !!w && ['PENDING','PROVISIONING'].includes(w.status));
 const ready = requested && !!w && w.status === 'READY' && !w.contextChanged;
 const falló = requested && !pending && !ready && (recovery.isError || w?.status === 'ERROR');
 return <div className="pg-wizard">
  <div className="pg-wizard-card">
   <h2>{ready ? 'Carpetas creadas' : 'Crea las carpetas del proyecto'}</h2>
   {ready
    ? <>
       <p className="pg-wizard-status"><span aria-hidden="true">✓</span>Tus carpetas se crearon correctamente.</p>
       {w.rootFolderUrl && <p>Las encuentras en el siguiente enlace: <a href={w.rootFolderUrl} target="_blank" rel="noopener noreferrer">Abrir carpetas en Drive ↗</a></p>}
      </>
    : <p>Genera la estructura de carpetas en Google Drive para comenzar a organizar los archivos.</p>}
   <div className="guide-action-zone">
    {!ready && <button type="button" className="pg-primary pg-wizard-cta" disabled={pending} onClick={()=>{setRequested(true);recovery.mutate();}}>{pending ? 'Creando carpetas…' : falló ? 'Reintentar crear carpetas' : 'Crear carpetas'}<span aria-hidden="true">→</span></button>}
    {ready && <button type="button" className="pg-primary pg-wizard-cta pg-wizard-done" onClick={onContinue}>Continuar →</button>}
   </div>
   {(recovery.isError || falló) && <p role="alert">{recovery.error?.message ?? 'No se pudieron crear las carpetas. Intenta de nuevo.'}</p>}
  </div>
 </div>;
}
function cuentaRegresiva(ms: number) {
 const total = Math.max(0, Math.round(ms / 1000));
 const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
 return [h, m, s].map(n => String(n).padStart(2, '0')).join(':');
}
// Datos de contacto registrados por Comercial al alta del autor (autores.email/telefono) —
// ya expuestos al Especialista vía ResumenFichaViva.authors, no se inventa un campo nuevo.
export function WizardContacto({ id, data, onContinue }: { id: string; data: ProjectCommandCenter; onContinue: () => void }) {
 const cache = useQueryClient();
 const p = data.preparacion;
 const [meetUrl,setMeetUrl] = useState(p.reunionOperativaMeetUrl??'');
 const [confirmed,setConfirmed] = useState<Partial<PreparacionProyecto>>({});
 const stoppedAt=confirmed.primerContactoEn??p.primerContactoEn;
 const sentAt=confirmed.reunionOperativaEnviadaEn??p.reunionOperativaEnviadaEn;
 const sentUrl=confirmed.reunionOperativaMeetUrl??p.reunionOperativaMeetUrl;
 const parado=!!stoppedAt;
 const [now, setNow] = useState(() => Date.now());
 useEffect(() => { if(parado)return;const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [parado]);
 const refresh=()=>{invalidarOperacion(cache,id);void cache.invalidateQueries({queryKey:['proyecto',id]});};
 const send=useMutation({
  mutationFn:()=>apiFetch<{preparacion:PreparacionProyecto}>('/proyectos/'+id+'/primer-contacto/enviar',{method:'POST',body:JSON.stringify({meetUrl:meetUrl.trim()})}),
  onSuccess:result=>{setConfirmed(result.preparacion);refresh();},
 });
 const stop = useMutation({
  mutationFn: () => apiFetch<{preparacion:PreparacionProyecto}>('/proyectos/'+id+'/primer-contacto/parar', { method: 'POST', body: '{}' }),
  onSuccess: result => { setConfirmed(result.preparacion);refresh(); },
 });
 const due = p.primerContactoDueAt ? new Date(p.primerContactoDueAt).getTime() : null;
 // Al vencer, el reloj no se detiene en "00:00:00": sigue corriendo pero en
 // reversa (cuenta el tiempo de atraso acumulado) para que el atraso real
 // quede a la vista en vez de desaparecer detrás de un "vencido" estático.
 const vencido = !parado && due !== null && due - now <= 0;
 return <div className="pg-wizard pg-contact-wizard">
  <div className="pg-wizard-card">
   <p className="pg-eyebrow">Proceso independiente</p>
   <h2>{parado ? 'Primer contacto completado' : vencido ? 'El plazo de 24 horas venció' : 'Tienes 24 horas para contactar al Autor'}</h2>
   {!parado && due !== null && <p className={'pg-wizard-timer'+(vencido?' pg-wizard-timer-late':'')}>{vencido?'+':''}{cuentaRegresiva(vencido?now-due:due-now)}</p>}
   {data.ficha.authors.length>0 && <div className="pg-wizard-contact">
    {data.ficha.authors.map(a => <p key={a.id}><strong>{a.name}</strong>{a.telefono ? ' · Tel: '+a.telefono : ''}{a.email?.length ? ' · '+a.email.join(', ') : ''}{!a.telefono && !a.email?.length ? ' · Comercial no registró teléfono ni correo' : ''}</p>)}
   </div>}
   {!parado ? <>
      <form className="pg-contact-form" onSubmit={e=>{e.preventDefault();send.mutate();}}>
       <label htmlFor={'meet-inicial-'+id}>Enlace de Google Meet</label>
       <div className="pg-contact-send"><input id={'meet-inicial-'+id} type="url" required maxLength={2000} placeholder="https://meet.google.com/abc-defg-hij" value={meetUrl} disabled={send.isPending||stop.isPending} onChange={e=>{setMeetUrl(e.target.value);send.reset();}}/><button className="pg-primary" disabled={!meetUrl.trim()||send.isPending||stop.isPending||!!sentAt&&meetUrl.trim()===sentUrl}>{send.isPending?'Enviando…':'Enviar'}</button></div>
       <p className="pg-contact-help">El autor recibirá la invitación y podrá entrar a Meet desde su portal.</p>
      </form>
      {sentAt&&sentUrl&&<div className="pg-contact-invitation" role="status"><strong>✓ Invitación enviada al autor</strong><a href={sentUrl} target="_blank" rel="noopener noreferrer">Abrir reunión en Meet ↗</a></div>}
      <div className="pg-contact-finish"><p>Cuando finalice la reunión operativa inicial, pulsa «Parar» para detener el reloj y marcarla como realizada.</p><button type="button" className="pg-primary pg-wizard-cta" disabled={!sentAt||stop.isPending||send.isPending} onClick={()=>stop.mutate()}>{stop.isPending?'Deteniendo…':'Parar'}</button></div>
     </> : <>
       <p className="pg-wizard-status"><span aria-hidden="true">✓</span>Reloj detenido. Reunión operativa inicial realizada.</p>
       <p className="pg-contact-help">El autor ya no verá esta reunión como pendiente.</p>
       {stoppedAt&&<p className="pg-contact-help">Registrado el {new Date(stoppedAt).toLocaleString('es-VE',{timeZone:'America/Caracas'})}</p>}
       <button type="button" className="pg-primary pg-wizard-cta pg-wizard-done" disabled={!p.primerContactoEn} onClick={onContinue}>Continuar →</button>
      </>}
   {(send.error||stop.error) && <p role="alert">{send.error?.message??stop.error?.message}</p>}
  </div>
 </div>;
}
function WizardDocumentos({ id, data, onContinue, showContinue=true }: { id: string; data: ProjectCommandCenter; requiereExtraccion?: boolean; onContinue: () => void;kind?:'documents'|'schedules';showContinue?:boolean }) {
 const cache=useQueryClient();
 const complete=INITIAL_PREPARATION_DOCUMENTS.every(document=>data.preparacion[document.field]);
 const refresh=()=>{invalidarOperacion(cache,id);void cache.invalidateQueries({queryKey:['proyecto',id]});};
 return <div className="pg-wizard"><div className="pg-wizard-card pg-wizard-card-wide">
  <p className="pg-eyebrow">Preparación del proyecto</p><h2>Archivos iniciales del proyecto</h2>
  <PreparationFiles id={id} preparation={data.preparacion} onSaved={refresh}/>
  {showContinue&&<button type="button" className="pg-primary pg-wizard-cta" disabled={!complete} onClick={onContinue}>Continuar →</button>}
 </div></div>;
}
function formatFechaHora(iso: string) {
 const d = new Date(iso);
 return {
  fecha: new Intl.DateTimeFormat('es-VE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Caracas' }).format(d),
  hora: new Intl.DateTimeFormat('es-VE', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Caracas' }).format(d),
 };
}
// El Editor NO se guarda por sesión — se deriva de quien esté asignado al
// proyecto en Edición (path 'edicion'.assignee), un único editor por
// proyecto. Antes de esa asignación, todas las sesiones dicen "Sin asignar".
function fechaHoraCaracasInput(fecha: string | null) {
 return fecha ? new Date(new Date(fecha).getTime()-4*3600000).toISOString().slice(0,16) : '';
}
function ScheduledExtractionSession({id, sesion, editor,editable=true,canDelete=false}:{id:string;sesion:ReunionExtraccion;editor:string|null;editable?:boolean;canDelete?:boolean}) {
 const cache=useQueryClient();
 const [editando,setEditando]=useState(false);
 const [fechaHora,setFechaHora]=useState(()=>fechaHoraCaracasInput(sesion.fechaHora));
 const [duracion,setDuracion]=useState(()=>String(sesion.duracionMinutos??90));
 const borrar=useMutation({
  mutationFn:()=>apiFetch('/proyectos/'+id+'/extraccion/'+sesion.id,{method:'DELETE'}),
  onSuccess:()=>{
   cache.setQueryData<{reuniones:ReunionExtraccion[]}>(['extraccion',id],prev=>prev?{...prev,reuniones:prev.reuniones.filter(s=>s.id!==sesion.id)}:prev);
   void cache.invalidateQueries({queryKey:['extraccion',id]});invalidarOperacion(cache,id);
  },
 });
 const guardar=useMutation({
  mutationFn:()=>apiFetch<{reunion:ReunionExtraccion}>('/proyectos/'+id+'/extraccion/'+sesion.id,{method:'PATCH',body:JSON.stringify({fechaHora:new Date(fechaHora+'-04:00').toISOString(),duracionMinutos:Number(duracion)})}),
  onSuccess:result=>{
   cache.setQueryData<{reuniones:ReunionExtraccion[]}>(['extraccion',id],prev=>prev?{reuniones:prev.reuniones.map(s=>s.id===result.reunion.id?result.reunion:s)}:prev);
   setEditando(false);void cache.invalidateQueries({queryKey:['extraccion',id]});invalidarOperacion(cache,id);
  },
 });
 return <li className="pg-schedule-item">
  <strong>{sesion.tipo==='estructura'?'Reunión de estructura':'Extracción '+sesion.numero}</strong>
  {editando ? <form className="pg-form" onSubmit={e=>{e.preventDefault();guardar.mutate();}}>
   <label>Fecha y hora · Caracas<input type="datetime-local" required value={fechaHora} onChange={e=>setFechaHora(e.target.value)}/></label>
   <label>Duración (minutos)<input type="number" required min="1" max="600" value={duracion} onChange={e=>setDuracion(e.target.value)}/></label>
   <div className="pg-wizard-actions"><button type="submit" className="pg-primary" disabled={guardar.isPending}>{guardar.isPending?'Guardando…':'Guardar cambios'}</button><button type="button" className="pg-secondary" disabled={guardar.isPending} onClick={()=>setEditando(false)}>Cancelar</button></div>
   {guardar.error&&<p role="alert">{guardar.error.message}</p>}
  </form> : <>
   <span>Fecha: {sesion.fechaHora ? formatFechaHora(sesion.fechaHora).fecha : '—'} · Hora: {sesion.fechaHora ? formatFechaHora(sesion.fechaHora).hora : '—'}{sesion.duracionMinutos ? ' · Duración: '+sesion.duracionMinutos+' min' : ''}</span>
   <span>Editor: {editor ?? 'Sin asignar aún'} · Estado: {sesion.realizada ? 'Realizada' : 'Programada'}</span>
   {!sesion.realizada&&editable&&<div className="pg-wizard-actions">
    <button type="button" className="pg-secondary" disabled={borrar.isPending} aria-label={sesion.tipo==='estructura'?'Editar reunión de estructura':'Editar reunión '+sesion.numero} onClick={()=>{setFechaHora(fechaHoraCaracasInput(sesion.fechaHora));setDuracion(String(sesion.duracionMinutos??90));guardar.reset();setEditando(true);}}>Editar fecha y hora</button>
    <button type="button" className="pg-secondary" disabled={!canDelete||borrar.isPending} title={!canDelete?'Debe quedar al menos una sesión de capítulos':undefined} aria-label={sesion.tipo==='estructura'?'Borrar reunión de estructura':'Borrar sesión '+sesion.numero} onClick={()=>borrar.mutate()}>{borrar.isPending?'Borrando…':'Borrar sesión'}</button>
   </div>}
  </>}
  {borrar.error&&<p role="alert">{borrar.error.message}</p>}
 </li>;
}
export function WizardCronograma({ id, data, onContinue,readOnly=false,notice }: { id: string; data: ProjectCommandCenter; onContinue: () => void;readOnly?:boolean;notice?:string|null }) {
 const cache = useQueryClient();
 const query = useQuery({ queryKey: ['extraccion', id], queryFn: () => apiFetch<{ reuniones: ReunionExtraccion[] }>('/proyectos/'+id+'/extraccion') });
 const edicion = data.guide?.paths.find(p => p.id === 'edicion');
 const editor = edicion?.assignee ?? null;
 const [filas, setFilas] = useState<{ fechaHora: string; duracion: string }[]>([{ fechaHora: '', duracion: '90' }]);
 const [agregarEstructura,setAgregarEstructura]=useState(false);
 const [estructura,setEstructura]=useState({fechaHora:'',duracion:'60'});
 const programar = useMutation({
  mutationFn: () => apiFetch('/proyectos/'+id+'/extraccion', { method: 'POST', body: JSON.stringify({ sesiones: filas.filter(f => f.fechaHora).map(f => ({ fechaHora: new Date(f.fechaHora+'-04:00').toISOString(), duracionMinutos: Number(f.duracion) })), ...(agregarEstructura?{reunionEstructura:{fechaHora:new Date(estructura.fechaHora+'-04:00').toISOString(),duracionMinutos:Number(estructura.duracion)}}:{}) }) }),
  onSuccess: async () => { setFilas([{ fechaHora: '', duracion: '90' }]); setAgregarEstructura(false); setEstructura({fechaHora:'',duracion:'60'}); invalidarOperacion(cache, id); void cache.invalidateQueries({ queryKey: ['proyecto', id] }); await cache.invalidateQueries({ queryKey: ['extraccion', id] }); },
 });
 const sesiones = query.data?.reuniones ?? [];
 const tieneEstructura=sesiones.some(s=>s.tipo==='estructura');
 const cantidadCapitulos=sesiones.filter(s=>s.tipo!=='estructura').length;
 const siguienteCapitulo=sesiones.filter(s=>s.tipo!=='estructura').reduce((max,s)=>Math.max(max,s.numero),0)+1;
 const hayCambios=filas.some(f=>f.fechaHora)||agregarEstructura;
 return <div className="pg-wizard">
  <div className="pg-wizard-card pg-wizard-card-wide">
   <p className="pg-eyebrow">Sesiones de extracción</p>
   <h2>Cronograma de extracciones</h2>
   <p>Registra las sesiones según la disponibilidad que te dio el Autor.</p>
   {notice&&<p className="pg-warning">{notice}</p>}
   {query.isPending&&<p role="status">Cargando sesiones…</p>}
   {query.error&&<p role="alert">{query.error.message}</p>}
   {sesiones.length > 0 && <ul className="pg-schedule-list">{sesiones.map(s => <ScheduledExtractionSession key={s.id} id={id} sesion={s} editor={editor} editable={!readOnly} canDelete={s.tipo==='estructura'||cantidadCapitulos>1}/>)}</ul>}
   {!readOnly&&<p>Debe quedar al menos una sesión de capítulos. La reunión de estructura es opcional.</p>}
   {!readOnly&&query.data&&<form className="pg-schedule-form" onSubmit={e=>{e.preventDefault();programar.mutate();}}>
   {!tieneEstructura&&<section className="pg-structure-meeting" aria-labelledby={'estructura-heading-'+id}>
    <h3 id={'estructura-heading-'+id}>¿Quieres agregar una reunión de estructura?</h3>
    <p>Si el Autor necesita ayuda para organizar su libro, programa una reunión extra con el Editor para definir la estructura. Luego puedes programar las reuniones de los capítulos.</p>
    <label className="pg-structure-choice"><input type="checkbox" checked={agregarEstructura} disabled={programar.isPending} onChange={e=>setAgregarEstructura(e.target.checked)}/>Sí, agregar una reunión de estructura</label>
    {agregarEstructura&&<div className="pg-upload-slot">
     <label>Fecha y hora de estructura · Caracas<input type="datetime-local" required disabled={programar.isPending} value={estructura.fechaHora} onChange={e=>setEstructura(v=>({...v,fechaHora:e.target.value}))}/></label>
     <label>Duración de estructura (minutos)<input type="number" required min="1" max="600" disabled={programar.isPending} value={estructura.duracion} onChange={e=>setEstructura(v=>({...v,duracion:e.target.value}))}/></label>
    </div>}
   </section>}
   <div className="pg-upload-list">{filas.map((f, i) => <div key={i} className="pg-upload-slot">
    <p className="pg-upload-label">Sesión {siguienteCapitulo+i}</p>
    <label>Fecha y hora · Caracas<input type="datetime-local" required={cantidadCapitulos===0&&i===0} disabled={programar.isPending} value={f.fechaHora} onChange={e=>setFilas(v=>v.map((x,j)=>j===i?{...x,fechaHora:e.target.value}:x))}/></label>
    <label>Duración (minutos)<input type="number" required min="1" max="600" disabled={programar.isPending} value={f.duracion} onChange={e=>setFilas(v=>v.map((x,j)=>j===i?{...x,duracion:e.target.value}:x))}/></label>
    {filas.length>1&&<button type="button" className="pg-secondary" disabled={programar.isPending} onClick={()=>setFilas(v=>v.filter((_,j)=>j!==i))}>Quitar sesión sin guardar</button>}
   </div>)}</div>
   <div className="pg-wizard-actions">
    <button type="button" className="pg-secondary" disabled={programar.isPending||filas.length>=10} onClick={()=>setFilas(v=>[...v,{fechaHora:'',duracion:'90'}])}>Añadir otra sesión</button>
    <button type="submit" className="pg-primary" disabled={programar.isPending || !hayCambios || agregarEstructura&&!estructura.fechaHora || cantidadCapitulos===0&&!filas.some(f=>f.fechaHora)}>{programar.isPending ? 'Guardando…' : 'Programar sesiones'}</button>
   </div>
   </form>}
   {programar.error && <p role="alert">{programar.error.message}</p>}
   {!readOnly&&hayCambios&&sesiones.length>0&&<p role="status">Guarda las nuevas sesiones antes de continuar.</p>}
   {sesiones.length > 0 && <button type="button" className="pg-primary pg-wizard-cta pg-wizard-done" disabled={cantidadCapitulos===0||programar.isPending||!readOnly&&hayCambios} onClick={onContinue}>Continuar →</button>}
  </div>
 </div>;
}
export function WizardSolicitarEditor({id,data,onContinue,onBack}:{id:string;data:ProjectCommandCenter;onContinue:()=>void;onBack:()=>void}) {
 return <EditorAssignment id={id} data={data} onContinue={onContinue} onBack={onBack}/>;
}
export function PreparacionWizard({ id, data, title, onContinue }: { id: string; data: ProjectCommandCenter; title: string; onContinue: () => void }) {
 const cache=useQueryClient();
 const ws=data.preparacion.workspace;
 const requested=!!ws&&ws.status!=='NOT_CONFIGURED';
 const [started,setStarted]=useState(!!data.preparacion.recibidoEn||!!data.preparacion.primerContactoEn);
 const start=useMutation({mutationFn:()=>apiFetch('/proyectos/'+id+'/preparacion-inicial',{method:'PATCH',body:JSON.stringify({recibidoEn:new Date().toISOString()})}),onSuccess:()=>{setStarted(true);invalidarOperacion(cache,id);}});
 if(!started)return <div className="pg-wizard" aria-label={'Preparación de '+title}><div className="pg-wizard-card"><h2>Prepara el espacio de trabajo</h2><p>Comienza para crear las carpetas del proyecto en Google Drive.</p><div className="guide-action-zone"><button type="button" className="pg-primary pg-wizard-cta" disabled={start.isPending} onClick={()=>start.mutate()}>{start.isPending?'Comenzando…':'Comencemos →'}</button></div>{start.error&&<p role="alert">{start.error.message}</p>}</div></div>;
 return <WizardCarpetas id={id} initialRequested={requested} onContinue={onContinue}/>;
}
function PreparationTaskDetail({id,data,path,onBack,onContinue}:{id:string;data:ProjectCommandCenter;path:GuidePath;onBack:()=>void;onContinue:()=>void}) {
 const requiresExtraction=!!data.guide?.paths.find(p=>p.id==='preparacion_inicial')?.steps.some(s=>s.id==='reuniones_extraccion');
 const readOnly=!path.canOperate;
 const steps=path.preparationTask==='contact'?[
  {label:'Primer contacto',complete:!!data.preparacion.reunionOperativaEnviadaEn},
  {label:'Invitación enviada',complete:!!data.preparacion.primerContactoEn},
  {label:'Reunión realizada',complete:!!data.preparacion.primerContactoEn},
 ]:path.preparationTask==='extraction_schedule'?[
  {label:'Programar',complete:path.state==='Completado'},
  {label:'Sesiones guardadas',complete:path.state==='Completado'},
 ]:[{label:'Documentos',complete:path.state==='Completado'},{label:'Archivos guardados',complete:path.state==='Completado'}];
 const current=Math.max(0,steps.findIndex(s=>!s.complete));
 const frame=(children:ReactNode)=><section className="pg-detail pg-step-detail" aria-label={path.label}><GuideStepLayout compact stage={guideStageCopy(path.id,path.label)} context={guideStageContext(path,data.guide!.mode)} onBack={onBack} steps={steps} current={steps.every(s=>s.complete)?steps.length-1:current}>{children}</GuideStepLayout></section>;
 if(path.preparationTask==='extraction_schedule')return frame(<>
  <WizardCronograma id={id} data={data} onContinue={onContinue} readOnly={readOnly} notice={readOnly?path.editWarning:null}/>
 </>);
 if(path.preparationTask==='contact'&&(!readOnly||path.state==='Completado'))return frame(<>
  <WizardContacto id={id} data={data} onContinue={onContinue}/>
 </>);
 if(readOnly&&(path.preparationTask==='documents'||path.preparationTask==='schedules'))return frame(<>
  <PreparationFilesSummary preparation={data.preparacion} complete={path.state==='Completado'} notice={path.editWarning} onContinue={onContinue} onBack={onBack}/>
 </>);
 return frame(<>
  {readOnly?<><p className="pg-eyebrow">{path.state==='Completado'?'Proceso completado':'Consulta del proceso'}</p><h2>{path.label}</h2><Requirements items={path.requirements}/>{path.editWarning&&<p className="pg-warning">{path.editWarning}</p>}{path.preparationTask==='contact'&&data.preparacion.primerContactoEn&&<p>Contacto registrado: {operationalDate(data.preparacion.primerContactoEn)}</p>}{path.requirements.filter(r=>r.satisfied&&r.id.endsWith('Url')).map(r=>{const url=data.preparacion[r.id as keyof typeof data.preparacion];return typeof url==='string'?<p key={r.id}><a href={url} target="_blank" rel="noopener noreferrer">{r.label} ↗</a></p>:null;})}</>
   :path.preparationTask==='contact'?<WizardContacto id={id} data={data} onContinue={onContinue}/>
   :path.preparationTask==='documents'?<WizardDocumentos id={id} data={data} requiereExtraccion={requiresExtraction} onContinue={onContinue}/>
   :<WizardDocumentos id={id} data={data} requiereExtraccion={requiresExtraction} kind="schedules" onContinue={onContinue}/>}
  {path.state==='Completado'&&<button type="button" className="pg-primary" onClick={onContinue}>Continuar →</button>}
 </>);
}
function PathDetail({ id, data, path, onSelect,onContinue }: { id: string; data: ProjectCommandCenter; path: GuidePath; onSelect: (id?: string) => void;onContinue:()=>void }) {
 const cache = useQueryClient(), [past,setPast] = useState<string | null>(null);
 // Conserva la confirmación al llegar la asignación; avanzar exige el clic real.
 const [assignmentFlow,setAssignmentFlow]=useState(()=>path.id==='edicion'&&!path.requirements.some(r=>r.id==='editor'&&r.satisfied));
 const guide = data.guide!;
 const refresh = () => { invalidarOperacion(cache,id); void cache.invalidateQueries({ queryKey: ['proyecto',id] }); void cache.invalidateQueries({ queryKey: ['solicitudes'] }); };
 const request = useMutation({ mutationFn: () => apiFetch('/proyectos/'+id+'/solicitar-editor',{method:'POST'}), onSuccess: refresh });
 const next = useMutation({ mutationFn: () => apiFetch<{nextProcess:string|null}>('/proyectos/'+id+'/workflow/continue',{method:'POST',body:JSON.stringify({path:path.id})}), onSuccess: result=>{refresh();onSelect(result.nextProcess??undefined);} });
 const selectedStep = path.steps.find(s=>s.id===past) ?? path.steps.find(s=>!s.completed) ?? path.steps.at(-1)!;
 const editorExtraccionPendiente = path.id==='preparacion_inicial' && path.steps.some(s=>s.requirements.some(r=>r.id==='extraction-editor'&&!r.satisfied));
 const currentProcess = data.procesos.find(p=>p.tipo===path.id) ?? {tipo:path.id,nombre:path.label,estado:path.state,detalle:path.instruction,trabajos:[]};
 if(path.preparationTask)return <PreparationTaskDetail id={id} data={data} path={path} onBack={()=>onSelect()} onContinue={onContinue}/>;
 if(path.id==='diseno'&&path.designHandoff&&guide.editable)return <section className="pg-detail pg-step-detail" aria-label={path.label}><DesignHandoffPanel projectId={id} frame={{context:guideStageContext(path,guide.mode),onBack:()=>onSelect()}} onComplete={()=>next.mutate()}/>{next.error&&<p role="alert">{next.error.message}</p>}</section>;
 if(path.id==='edicion'&&guide.editable&&assignmentFlow)return <section className="pg-detail pg-assignment-detail" aria-label={path.label}><EditorAssignment id={id} data={data} onBack={()=>onSelect()} backLabel="Volver al recorrido" onContinue={()=>setAssignmentFlow(false)}/></section>;
 if(path.id==='edicion'&&(path.editorialTracking||path.assignee||path.requirements.some(r=>r.id==='editor'&&r.satisfied))){
  const tracking=path.editorialTracking??initialEditorialInteraction(path,data.ficha?.authors?.map(a=>a.name).join(', ')||'Autor');
  const context={...guideStageContext(path,guide.mode),person:null,requirements:[]};
  const stage=path.editorialTracking?.mode==='crudo_manuscript'?{...guideStageCopy('edicion'),title:'La edición del libro completo',description:'El Autor entrega la tripa y sus preliminares, incluidos o por separado. El Editor la edita y la devuelve para aprobación; después propone los títulos.'}:guideStageCopy('edicion');
  return <section className="pg-detail pg-step-detail" aria-label={path.label}><GuideStepLayout compact stage={stage} context={context} onBack={()=>onSelect()} showTip={false}>
   <EditorialTrackingPanel tracking={tracking} title={path.editorialTracking?undefined:path.currentStep} handoff={path.action?.kind==='chapter_author'} canContinue={guide.editable&&path.canContinue} busy={next.isPending} onContinue={()=>next.mutate()}/>
   {path.canOperate&&path.action?.kind==='chapter_author'&&path.delivery&&<p>Entrega recibida · <a href={path.delivery.url} target="_blank" rel="noopener noreferrer">Abrir documento ↗</a></p>}
   {path.canOperate&&path.action?.kind==='chapter_author'&&<AuthorHandoff key={path.action.chapter} id={id} path={path} onSaved={refresh}/>}
   {next.error&&<p role="alert">{next.error.message}</p>}
  </GuideStepLayout></section>;
 }
 if (path.id==='preparacion_inicial')
  return <section className="pg-detail pg-step-detail" aria-label={path.label}><GuideStepLayout compact stage={guideStageCopy(path.id,path.label)} context={guideStageContext(path,guide.mode)} onBack={()=>onSelect()} steps={[{label:'Bienvenida',complete:!!data.preparacion.recibidoEn},{label:'Carpetas',complete:data.preparacion.workspace?.status==='READY'}]} current={data.preparacion.recibidoEn?1:0}>
     {path.state==='Completado'||!guide.editable||path.historicalReadOnly?<div className="pg-wizard"><div className="pg-wizard-card"><h2>{path.state==='Completado'?'Bienvenida completada':path.currentStep}</h2><p>{path.instruction}</p><ProjectWorkspaceCard id={id} editable={false} initial={data.preparacion.workspace}/>{path.state==='Completado'&&<button type="button" className="pg-primary" onClick={onContinue}>Continuar →</button>}</div></div>:<PreparacionWizard id={id} data={data} title={data.ficha.project.title} onContinue={onContinue}/>}
  </GuideStepLayout></section>;
 const journey=path.steps.map(step=>({id:step.id,label:step.label,complete:step.completed}));
 const activeStep=past?path.steps.findIndex(s=>s.id===past):path.steps.findIndex(s=>!s.completed);
 return <section className="pg-detail pg-step-detail" aria-label={path.label}><GuideStepLayout compact stage={{...guideStageCopy(path.id,path.label),tip:guideActionTip(path)??guideStageCopy(path.id,path.label).tip}} context={guideStageContext(path,guide.mode)} onBack={()=>onSelect()} steps={journey} current={activeStep<0?journey.length-1:activeStep}>
  <p className="pg-eyebrow">{guide.mode==='supervise' ? 'Supervisión del proceso' : 'Estás aquí'} · {path.label}</p>
  <h2>{past ? selectedStep.label : path.currentStep}</h2><span className={'pg-state pg-'+(path.waitingFor?'waiting':path.state==='Completado'?'done':'active')}>{path.waitingFor ? `Esperando a ${path.waitingFor}` : path.state}</span>
  <p>{path.instruction}</p>
  {path.progress&&path.id!==guide.currentPath&&<ProjectProgress progress={progressFor(path)} compact/>}
  <ChapterProgress path={path}/>
  {(path.assignee||path.requestedAt||path.assignedAt)&&<dl className="pg-facts">{path.requestedAt&&<div><dt>Solicitado</dt><dd>{operationalDate(path.requestedAt)}</dd></div>}{path.assignee&&<div><dt>Asignado a</dt><dd>{path.assignee}</dd></div>}{path.assignedAt&&<div><dt>Asignación</dt><dd>{operationalDate(path.assignedAt)}</dd></div>}</dl>}
  {path.delivery&&<div className="pg-evidence"><strong>Entrega recibida</strong><p>{path.delivery.label} · {operationalDate(path.delivery.receivedAt)}</p><a href={path.delivery.url} target="_blank" rel="noopener noreferrer">Abrir documento ↗</a></div>}
  {path.requirements.length>0 && <><h3>Para continuar necesitas</h3><Requirements items={past ? selectedStep.requirements : path.requirements}/></>}
  {path.editWarning && <p className="pg-warning" role="status">{path.editWarning}</p>}
  {path.waitingFor&&path.id!=='direccion_creativa' && <div className="pg-wait"><strong>{guide.mode==='supervise' ? 'La respuesta depende de '+path.waitingFor+'.' : 'No necesitas hacer nada aquí por ahora.'}</strong><p>Esperando desde: {operationalDate(path.waitingSince)}{path.dueAt?' · Plazo: '+operationalDate(path.dueAt):' · Sin plazo confirmado'}</p><p>{guide.availableProcesses?.filter(p=>p!==path.id).length??0} procesos disponibles mientras esperas.</p><button className="pg-secondary" onClick={()=>onSelect()}>{guide.mode==='supervise'?'Consultar otros procesos':'Trabajar en otro proceso'}</button></div>}
  {path.id==='preparacion_inicial' && guide.editable && selectedStep.id==='reuniones_extraccion' && <WizardCronograma id={id} data={data} onContinue={()=>setPast(path.steps.some(s=>s.id==='editor_extraccion')?'editor_extraccion':null)}/>}
  {path.id==='preparacion_inicial' && !path.historicalReadOnly && guide.editable && selectedStep.id!=='reuniones_extraccion' && (selectedStep.id==='editor_extraccion'
   ? <WizardSolicitarEditor id={id} data={data} onBack={()=>setPast('reuniones_extraccion')} onContinue={()=>setPast(null)}/>
   : <PreparationStep key={selectedStep.id} id={id} data={data} step={selectedStep}/>)}
  {path.id!=='preparacion_inicial' && path.action?.kind==='request_editor' && !path.waitingFor && <button className="pg-primary" disabled={request.isPending} onClick={()=>request.mutate()}>{path.action.label}</button>}
  {path.action?.kind==='creative_request' && path.canOperate && <CreativeMeetingRequestForm projectId={id} onSaved={refresh}/>}
  {path.id==='direccion_creativa'&&path.requestedAt&&<CreativeWorkflowPanel projectId={id} fallback={<CommandCenterProceso id={id} tipo={path.id} especialista={guide.editable&&!path.historicalReadOnly} rrpp={false} data={data} proceso={currentProcess}/>}/>}
  {path.id==='correccion'&&path.correctionExternal&&<CorrectionContractPanel projectId={id} editable={guide.editable}/>}
  {path.id==='diseno'&&path.designHandoff&&guide.editable&&<DesignHandoffPanel projectId={id}/>}
  {!path.correctionExternal&&path.action?.kind.startsWith('correction_')&&path.canOperate&&<CorrectionGuideStep key={path.action.kind+path.action.targetId} id={id} action={path.action}/>}
  {path.action?.kind==='decision_response'&&path.canOperate&&<DecisionResponse id={path.action.targetId!} onSaved={refresh}/>}
  {guide.mode==='supervise'&&guide.supervisionActions?.filter(a=>a.processId===path.id&&a.kind==='decision').map(a=><p key={a.id} className="pg-warning"><Link to={a.href}>{a.label} · Revisar decisión →</Link></p>)}
  {(path.id==='direccion_creativa'&&!data.datosEditoriales.titulo||path.id==='edicion'&&!path.waitingFor&&path.action?.kind==='native') && <EditorialTitles key={data.datosEditoriales.titulo+'|'+data.datosEditoriales.subtitulo} id={id} data={data}/>}
  {['calidad','validacion_cubierta'].includes(path.id) && (path.canOperate&&path.action?.kind==='validation'||guide.mode==='supervise'&&path.waitingFor==='Jefatura') && <ValidationManagement projectId={id} context={path.id==='calidad'?'CALIDAD':'SOPORTE_EDITORIAL'}/>}
  {path.id!=='direccion_creativa'&&path.canOperate&&path.action&&['chapter_author','brief_author','concept_author'].includes(path.action.kind)&&<AuthorHandoff key={path.action.kind+path.action.targetId+path.action.chapter} id={id} path={path} onSaved={refresh}/>}
  {!path.designHandoff&&path.canOperate && path.action?.kind==='native' && !['preparacion_inicial','direccion_creativa'].includes(path.id) && <div className="pg-native"><CommandCenterProceso id={id} tipo={path.id} especialista={guide.editable && !path.historicalReadOnly} rrpp={false} data={data} proceso={currentProcess}/></div>}
  {path.state==='Completado'&&path.id!=='preparacion_inicial'&&<details className="pg-native"><summary>Consultar registro de este proceso</summary><CommandCenterProceso id={id} tipo={path.id} especialista={false} rrpp={false} data={data} proceso={currentProcess}/></details>}
  {guide.editable && ['edicion','direccion_creativa','diseno','calidad'].includes(path.id) && <details className="pg-native"><summary>Documentos y aprobaciones del Autor</summary><AuthorWorkflowPanel projectId={id}/></details>}
  {guide.editable && ['direccion_creativa','diseno'].includes(path.id) && <ProjectBookCover id={id}/>}
  {path.id==='preparacion_inicial' && path.historicalReadOnly && <details><summary>Consultar preparación registrada</summary><Requirements items={path.steps.flatMap(s=>s.requirements)}/><p>Los documentos y fechas originales permanecen disponibles en Información del proyecto.</p></details>}
  {path.steps.length>1 && <nav className="pg-step-history" aria-label="Pasos anteriores">{path.steps.map(s=><button key={s.id} disabled={!s.completed && s.id!==selectedStep.id} onClick={()=>setPast(s.id)}>{s.completed?'✓':'○'} {s.label}</button>)}{past && <button onClick={()=>setPast(null)}>Volver al paso actual</button>}</nav>}
  <div className="cc-parallel-actions">{guide.editable && !editorExtraccionPendiente && (path.state==='Completado'||path.waitingFor||['correccion','direccion_creativa'].includes(path.id)) && <button className="pg-secondary" disabled={!path.canContinue || next.isPending} onClick={()=>next.mutate()}>Continuar</button>}
  {['correccion','direccion_creativa'].includes(path.id)&&guide.paths.some(p=>p.id===(path.id==='correccion'?'direccion_creativa':'correccion')&&p.state!=='No aplica')&&<button type="button" className="pg-secondary" onClick={()=>onSelect(path.id==='correccion'?'direccion_creativa':'correccion')}>{path.id==='correccion'?'Ir a proceso de Reunión creativa':'Ir a proceso de Corrección'} →</button>}</div>
  {(request.error || next.error) && <p role="alert">{request.error?.message ?? next.error?.message}</p>}
 </GuideStepLayout></section>;
}
function FinalPackage({ id, data }: { id: string; data: ProjectCommandCenter }) {
 const gate = data.guide!.finalPackage, cache = useQueryClient();
 const mutation = useMutation({ mutationFn: (release: boolean) => apiFetch('/fichas-trazabilidad/'+id+'/documental/diseno', { method: 'PATCH', body: JSON.stringify({datos:release ? {paqueteFinalEntrega:new Date().toISOString().slice(0,10)} : {paqueteFinalCargado:true}}) }), onSuccess: ()=>{invalidarOperacion(cache,id);void cache.invalidateQueries({queryKey:['proyecto',id]});} });
 const steps=[{label:'Entregables',complete:gate.requirements.length>0&&gate.requirements.every(r=>r.satisfied)},{label:'Paquete preparado',complete:gate.prepared},{label:'Solvencia',complete:gate.financialSatisfied}];
 return <div className="guide-package-frame"><GuideStepLayout compact stage={guideStageCopy('paquete_final')} context={finalPackageContext(gate)} steps={steps} current={steps.every(s=>s.complete)?steps.length-1:Math.max(0,steps.findIndex(s=>!s.complete))}><section className="pg-convergence"><h2>Paquete Final</h2><strong>{gate.prepared ? 'Paquete Final listo' : gate.canPrepare ? 'Paquete Final disponible' : 'Paquete Final bloqueado'}</strong><Requirements items={gate.requirements}/><p className={!gate.financialSatisfied?'pg-warning':''}>{gate.financialMessage}</p>{data.guide!.editable && <><button className="pg-primary" disabled={!gate.canPrepare || gate.prepared || mutation.isPending} onClick={()=>mutation.mutate(false)}>Registrar paquete preparado</button><button className="pg-secondary" disabled={!gate.canRelease || mutation.isPending} onClick={()=>mutation.mutate(true)}>Liberar paquete</button></>}{mutation.error && <p role="alert">{mutation.error.message}</p>}</section></GuideStepLayout></div>;
}
export function ProjectGuide({ id, data }: { id: string; data: ProjectCommandCenter }) {
 const [params,setParams] = useSearchParams(), guide=data.guide!;
 // Calculado UNA vez al entrar (y de nuevo cada vez que la persona pulsa
 // Continuar/Volver al recorrido vía resume()) — nunca en cada render: si
 // no, un refetch de fondo tras guardar una acción recalcula la entrada con
 // datos ya actualizados y saca a la persona de su propia pantalla antes de
 // que alcance a ver el botón Continuar.
 const [autoEntry,setAutoEntry] = useState(() => projectEntryPath(guide,data.preparacion));
 const requestedProcess=params.get('proceso');
 const canonicalProcess=canonicalGuideProcess(guide,requestedProcess);
 useEffect(()=>{if(requestedProcess&&canonicalProcess&&requestedProcess!==canonicalProcess)setParams(old=>{const next=new URLSearchParams(old);next.set('proceso',canonicalProcess);return next;},{replace:true});},[requestedProcess,canonicalProcess,setParams]);
 const selected = params.get('procesos')==='1' ? null : canonicalProcess ?? autoEntry;
 const path=guide.paths.find(p=>p.id===selected);
 const select = (id?: string) => setParams(old=>{const p=new URLSearchParams(old);p.delete('modo');if(id){p.set('proceso',id);p.delete('procesos');}else{p.delete('proceso');p.set('procesos','1');}return p;});
 const resume = () => { setAutoEntry(projectEntryPath(guide,data.preparacion)); setParams(old=>{const p=new URLSearchParams(old);p.delete('modo');p.delete('proceso');p.delete('procesos');return p;}); };
 const main=guide.paths.find(p=>p.id===guide.currentPath);
 const current=path??main;
 const clock=guide.planning?.activities.find(a=>a.id===current?.timingActivityId)??null;
 const finalPackage=path?.designHandoff||(path?.id==='preparacion_inicial'&&!guide.finalPackage.canPrepare&&!guide.finalPackage.prepared)?null:<details className="pg-final-disclosure" open={guide.finalPackage.canPrepare || guide.finalPackage.prepared}><summary>Paquete Final · {guide.finalPackage.prepared?'Preparado':guide.finalPackage.canPrepare?'Disponible':'Ver requisitos pendientes'}</summary><FinalPackage id={id} data={data}/></details>;
 return <main className="project-guide project-guide-clean">{guide.planning&&<ProjectPlanningSummary planning={guide.planning}/>}<header className="pg-guide-header"><h2>{path?current?.label??guide.position:'Recorrido del proyecto'}</h2><div>{path&&guide.planning&&<StageTiming activity={clock} compact/>}{path&&<button className="pg-guide-switch" onClick={()=>select()}>Ver recorrido <span aria-hidden="true">↗</span></button>}</div></header>
    {path && <PathDetail key={path.id} id={id} data={data} path={path} onSelect={select} onContinue={resume}/>}
  {!path&&guide.mode==='supervise'&&guide.supervisionActions?.length>0&&<section className="oh-section"><h2>Intervenciones en este proyecto</h2>{guide.supervisionActions.map(a=><article className="oh-item" key={a.id}><h3>{a.label}</h3><Link className="pg-primary" to={a.href}>Atender →</Link></article>)}</section>}
  {!path?<ProjectProcessMap guide={guide} onSelect={select}>{finalPackage}</ProjectProcessMap>:finalPackage}
 </main>;
}
import {CreativeWorkflowPanel} from './CreativeWorkflowPanel';
