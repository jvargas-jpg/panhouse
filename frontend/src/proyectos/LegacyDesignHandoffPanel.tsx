import {useState} from 'react';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {apiFetch} from '../lib/api';
import {useMe} from '../auth/useAuth';
import {invalidarOperacion} from './operacionQueries';
import {DesignFileUpload} from './DesignFileUpload';
import {SeccionDisenoOperativa} from './SeccionDisenoOperativa';
import {DESIGN_SOURCE_LABELS,DESIGN_DELIVERY_LABELS,type DesignHandoffView} from '../../../shared/designHandoff';
import './designHandoff.css';
export function LegacyDesignHandoffPanel({projectId}:{projectId:string}){
 const {data:user}=useMe(),cache=useQueryClient(),[busy,setBusy]=useState(false),[copy,setCopy]=useState('');
 const base='/proyectos/'+projectId+'/design-handoff',query=useQuery({queryKey:['design-handoff',projectId],queryFn:()=>apiFetch<DesignHandoffView>(base),enabled:user?.rol==='especialista',refetchInterval:15000});
 const refresh=async()=>{await query.refetch();invalidarOperacion(cache,projectId);void cache.invalidateQueries({queryKey:['diseno']});};
 const issue=useMutation({mutationFn:()=>apiFetch(base+'/enlace',{method:'POST',body:'{}'}),onSuccess:refresh});
 if(user?.rol!=='especialista')return null;
 if(query.isPending)return <p role="status">Consultando los archivos para Diseño…</p>;
 if(query.error)return <div role="alert"><p>{query.error.message}</p><button className="pg-secondary" onClick={()=>query.refetch()}>Reintentar Diseño</button></div>;
 const data=query.data,readyToShare=data.ready&&(['sample','manuscript','synopsis'] as const).every(s=>data.files[s]);
 return <section className="dh-panel" aria-label="Preparación y entrega de Diseño">
  <header><p className="pg-eyebrow">DISEÑO · ARCHIVOS Y ENTREGA</p><h2>Todo lo que necesita el diseñador, en un enlace.</h2><p>Prepara la muestra, la tripa completa y la sinopsis. La portada aprobada en PDF e imagen se incorpora automáticamente.</p></header>
  {!data.ready&&<div className="dh-note"><h3>Antes de pasar a Diseño</h3><ul>{data.requirements.map(r=><li key={r.label}>{r.satisfied?'✓':'○'} {r.label}</li>)}</ul></div>}
  {!data.issuedAt?<><h3>1. Preparar los archivos</h3><p>La muestra se guarda en Diseño / Tripa para muestra. La tripa completa y la sinopsis se guardan en Diseño / Tripa para diagramar.</p><div className="dh-files">{(['sample','manuscript','synopsis'] as const).map(slot=><DesignFileUpload key={slot} label={DESIGN_SOURCE_LABELS[slot]} name={data.files[slot]?.name} disabled={!data.ready||busy||issue.isPending} onBusy={setBusy} onSave={async body=>{await apiFetch(base+'/archivos/'+slot,{method:'POST',body:JSON.stringify(body)});await refresh();}}/>)}</div><h3>2. Compartir con el diseñador</h3><p>El enlace permitirá descargar la muestra, los dos documentos de Tripa para diagramar y la portada aprobada en PDF e imagen.</p><button className="pg-primary" disabled={!readyToShare||busy||issue.isPending} onClick={()=>issue.mutate()}>{issue.isPending?'Preparando enlace…':'Generar enlace para el diseñador'}</button>{issue.error&&<p role="alert" className="dh-error">{issue.error.message}</p>}</>:<>
   {data.designerUrl&&<div className="dh-link"><h3>Enlace para el diseñador</h3><p>Compártelo con el diseñador encargado. Permite descargar el material y subir las dos entregas V0, sin crear una cuenta.</p><label>Enlace de entrega<input readOnly value={data.designerUrl} onFocus={e=>e.currentTarget.select()}/></label><button className="pg-primary" onClick={async()=>{try{await navigator.clipboard.writeText(data.designerUrl!);setCopy('Enlace copiado.');}catch{setCopy('Selecciona el enlace para copiarlo.');}}}>Copiar enlace</button><a className="pg-secondary" href={data.designerUrl} target="_blank" rel="noreferrer">Abrir enlace del diseñador ↗</a>{copy&&<p role="status">{copy}</p>}</div>}
   <h3>Material compartido</h3><ul className="dh-documents">{Object.entries(data.files).map(([slot,f])=><li key={slot}><a href={f.url} target="_blank" rel="noreferrer">{DESIGN_SOURCE_LABELS[slot as keyof typeof DESIGN_SOURCE_LABELS]} · {f.name} ↗</a></li>)}</ul>
   <h3>3. Entrega del diseñador</h3><ul className="dh-documents">{(['cover','manuscript'] as const).map(slot=><li key={slot}>{data.deliveries[slot]?<a href={data.deliveries[slot]!.url} target="_blank" rel="noreferrer">{data.deliveries[slot]!.name} ↗</a>:DESIGN_DELIVERY_LABELS[slot]+' · Pendiente'}</li>)}</ul><p role="status">{data.completedAt?'El diseñador completó y envió ambas entregas. Puedes continuar su revisión.':'Esperando que el diseñador suba V0 Cubierta y V0 Tripa y pulse Completar y enviar.'}</p>
   {data.completedAt&&<SeccionDisenoOperativa proyectoId={projectId} portalDelivery/>}
  </>}
 </section>;
}
