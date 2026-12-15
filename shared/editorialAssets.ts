export const EDITORIAL_SLOTS={
 structure_proposal:{label:'Propuesta de estructura',folder:'structure'},
 synopsis:{label:'Sinopsis de contraportada',folder:'kit'},
 summary:{label:'Resumen',folder:'kit'},
 about_author:{label:'Sobre el autor',folder:'preliminaries'},
 prologue:{label:'Prólogo',folder:'preliminaries'},
 dedication:{label:'Dedicatoria',folder:'preliminaries'},
 acknowledgments:{label:'Agradecimientos',folder:'preliminaries'},
 audio:{label:'Audiocapítulo',folder:'audio'},
} as const;
export type EditorialAssetSlot=keyof typeof EDITORIAL_SLOTS;
export const KIT_SLOTS:EditorialAssetSlot[]=['synopsis','summary','about_author','prologue','dedication','acknowledgments'];
export const PRELIMINARY_SLOTS:EditorialAssetSlot[]=['about_author','prologue','dedication','acknowledgments'];
export interface EditorialAsset {id:string;slot:EditorialAssetSlot;chapterNumber:number|null;version:number;name:string;url:string;createdAt:string;omitUpload?:boolean}
export interface EditorialTracking {mode?:'crudo_chapter'|'crudo_manuscript';welcomeMeeting?:import('./crudoChapter.js').EditorialWelcomeMeeting|null;editorName:string;authorName:string;editorStatus:string;authorStatus:string;approvedTitle:string|null;complete:boolean;requirements:{label:string;satisfied:boolean}[];chapters:{number:number;version:string;state:string}[];audioCount:number}
export function editorialTracking(input:{mode?:'crudo_chapter'|'crudo_manuscript';rawManuscript?:import('./crudoManuscript.js').RawManuscriptSubmission|null;preliminariesComplete?:boolean;scopeConfirmed?:boolean;welcomeMeeting?:import('./crudoChapter.js').EditorialWelcomeMeeting|null;rawChapters?:{number:number;received:boolean;started:boolean}[];editorName:string;authorName:string;sessions:{numero:number;tipo?:string;realizada:boolean;videoUrl:string|null;notasGeminiUrl:string|null}[];numbers:number[];assets:{slot:string;chapterNumber:number|null}[];reviews:{status:string;editorialReview:{kind:string;version:number;chapterNumber?:number}|null;editorialResponse:{selectedTitle?:string}|null}[]}):EditorialTracking{
 const {sessions,assets}=input;
 const latest=(kind:string,n?:number)=>input.reviews.filter(r=>r.editorialReview?.kind===kind&&(n===undefined||r.editorialReview?.chapterNumber===n)).sort((a,b)=>b.editorialReview!.version-a.editorialReview!.version)[0];
 const crudo=input.mode==='crudo_chapter';
 const chapters=input.numbers.map(number=>{const r=latest('chapter',number),raw=input.rawChapters?.find(c=>c.number===number);return {number,version:r?'v'+r.editorialReview!.version:'—',state:r?.status??(crudo?!raw?.received?'awaiting_source':raw.started?'editing':'received':'draft')};});
 const allChapters=chapters.length>0&&chapters.every(c=>c.state==='approved')&&(!crudo||input.scopeConfirmed===true);
 const structure=!sessions.some(s=>s.tipo==='estructura')||assets.some(a=>a.slot==='structure_proposal');
 const interviews=sessions.length>0&&sessions.every(s=>s.realizada&&s.videoUrl&&s.notasGeminiUrl)&&structure;
 const kit=KIT_SLOTS.every(slot=>assets.some(a=>a.slot===slot));
 const manuscript=latest('manuscript')?.status==='approved',titles=latest('titles');
 const approvedTitle=titles?.status==='approved'?titles.editorialResponse?.selectedTitle??null:null;
 if(input.mode==='crudo_manuscript'){
  const requirements=[{label:'Tripa completa entregada por el Autor',satisfied:!!input.rawManuscript},{label:'Preliminares incluidos o entregados por el Autor',satisfied:!!input.preliminariesComplete},{label:'Tripa editada aprobada por el Autor',satisfied:manuscript},{label:'Un título final aprobado por el Autor',satisfied:!!approvedTitle}];
  const complete=requirements.every(r=>r.satisfied),review=latest('manuscript');
  const status=complete?['Completada fase','Completada fase']:!input.rawManuscript?['Esperando la tripa completa del Autor','Preparando la tripa completa para entregarla al Editor']:!input.preliminariesComplete?['Esperando los preliminares del Autor','Preparando los preliminares para entregarlos al Editor']:!manuscript?review?.status==='pending'?['Esperando aprobación de la tripa editada','Revisando la tripa completa editada']:review?.status==='changes_requested'?['Aplicando feedback de la tripa completa','Esperando la tripa corregida para revisar o aprobar']:['Editando la tripa completa','Esperando la versión editada del Editor']:titles?.status==='pending'?['Esperando la elección de un título','Eligiendo un único título']:['Preparando nuevas propuestas de título','Esperando propuestas de título'];
  return {mode:input.mode,editorName:input.editorName,authorName:input.authorName,editorStatus:status[0]!,authorStatus:status[1]!,approvedTitle,complete,requirements,chapters:[],audioCount:0};
 }
 const requirements=[...(crudo?input.welcomeMeeting?[{label:'Reunión operativa de bienvenida realizada',satisfied:input.welcomeMeeting.realizada}]:[]:[{label:'Entrevistas y material de estructura completos',satisfied:interviews}]),{label:'Todos los capítulos aprobados',satisfied:allChapters},{label:'Kit editorial y preliminares completos',satisfied:kit},{label:'Tripa completa aprobada',satisfied:manuscript},{label:'Un título final aprobado por el Autor',satisfied:!!approvedTitle}];
 let editorStatus='',authorStatus='';
 const structureMeeting=sessions.find(s=>s.tipo==='estructura');
 const pending=structureMeeting&&(!structureMeeting.realizada||!structureMeeting.videoUrl||!structureMeeting.notasGeminiUrl||!structure)?structureMeeting:sessions.find(s=>!s.realizada||!s.videoUrl||!s.notasGeminiUrl);
 if(crudo&&input.welcomeMeeting&&!input.welcomeMeeting.realizada){editorStatus=authorStatus='Esperando la reunión operativa de bienvenida';}
 else if(!crudo&&!interviews){const label=pending?.tipo==='estructura'?'reunión de estructura':'sesión '+(pending?.numero??1);editorStatus=pending&&!pending.realizada?'En espera de '+label:!structure?'Preparando la propuesta de estructura':'Registrando grabación y resumen de Gemini';authorStatus=pending&&!pending.realizada?'En espera de '+label:'Esperando el siguiente paso de las entrevistas';}
 else if(!allChapters){
  const numbers=(state:string)=>chapters.filter(c=>c.state===state).map(c=>c.number).join(', ');
  const approved=numbers('approved'),feedback=numbers('changes_requested'),waiting=numbers('pending');
  const received=chapters.filter(c=>['received','editing'].includes(c.state)).map(c=>c.number).join(', ');
  editorStatus=(approved?'Capítulos '+approved+' aprobados. ':'')+(feedback?'Aplicando feedback de capítulos '+feedback:crudo?received?'Realizando trabajo · Capítulos '+received:waiting?'Esperando aprobación o feedback del Autor · Capítulos '+waiting:'Esperando entrega de capítulo del Autor':chapters.some(c=>c.state==='draft')?'Creando capítulos':'Esperando revisión del Autor');
  authorStatus=waiting?'Revisando capítulos '+waiting:feedback?'Esperando capítulos '+feedback+' con feedback aplicado para revisar o aprobar':crudo?received?'Esperando la edición del capítulo entregado':'Creando el siguiente capítulo para entregarlo al Editor':'Esperando capítulos para dar feedback o aprobar';
 }else if(!kit){const missingPreliminaries=crudo&&PRELIMINARY_SLOTS.some(slot=>!assets.some(a=>a.slot===slot));editorStatus=missingPreliminaries?'Esperando los preliminares del Autor':crudo?'Preparando el kit editorial':'Preparando el kit editorial y los preliminares';authorStatus=missingPreliminaries?'Preparando los preliminares para entregarlos al Editor':'Capítulos aprobados. Esperando la tripa completa';}
 else if(!manuscript){const r=latest('manuscript');editorStatus=r?.status==='pending'?'Esperando aprobación de la tripa completa':r?.status==='changes_requested'?'Aplicando feedback de la tripa completa':'Preparando la tripa completa';authorStatus=r?.status==='pending'?'Revisando la tripa completa':r?.status==='changes_requested'?'Esperando la tripa corregida para revisar o aprobar':'Esperando la tripa completa';}
 else if(!approvedTitle){editorStatus=titles?.status==='pending'?'Esperando la elección de un título':titles?.status==='changes_requested'?'Preparando nuevas propuestas de título':'Preparando entre 1 y 5 propuestas de título';authorStatus=titles?.status==='pending'?'Eligiendo un único título':'Esperando propuestas de título';}
 const complete=requirements.every(r=>r.satisfied);if(complete)editorStatus=authorStatus='Completada fase';
 return {mode:input.mode,welcomeMeeting:input.welcomeMeeting,editorName:input.editorName,authorName:input.authorName,editorStatus,authorStatus,approvedTitle,complete,requirements,chapters,audioCount:new Set(assets.filter(a=>a.slot==='audio').map(a=>a.chapterNumber)).size};
}
