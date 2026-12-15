import type {EditorialReviewGuide,EditorialReviewVersion} from '../../../shared/editorialReview';
import type {GuideStageCopy} from '../proyectos/GuideStepLayout';
import type {GuideStageContext} from '../proyectos/guideStageContext';

export const EDITOR_GUIDE_STAGES:Record<EditorialReviewGuide['currentStep'],GuideStageCopy>={
 kit:{label:'KIT EDITORIAL',title:'Los detalles que completan el libro.',description:'Reúne la sinopsis, el resumen y los preliminares en sus carpetas.',tip:'Puedes subir la carpeta del kit o cargar cada documento. Cada nueva entrega conserva su versión; también se admiten imágenes.',icon:'folder'},
 audio:{label:'AUDIOCAPÍTULOS',title:'Una nueva forma de escuchar la historia.',description:'Sube los audios de las versiones finales aprobadas por el Autor.',tip:'Este paso es opcional. No necesitas subir un audio por cada capítulo para continuar.',icon:'book'},
 interviews:{label:'ENTREVISTAS',title:'Cada conversación da forma a la historia.',description:'Acompaña al Autor en la estructura y las entrevistas de su libro.',tip:'Comparte el enlace de Meet. Al terminar cada sesión, registra la grabación y las notas de Gemini.',icon:'meet'},
 chapters:{label:'CAPÍTULOS',title:'Una nueva mirada para cada capítulo.',description:'Trabaja el texto con el Autor, una entrega y una revisión a la vez.',tip:'Descarga el feedback y conserva cada versión. Continúa a la tripa cuando todos los capítulos estén aprobados.',icon:'book'},
 manuscript:{label:'TRIPA COMPLETA',title:'Toda la historia, en un solo libro.',description:'Reúne los preliminares y los capítulos aprobados para la revisión del Autor.',tip:'Los borradores y el feedback quedan dentro del sistema. Solo la tripa final aprobada se guarda en Drive.',icon:'book'},
 titles:{label:'TÍTULO DEL LIBRO',title:'Un nombre a la altura de su historia.',description:'Acompaña al Autor en la elección del título que representará su libro.',tip:'La elección del título se habilita cuando la tripa está aprobada. Las propuestas anteriores se conservan.',icon:'spark'},
 complete:{label:'EDICIÓN COMPLETADA',title:'Una historia lista para el siguiente paso.',description:'Capítulos, tripa y título aprobados para continuar el recorrido editorial.',tip:'Puedes consultar las entregas y el historial de revisiones de este proyecto.',icon:'check'},
};

export function editorGuideContext(g:EditorialReviewGuide,step:EditorialReviewGuide['currentStep'],chapter?:number):GuideStageContext {
 const base={responsible:'Editor',requirements:[] as string[]};
 if(g.blockedReason)return {...base,label:'Antes de continuar',summary:g.blockedReason,tone:'blocked',requirements:[g.blockedReason]};
 if(step==='interviews'){
  if(!g.extraction?.sesiones.length)return {...base,label:'Esperando el cronograma',summary:'El Especialista debe programar las sesiones. Aparecerán aquí cuando estén listas.',tone:'waiting',responsible:'Especialista'};
  const structure=g.extraction.sesiones.find(s=>s.tipo==='estructura');
  if(structure&&!structure.realizada)return {...base,label:'Primero, la reunión de estructura',summary:'Conduce la reunión de estructura. Después podrás subir su material y la propuesta, y continuar con las sesiones de capítulos.',tone:'active'};
  if(structure&&(!structure.videoUrl||!structure.notasGeminiUrl))return {...base,label:'Material de estructura pendiente',summary:'Registra la grabación, las notas de Gemini y la propuesta de estructura antes de pasar a las sesiones de capítulos.',tone:'active'};
  if(structure&&!g.assets?.some(a=>a.slot==='structure_proposal'))return {...base,label:'Propuesta de estructura pendiente',summary:'Sube la propuesta de estructura para continuar con las sesiones de capítulos.',tone:'active',requirements:['Propuesta de estructura registrada']};
  const completed=g.extraction.sesiones.filter(s=>s.realizada&&s.videoUrl&&s.notasGeminiUrl).length;
  return {...base,label:completed===g.extraction.sesiones.length?'Entrevistas completadas':'Tu siguiente acción',summary:`${completed} de ${g.extraction.sesiones.length} sesiones completas. ${completed===g.extraction.sesiones.length?'Puedes continuar con los capítulos.':'Conduce cada reunión y registra su material.'}`,tone:completed===g.extraction.sesiones.length?'done':'active'};
 }
 if(step==='complete')return {...base,label:'Edición completada',summary:g.mode==='crudo_manuscript'?'El Autor aprobó la tripa editada con los preliminares y eligió un título.':'El Autor aprobó los capítulos, la tripa completa y el título del libro.',tone:'done'};
 if(g.mode==='crudo_manuscript'&&step==='manuscript'){
  if(!g.rawManuscript)return {...base,label:'Esperando la tripa del Autor',summary:'El Autor entrega su tripa completa desde el portal e indica si incluye los preliminares.',tone:'waiting',responsible:'Autor'};
  if(!g.preliminariesComplete)return {...base,label:'Esperando los preliminares',summary:'El Autor indicó que sus preliminares se entregan por separado. Espera los archivos para completar la edición.',tone:'waiting',responsible:'Autor'};
 }
 if(g.mode==='crudo_chapter'&&step==='kit'&&!g.preliminariesComplete)return {...base,label:'Preliminares del Autor',summary:'El Autor debe entregar los preliminares al terminar de enviar sus capítulos. Puedes preparar la sinopsis y el resumen mientras llegan.',tone:'waiting',responsible:'Autor'};
 if(step==='kit')return {...base,label:g.kitComplete?'Kit completado':'Tu siguiente acción',summary:g.kitComplete?'Sinopsis, resumen y preliminares registrados. Continúa al paso opcional de Audiocapítulos.':'Sube los seis documentos del kit editorial y conserva sus versiones.',tone:g.kitComplete?'done':'active'};
 if(step==='audio')return {...base,label:'Paso opcional',summary:'Sube audiocapítulos de las versiones aprobadas. Puedes continuar sin audios.',tone:'active'};
 if(!g.authorHasAccount)return {...base,label:'Antes de enviar al Autor',summary:'El Autor necesita una cuenta activa para recibir y responder las revisiones.',tone:'blocked',responsible:'Especialista',requirements:['Invitar al Autor a su portal']};
 if(step==='manuscript'&&g.mode!=='crudo_manuscript'&&(!g.chapters.length||!g.chapters.every(c=>c.latest?.status==='approved')))return {...base,label:'Antes de continuar',summary:'Completa la aprobación de todos los capítulos antes de enviar la tripa.',tone:'blocked',requirements:['Todos los capítulos aprobados por el Autor']};
 if(step==='titles'&&g.manuscript?.status!=='approved')return {...base,label:'Antes de continuar',summary:'El Autor debe aprobar la tripa completa antes de elegir el título.',tone:'blocked',requirements:['Tripa completa aprobada']};
 if(g.mode==='crudo_chapter'&&step==='chapters'&&!g.chapters.find(c=>c.number===chapter)?.source)return {...base,label:'Esperando capítulo del Autor',summary:`El Autor debe entregar el capítulo ${chapter??1} desde su portal. Después podrás editarlo y enviárselo para aprobación.`,tone:'waiting',responsible:'Autor'};
 const review:EditorialReviewVersion|null=step==='chapters'?g.chapters.find(c=>c.number===chapter)?.latest??null:step==='manuscript'?g.manuscript:g.titles;
 if(review?.status==='pending')return {...base,label:'Esperando respuesta',summary:`El Autor está revisando ${step==='chapters'?'el capítulo '+chapter:step==='manuscript'?'la tripa completa':'los títulos propuestos'}. Su respuesta aparecerá aquí.`,tone:'waiting',responsible:'Autor'};
 if(review?.status==='approved')return {...base,label:'Aprobado por el Autor',summary:'Esta entrega está aprobada. Puedes consultar su historial o continuar al siguiente paso.',tone:'done'};
 return {...base,label:review?.status==='changes_requested'?'Feedback por aplicar':'Tu siguiente acción',summary:review?.status==='changes_requested'?'Revisa los comentarios del Autor y envía una nueva versión.':step==='chapters'?`Prepara el capítulo ${chapter??1} y envíalo al Autor para revisión.`:step==='manuscript'?'Sube la tripa completa para la revisión del Autor.':'Prepara entre una y cinco propuestas de título para el Autor.',tone:'active'};
}
