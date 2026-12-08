import {useState} from 'react';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {apiFetch} from '../lib/api';
export function DesignContactPicker({projectId,designerId,canAssign,onSaved}:{projectId:string;designerId?:string|null;canAssign:boolean;onSaved:()=>unknown}){
 const cache=useQueryClient(),[selected,setSelected]=useState(''),[name,setName]=useState(''),[slackUserId,setSlack]=useState(''),[editing,setEditing]=useState(''),[open,setOpen]=useState(false);
 const contacts=useQuery({queryKey:['design-contacts'],queryFn:()=>apiFetch<{items:{id:string;name:string;slackUserId:string|null}[]}>('/diseno/contactos')});
 const save=useMutation({mutationFn:()=>apiFetch('/diseno/contactos',{method:'POST',body:JSON.stringify({...(editing?{id:editing}:{}),name,slackUserId:slackUserId.trim()||null})}),onSuccess:()=>{setOpen(false);setName('');setSlack('');setEditing('');void cache.invalidateQueries({queryKey:['design-contacts']});onSaved();}});
 const assign=useMutation({mutationFn:()=>apiFetch('/proyectos/'+projectId+'/design-handoff/disenador',{method:'POST',body:JSON.stringify({designerId:selected||designerId})}),onSuccess:onSaved});
 return <section className="dh-note"><h3>Diseñador del proyecto</h3><p>Elige a la persona que trabajará en este libro. Los avisos llegarán a su conversación individual con PanHouse en Slack.</p>{contacts.error&&<p role="alert">{contacts.error.message}</p>}
 <form onSubmit={e=>{e.preventDefault();assign.mutate();}}><label>Diseñador<select value={selected||designerId||''} onChange={e=>setSelected(e.target.value)}><option value="">Seleccionar diseñador…</option>{contacts.data?.items.map(c=><option key={c.id} value={c.id}>{c.name}{!c.slackUserId?' · Slack pendiente':''}</option>)}</select></label><button className="pg-primary" disabled={!canAssign||!(selected||designerId)||assign.isPending}>{assign.isPending?'Guardando…':'Elegir diseñador y continuar →'}</button></form>
 {assign.isSuccess&&<p role="status">Diseñador guardado.</p>}{assign.error&&<p role="alert">{assign.error.message}</p>}
 <button className="pg-secondary" onClick={()=>{setName('');setSlack('');setEditing('');setOpen(v=>!v);}}>Registrar diseñador</button>
 {!!contacts.data?.items.length&&<details><summary>Actualizar datos de Slack</summary>{contacts.data.items.map(c=><button key={c.id} className="pg-secondary" onClick={()=>{setEditing(c.id);setName(c.name);setSlack(c.slackUserId??'');setOpen(true);}}>Editar {c.name}</button>)}</details>}
 {open&&<form onSubmit={e=>{e.preventDefault();save.mutate();}}><label>Nombre del diseñador<input value={name} required minLength={2} maxLength={120} onChange={e=>setName(e.target.value)}/></label><label>ID de miembro de Slack (puedes añadirlo después)<input value={slackUserId} maxLength={32} placeholder="U…" onChange={e=>setSlack(e.target.value)}/></label><button className="pg-primary" disabled={save.isPending}>Guardar datos</button><button type="button" className="pg-secondary" onClick={()=>setOpen(false)}>Cancelar</button>{save.error&&<p role="alert">{save.error.message}</p>}</form>}
 </section>;
}
