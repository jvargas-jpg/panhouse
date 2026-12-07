import type { AuthorJourney, AuthorJourneyPhase, AuthorJourneyState, AuthorJourneyStep } from '../../../shared/authorJourney';

export interface JourneyMapNode {
 id:string; label:string; description:string; state:AuthorJourneyState;
 steps:AuthorJourneyStep[]; currentDetail:string|null; x:number; y:number;
}
export interface JourneyMapEdge {from:string;to:string}
export interface JourneyMap {nodes:JourneyMapNode[];edges:JourneyMapEdge[];height:number}
const qualityIds=new Set(['calidad','validacion_cubierta','validadores','soporte_editorial']);
const publicationIds=new Set(['lanzamiento','impresion','distribucion','publicacion']);
const coverStep=(s:AuthorJourneyStep)=>/^cover(?:_|:|$)/.test(s.id)||/cubierta|portada/i.test(s.label);
function stateOf(steps:AuthorJourneyStep[],phases:AuthorJourneyPhase[]):AuthorJourneyState {
 const states=[...steps.map(s=>s.state),...phases.map(p=>p.state)];
 if(states.length&&states.every(s=>s==='completed'))return 'completed';
 return (['active','waiting','blocked','pending'] as const).find(state=>states.includes(state))??'pending';
}
/** A public overview: keep real states, collapse task text and show the editorial fork explicitly. */
export function authorJourneyMap(journey:AuthorJourney):JourneyMap {
 const nodes:JourneyMapNode[]=[],edges:JourneyMapEdge[]=[];
 let y=24,tail:string[]=[];
 const make=(id:string,label:string,description:string,steps:AuthorJourneyStep[],phases:AuthorJourneyPhase[]=[])=>({id,label,description,steps,state:stateOf(steps,phases),currentDetail:steps.find(s=>s.state==='active'||s.state==='waiting')?.detail??null,x:300,y:0});
 const append=(node:JourneyMapNode,x=300,at=y,parents=tail)=>{
  node.x=x;node.y=at;nodes.push(node);parents.forEach(from=>edges.push({from,to:node.id}));return node.id;
 };
 const sequential=(node:JourneyMapNode)=>{tail=[append(node)];y+=56;};
 const prep=journey.phases.find(p=>p.id==='preparacion_inicial');
 if(prep){
  const used=new Set<string>();
  const groups:[string,string,string,(s:AuthorJourneyStep)=>boolean][]=[
   ['inicio','Inicio','Aquí el Especialista recibe tu proyecto y comienza a prepararlo.',s=>['welcome','preparation-record'].includes(s.id)],
   ['carpetas','Carpetas','Aquí el Especialista crea y organiza las carpetas de tu libro.',s=>s.id==='folders'],
   ['reunion','Primera reunión','Aquí tienes el primer encuentro con tu Especialista para preparar el trabajo contigo.',s=>s.id==='first-meeting'],
   ['archivos','Archivos','Aquí el Especialista sube los archivos de tu primera reunión.',s=>s.id.startsWith('initial:')],
   ['entrevistas','Entrevistas','Aquí se acuerdan y registran las fechas de tus entrevistas.',s=>s.id==='schedule'],
   ['editor','Tu editor','Aquí se asigna el Editor que trabajará contigo en tu libro.',s=>s.id==='editor'],
  ];
  for(const [id,label,description,match] of groups){const steps=prep.steps.filter(match);if(!steps.length)continue;steps.forEach(s=>used.add(s.id));sequential(make(id,label,description,steps));}
  const other=prep.steps.filter(s=>!used.has(s.id));if(other.length)sequential(make('preparacion','Preparación','Aquí el Especialista prepara lo necesario para comenzar tu libro.',other));
 }
 const editing=journey.phases.filter(p=>p.id==='edicion');
 if(editing.length)sequential(make('edicion','Edición','Aquí intercambias feedback con tu Editor: revisas sus entregas y él aplica tus comentarios.',editing.flatMap(p=>p.steps),editing));
 const correction=journey.phases.filter(p=>p.id==='correccion');
 const creative=journey.phases.filter(p=>['direccion_creativa','revision_interna_cubierta'].includes(p.id));
 const design=journey.phases.filter(p=>p.id==='diseno');
 const coverSteps=design.flatMap(p=>p.steps.filter(coverStep)),layoutSteps=design.flatMap(p=>p.steps.filter(s=>!coverStep(s)));
 const correctionNode=correction.length?make('correccion','Corrección','Aquí se revisa y corrige el texto. Este trabajo avanza en paralelo a la creación de tu portada.',correction.flatMap(p=>p.steps),correction):null;
 const coverNode=creative.length||coverSteps.length?make('portada','Portada','Aquí se crea tu portada y revisas las propuestas.'+(correction.length?' Esta rama avanza en paralelo a Corrección.':''),[...creative.flatMap(p=>p.steps),...coverSteps],creative):null;
 const layoutNode=layoutSteps.length?make('diagramacion','Diagramación','Aquí se prepara el interior del libro: primero la muestra y después la diagramación del texto corregido.',layoutSteps):null;
 if(correctionNode&&coverNode){
  const origin=[...tail],branchY=y+10;
  const left=append(correctionNode,150,branchY,origin),right=append(coverNode,450,branchY,origin);
  tail=[layoutNode?append(layoutNode,150,branchY+60,[left]):left,right];y=branchY+(layoutNode?132:76);
 }else{
  if(correctionNode)sequential(correctionNode);
  if(coverNode)sequential(coverNode);
  if(layoutNode)sequential(layoutNode);
 }
 const quality=journey.phases.filter(p=>qualityIds.has(p.id));
 if(quality.length)sequential(make('calidad','Calidad','Las ramas se reúnen aquí. Calidad, Validadores y Soporte editorial son esta misma etapa de revisión del libro y su cubierta.',quality.flatMap(p=>p.steps),quality));
 const handled=new Set(['preparacion_inicial','edicion','correccion','direccion_creativa','revision_interna_cubierta','diseno',...qualityIds,...publicationIds]);
 for(const phase of journey.phases.filter(p=>!handled.has(p.id))){
  const digital=phase.id==='soporte_digital';
  sequential(make(phase.id,digital?'Soporte digital':phase.label,digital?'Aquí se preparan los archivos y formatos digitales para publicar tu libro.':phase.summary,phase.steps,[phase]));
 }
 const publication=journey.phases.filter(p=>publicationIds.has(p.id));
 if(publication.length)sequential(make('publicacion','Publicación','Aquí se coordinan la publicación, impresión, lanzamiento y distribución que incluye tu proyecto.',publication.flatMap(p=>p.steps),publication));
 return {nodes,edges,height:Math.max(130,y+25)};
}
