/** Initial Specialist files. The saved URL always points to the imported/uploaded project file. */
export const INITIAL_PREPARATION_DOCUMENTS = [
 {campo:'grabacion',field:'grabacionUrl',label:'Grabación de la reunión operativa',video:true},
 {campo:'resumenGemini',field:'resumenGeminiUrl',label:'Resumen de Gemini de la reunión operativa',video:false},
 {campo:'minuta',field:'minutaUrl',label:'Minuta de la reunión de bienvenida',video:false},
 {campo:'diagnosticoLibro',field:'diagnosticoLibroUrl',label:'Diagnóstico inicial del libro',video:false},
 {campo:'diagnosticoAutor',field:'diagnosticoAutorUrl',label:'Diagnóstico inicial del autor',video:false},
 {campo:'cuadroRetos',field:'cuadroRetosUrl',label:'Cuadro de retos',video:false},
 {campo:'cronograma',field:'cronogramaUrl',label:'Cronograma del proyecto',video:false},
] as const;
export const PREPARATION_DOCUMENT_FIELDS = {
 ...Object.fromEntries(INITIAL_PREPARATION_DOCUMENTS.map(d=>[d.campo,d.field])) as {[D in typeof INITIAL_PREPARATION_DOCUMENTS[number] as D['campo']]:D['field']},
 // Preserved for historical clients; these are no longer initial-file requirements.
 cronogramaEntrevistasEf:'cronogramaEntrevistasEfUrl',estructuraPreliminares:'estructuraPreliminaresUrl',solicitudInformacionAutor:'solicitudInformacionAutorUrl',
} as const;
export type PreparationDocumentCampo = keyof typeof PREPARATION_DOCUMENT_FIELDS;
export const DOCUMENT_UPLOAD_LIMIT = 20*1024*1024;
export const VIDEO_UPLOAD_LIMIT = 500*1024*1024;
export const DOCUMENT_ACCEPT = '.pdf,.doc,.docx,.xlsx,.xls,.txt,.odt,.rtf';
export const VIDEO_ACCEPT = '.mp4,.webm,.mov,.mkv';
