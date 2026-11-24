import { createContext, useContext, type ReactNode } from 'react';
import './editorAssignment.css';
import './guideStepLayout.css';

export type GuideStageCopy={label:string;title:string;description:string;tip?:string;icon?:'book'|'folder'|'meet'|'calendar'|'spark'|'check'|'package'};
export const GUIDE_STAGE_COPY:Record<string,GuideStageCopy>={
 preparacion_inicial:{label:'BIENVENIDA',title:'El comienzo de una gran historia.',description:'Prepara el espacio de trabajo donde el equipo dará forma al libro.',tip:'Crea las carpetas antes de organizar los archivos del proyecto.',icon:'folder'},
 primer_contacto:{label:'PRIMER CONTACTO',title:'Una conversación que lo pone todo en marcha.',description:'Conecta con el Autor y comparte la visión del proyecto desde el primer encuentro.',tip:'Envía el enlace de Meet. Al terminar la reunión, pulsa Parar para cerrar este primer contacto.',icon:'meet'},
 organizar_documentos:{label:'ARCHIVOS INICIALES',title:'Cada historia necesita un buen punto de partida.',description:'Reúne el contexto que el equipo necesita para trabajar con claridad.',tip:'Sube los archivos o impórtalos desde Drive. Los siete se guardan en la raíz del proyecto.',icon:'folder'},
 programar_extraccion:{label:'CRONOGRAMA',title:'Hagamos espacio para las ideas.',description:'Convierte la disponibilidad del Autor en sesiones de trabajo para construir su libro.',tip:'Las fechas se registran en hora de Caracas. Puedes añadir sesiones y reprogramar las pendientes.',icon:'calendar'},
 edicion:{label:'EDICIÓN',title:'Una nueva mirada para tu historia.',description:'El editor acompañará la estructura, las extracciones y el desarrollo del libro.',tip:'Da seguimiento a cada entrega y a la respuesta del Autor antes de avanzar.'},
 correccion:{label:'CORRECCIÓN',title:'Cada palabra encuentra su lugar.',description:'Acompaña la revisión del texto para que el libro conserve su voz y gane claridad.',tip:'Revisa el Word con control de cambios y el informe técnico antes de cerrar la intervención.'},
 direccion_creativa:{label:'DIRECCIÓN CREATIVA',title:'Una identidad a la altura de la historia.',description:'Transforma las ideas del Autor en una dirección visual para su libro.',tip:'Confirma el título y el subtítulo con el Autor antes de la reunión creativa.',icon:'spark'},
 diseno:{label:'DISEÑO',title:'La historia también se cuenta con la mirada.',description:'Coordina las piezas y las versiones que darán forma visual al libro.',tip:'Revisa la versión de cada entrega y sus aprobaciones antes de compartir el siguiente archivo.',icon:'spark'},
 revision_interna_cubierta:{label:'REVISIÓN DE CUBIERTA',title:'Una primera impresión que cuenta.',description:'Revisa la cubierta y coordina las observaciones del equipo.',tip:'Consulta la versión actual y conserva el contexto de cada ajuste.',icon:'check'},
 validacion_cubierta:{label:'VALIDACIÓN DE CUBIERTA',title:'Los últimos detalles hacen la diferencia.',description:'Acompaña la validación de la cubierta hasta resolver las observaciones.',tip:'Verifica las correcciones sobre la versión que se está validando.',icon:'check'},
 calidad:{label:'CALIDAD',title:'Cuidemos lo que llegará al lector.',description:'Coordina la revisión final para que cada entrega esté lista para su siguiente etapa.',tip:'Da seguimiento a las observaciones y a las aprobaciones pendientes.',icon:'check'},
 soporte_digital:{label:'SOPORTE DIGITAL',title:'Una historia lista para llegar más lejos.',description:'Acompaña la preparación de los archivos y los datos de publicación digital.',tip:'Consulta los datos editoriales y las aprobaciones antes de la publicación.'},
 lanzamiento:{label:'LANZAMIENTO',title:'Llegó el momento de compartir la historia.',description:'Coordina con RRPP las acciones que conectarán el libro con sus lectores.',tip:'Mantén alineadas la fecha de lanzamiento y las acciones acordadas.',icon:'spark'},
 impresion:{label:'IMPRESIÓN',title:'De las páginas al libro que se puede tocar.',description:'Acompaña la coordinación de impresión y sus entregables.',tip:'Revisa los archivos aprobados y las condiciones registradas para esta etapa.',icon:'package'},
 distribucion:{label:'DISTRIBUCIÓN',title:'El camino hacia sus lectores.',description:'Da seguimiento a la salida del libro y a la información de distribución.',tip:'Mantén actualizados los datos y las confirmaciones de entrega.',icon:'package'},
 paquete_final:{label:'PAQUETE FINAL',title:'Todo listo para el siguiente gran paso.',description:'Reúne las entregas finales y comprueba que el proyecto está listo para su liberación.',tip:'La preparación documental y la solvencia se verifican por separado.',icon:'package'},
};
export function guideStageCopy(id:string,label?:string):GuideStageCopy {
 return GUIDE_STAGE_COPY[id]??{label:label??'PROYECTO EDITORIAL',title:'Sigamos dando forma a esta historia.',description:'Consulta el avance de esta etapa y completa su siguiente acción.',tip:'Los requisitos y los responsables reflejan el estado registrado del proyecto.'};
}
export function GuideStepIcon({kind='book',done=false}:{kind?:GuideStageCopy['icon'];done?:boolean}) {
 return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{done||kind==='check'?<path d="m5 12 4 4L19 6"/>:kind==='folder'?<path d="M3 7V5h6l2 2h10v13H3Zm0 0h18"/>:kind==='meet'?<><rect x="3" y="6" width="12" height="12" rx="2"/><path d="m15 10 6-3v10l-6-3"/></>:kind==='calendar'?<><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 11h18M7 15h3m4 0h3"/></>:kind==='spark'?<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5ZM20 3v4m-2-2h4"/>:kind==='package'?<><path d="m3 7 9-4 9 4v10l-9 4-9-4Zm0 0 9 4 9-4M12 11v10M8 5l9 4"/></>:<><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20M6.5 3H20v19H6.5A2.5 2.5 0 0 1 4 19.5v-14A2.5 2.5 0 0 1 6.5 3Z"/><path d="M8 7h8M8 11h5"/></>}</svg>;
}
export type GuideJourneyStep={id?:string;label:string;complete?:boolean};
export function GuideJourney({steps,current,ariaLabel='Avance de esta etapa'}:{steps:GuideJourneyStep[];current:number;ariaLabel?:string}) {
 return <ol className="ea-steps" aria-label={ariaLabel}>{steps.map((step,index)=><li key={step.id??index} className={step.complete?'is-complete':index===current?'is-current':''} aria-current={index===current?'step':undefined}><span>{step.complete?'✓':String(index+1).padStart(2,'0')}</span>{step.label}</li>)}</ol>;
}
const InsideGuideStep=createContext(false);
export function GuideStepLayout({stage,children,onBack,backLabel='Volver al recorrido',steps,current=0,className='',showTip=true,showStateIcon=true,tracking='Seguimiento del proyecto'}:{stage:GuideStageCopy;children:ReactNode;onBack?:()=>void;backLabel?:string;steps?:GuideJourneyStep[];current?:number;className?:string;showTip?:boolean;showStateIcon?:boolean;tracking?:string}) {
 const nested=useContext(InsideGuideStep);
 if(nested)return <div className="guide-embedded">{children}</div>;
 return <InsideGuideStep.Provider value><div className={'guide-step-layout '+className} data-guide-stage={stage.label}>
  <header className="ea-toolbar">{onBack?<button type="button" className="pg-back" onClick={onBack}>← {backLabel}</button>:<span className="ea-kicker">TU RECORRIDO EDITORIAL</span>}<span className="ea-auto"><span/>{tracking}</span></header>
  <div className="ea-layout"><aside className="ea-intro"><div className="guide-rail-content"><span className="ea-kicker">PANHOUSE · {stage.label}</span><div className="ea-book"><GuideStepIcon kind={stage.icon}/></div><p className="ea-intro-title">{stage.title}</p><p className="guide-rail-description">{stage.description}</p>{showTip&&stage.tip&&<div className="guide-rail-tip"><span>A TENER EN CUENTA</span><p>{stage.tip}</p></div>}<div className="ea-intro-foot"><span>{stage.label}</span><span>Historias que conectan.</span></div></div></aside>
   <div className="ea-content">{steps&&steps.length>0&&<GuideJourney steps={steps} current={current}/>}<div className="guide-step-body">{showStateIcon&&<span className={'ea-status-icon'+(steps?.length&&steps.every(s=>s.complete)?' guide-status-complete':'')}><GuideStepIcon kind={stage.icon} done={!!steps?.length&&steps.every(s=>s.complete)}/></span>}{children}</div></div>
  </div>
 </div></InsideGuideStep.Provider>;
}
