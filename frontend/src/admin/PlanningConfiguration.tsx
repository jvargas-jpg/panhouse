import {useEffect,useState} from 'react';
import {useMutation} from '@tanstack/react-query';
import type {TimingRule} from '../../../shared/projectPlanning';
import {adminPost,useAdminQuery,useAdminRefresh} from './adminApi';
import './planningConfiguration.css';
interface Policy{serviceCode:string;variant:string;activityCode:string;version:number;rule:TimingRule}
interface Configuration{models:Record<string,TimingRule[]>;versions:Policy[];calendar:string}
export function PlanningConfiguration(){
 const query=useAdminQuery<Configuration>('/planificacion'),refresh=useAdminRefresh();
 const [model,setModel]=useState('EF'),[code,setCode]=useState('chapter_edit'),[duration,setDuration]=useState(''),[weight,setWeight]=useState(''),[calendar,setCalendar]=useState<TimingRule['calendar']>('BUSINESS_DAYS'),[reason,setReason]=useState('');
 const service=model.startsWith('CR')?'CR':model,variant=model==='CR_TRIPA'?'Tripa':model==='CR_CAPITULO'?'Capítulo':'';
 const versions=query.data?.versions??[],rules=query.data?.models[model]??[];
 const own=versions.filter(p=>p.serviceCode===service&&p.variant===variant&&p.activityCode===code).sort((a,b)=>b.version-a.version)[0];
 const inherited=versions.filter(p=>p.serviceCode===service&&!p.variant&&p.activityCode===code).sort((a,b)=>b.version-a.version)[0];
 const rule=own?.rule??inherited?.rule??rules.find(r=>r.code===code);
 useEffect(()=>{if(rule){setDuration(String(rule.duration));setWeight(String(rule.weight));setCalendar(rule.calendar);}},[rule]);
 const save=useMutation({mutationFn:()=>adminPost('/planificacion',{serviceCode:service,variant,expectedVersion:own?.version??0,reason:reason.trim(),rule:{...rule,duration:Number(duration),weight:Number(weight),calendar,source:'Configuración operativa · '+reason.trim()}}),onSuccess:()=>{setReason('');void refresh();}});
 if(query.isPending)return <p className="ad-padded">Consultando configuración temporal…</p>;
 if(query.error)return <p role="alert">{query.error.message}</p>;
 return <section className="ad-padded"><h3>Planificación por servicio y actividad</h3><p>Las nuevas versiones se aplican a los relojes que todavía no han comenzado. Los relojes iniciados conservan su regla original.</p>
  <form className="ad-planning-form" onSubmit={e=>{e.preventDefault();save.mutate();}}>
   <label>Modelo de servicio<select value={model} onChange={e=>setModel(e.target.value)}>{[['EF','Escritura Fantasma'],['CR_TRIPA','Crudo Tripa'],['CR_CAPITULO','Crudo Capítulo'],['SE','Sello Editorial']].map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
   <label>Actividad<select value={code} onChange={e=>setCode(e.target.value)}>{rules.map(r=><option key={r.code} value={r.code}>{r.label}</option>)}</select></label>
   {rule&&<><label>Duración prevista en días<input required type="number" min="0" max="3650" step="0.01" value={duration} onChange={e=>setDuration(e.target.value)}/></label>
    <label>Calendario<select value={calendar} onChange={e=>setCalendar(e.target.value as TimingRule['calendar'])}><option value="BUSINESS_DAYS">Días hábiles</option><option value="CALENDAR_DAYS">Días de calendario</option></select></label>
    <label>Peso para avance operativo<input required type="number" min="0" max="3650" step="0.01" value={weight} onChange={e=>setWeight(e.target.value)}/></label>
    <p>Responsable: {rule.actor} · Versión específica: {own?.version??'Regla base'}</p><p className="ad-hint">Fuente: {rule.source}</p>{rule.provisional&&<p className="ad-callout">Pendiente de negocio: {rule.provisional}</p>}
    <label>Motivo del ajuste<textarea required minLength={10} maxLength={2000} value={reason} onChange={e=>setReason(e.target.value)}/></label>
    <button className="ad-button ad-primary" disabled={save.isPending||reason.trim().length<10}>{save.isPending?'Guardando…':'Guardar nueva versión'}</button></>}
   {save.error&&<p role="alert">{save.error.message}</p>}{save.isSuccess&&<p role="status">Nueva versión temporal guardada.</p>}
  </form><p className="ad-hint">{query.data?.calendar}</p>
 </section>;
}
