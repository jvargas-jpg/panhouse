import type { TimingRule } from '../../../shared/projectPlanning.js';
export const AUXILIARY_DURATIONS={correctionShort:0.5,specialLayout:15} as const;

const EXCEL='TIEMPOS POR ETAPA PROCESO.xlsx · TIEMPOS POR ETAPA PROCESO';
const row=(code:string,phase:string,label:string,duration:number,actor:string,dependencies:string[]=[],business=false,source=EXCEL,provisional?:string):TimingRule=>({code,phase,label,duration,weight:duration,actor,dependencies,calendar:business?'BUSINESS_DAYS':'CALENDAR_DAYS',source,provisional:provisional??(!business&&source===EXCEL?'Calendario provisional: la fuente indica días sin calificarlos; se usan días de calendario':undefined)});
export const BASE_RULES:TimingRule[]=[
 row('diagnosis','ingreso','Diagnóstico inicial',3,'RRPP'),
 row('production_intake','preparacion_inicial','Ingreso a Producción',2,'Especialista',['diagnosis']),
 row('structure','edicion','Estructuración del libro',3,'Editor',['production_intake']),
 row('extraction','edicion','Extracción de contenido',1,'Editor',['structure'],false,EXCEL+' · C7','Validar si el día de extracción corresponde a una sesión o al conjunto de entrevistas'),
 row('chapter_edit','edicion','Edición',3,'Editor',['extraction'],true,'Manual del Especialista §2.3 · 3 días hábiles tras extracción'),
 row('chapter_feedback','edicion','Feedback del Autor',3,'Autor',['chapter_edit']),
 row('chapter_apply','edicion','Aplicación de feedback',1,'Editor',['chapter_feedback']),
 row('manuscript_kit','edicion','Tripa Completa + Kit Editorial',5,'Editor',['chapter_apply']),
 row('manuscript_feedback','edicion','Feedback de Tripa Completa',5,'Autor',['manuscript_kit']),
 row('manuscript_apply','edicion','Aplicación de feedback de Tripa Completa',2,'Editor',['manuscript_feedback']),
 row('correction','correccion','Corrección',5,'Corrector externo',['manuscript_apply'],false,'Manual del Especialista §3.1 · 5 días continuos'),
 row('correction_review','correccion','Revisión y aceptación',1,'Especialista',['correction']),
 row('creative','direccion_creativa','Proceso creativo',2,'Líder Creativo',['manuscript_apply']),
 row('creative_approval','direccion_creativa','Aprobación creativa',1,'Autor',['creative']),
 row('design_sample','diseno','Muestra de diagramación',3,'Diseño',['creative_approval']),
 row('sample_approval','diseno','Aprobación de muestra',1,'Autor',['design_sample']),
 row('layout','diseno','Diagramación completa',5,'Diseño',['sample_approval','correction_review']),
 row('cover','diseno','Cubierta extendida',3,'Diseño',['creative_approval']),
 row('cover_approval','validacion_cubierta','Aprobación de cubierta',1,'Autor',['cover']),
 row('quality','calidad','Calidad Fase 1 y aplicación de comentarios',6,'Calidad',['layout','cover_approval'],false,EXCEL+' · C38','El manual actualizado menciona 10 días hábiles; validar frente al presupuesto operativo de 6 días del Excel'),
 row('quality_approval','calidad','Aprobación del Autor',1,'Autor',['quality']),
 row('final_review','calidad','Revisión Final',1,'Calidad',['quality_approval'],false,EXCEL+' · C40','El manual actualizado menciona 4 días hábiles; validar frente a 1 día del Excel'),
 row('final_package','diseno','Elaboración de Paquete Final',5,'Diseño',['final_review','cover_approval']),
 row('digital','soporte_digital','Soporte Digital',5,'Soporte Digital',['final_package']),
 {...row('first_contact','primer_contacto','Primer contacto',1,'Especialista',[],false,'Manual del Especialista · 24 horas tras asignación'),weight:0},
];
export const REFERENCE_MODELS={EF:{referenceChapters:6,operationalBudget:103},CR_TRIPA:{referenceChapters:1,operationalBudget:68},CR_CAPITULO:{referenceChapters:6,operationalBudget:102},SE:{referenceChapters:0,operationalBudget:46}} as const;
export function serviceRules(service:string,subtype:string|null=null,overrides:Partial<Record<string,Partial<TimingRule>>>={}):TimingRule[] {
 const rules=BASE_RULES.map(r=>({...r,dependencies:[...r.dependencies]}));
 const variant=service==='CR'&&subtype==='Tripa'?'CR_TRIPA':service==='CR'?'CR_CAPITULO':service;
 const set=(code:string,duration:number)=>{const r=rules.find(r=>r.code===code)!;r.duration=duration;r.weight=duration;};
 if(variant==='CR_TRIPA'){set('diagnosis',5);set('production_intake',1);set('structure',1);set('manuscript_apply',4);}
 if(variant==='CR_CAPITULO'){set('diagnosis',5);set('production_intake',2);set('structure',0);}
 if(service==='SE'){set('diagnosis',5);set('production_intake',1);rules.find(r=>r.code==='correction')!.dependencies=['production_intake'];rules.find(r=>r.code==='creative')!.dependencies=['production_intake'];}
 for(const r of rules)Object.assign(r,overrides[r.code]??{});
 for(const [code,rule] of Object.entries(overrides))if(!rules.some(r=>r.code===code)&&rule?.code&&rule.phase&&rule.duration!==undefined&&rule.calendar&&rule.actor&&rule.dependencies&&rule.label&&rule.weight!==undefined&&rule.source)rules.push(rule as TimingRule);
 return rules;
}
export function ruleFor(code:string,service='EF',subtype:string|null=null){const r=serviceRules(service,subtype).find(r=>r.code===code);if(!r)throw Error('Regla temporal desconocida: '+code);return r;}
export function validateTimingRules(rules:TimingRule[]){
 const map=new Map(rules.map(r=>[r.code,r])),done=new Set<string>(),visiting=new Set<string>();
 const visit=(code:string)=>{if(done.has(code))return;if(visiting.has(code))throw Error('Ciclo en reglas temporales: '+code);const r=map.get(code);if(!r)throw Error('Dependencia sin configurar: '+code);visiting.add(code);r.dependencies.forEach(visit);visiting.delete(code);done.add(code);};
 rules.forEach(r=>visit(r.code));
}
