export const CONTRACT_TYPES = [
 'Corrección ortotipográfica', 'Corrección ortotipográfica y de diseño', 'Edición de contenido',
 'Edición de estilo - capítulo', 'Edición de estilo - tripa completa', 'Edición de estilo - escritura fantasma',
 'Diseño editorial', 'Traducción',
] as const;
export const DESIGN_SERVICES = ['Proyecto estándar', 'Proyecto especial', 'KH'] as const;
export const EXTERNAL_CONTRACTORS = ['Mariana Salcedo', 'Andrés Robles', 'Lucía Ferrer', 'Gabriel Montes', 'Camila Duarte', 'Santiago Rivas'] as const;
export const CORRECTION_FILE_LABELS = {
 reviewed: 'Tripa completa para corregir - revisado',
 corrected: 'Tripa completa para corregir - corregido',
 report: 'Informe técnico BPG',
} as const;
export type CorrectionFileSlot = keyof typeof CORRECTION_FILE_LABELS;
export interface CorrectionStoredFile {driveFileId:string;revisionId:string;mimeType:string;name:string;omitUpload?:boolean;uploadKey?:string}
export interface CorrectionContractSnapshot {
 specialistId:string;specialistName:string;contractTypes:string[];contractor:string;designService:string|null;
 title:string;subtitle:string;author:string;days:number;startDate:string;endDate:string;pages:number|null;observations:string;
 approvalId:string;documentId:string|null;approvedVersion:number;developmentOmitted:boolean;sourceKind?:'author'|'editorial_approval';
}
export interface CorrectionContractContext {
 specialist:string;title:string;subtitle:string;author:string;pages:number|null;approvalId:string;approvedVersion:number;developmentOmitted:boolean;sourceKind?:'author'|'editorial_approval';
}
export interface CorrectionContractStatus {
 id:string;correctionId:string;state:'waiting_contract'|'in_progress'|'completed';snapshot:CorrectionContractSnapshot;
 files:Partial<Record<CorrectionFileSlot,CorrectionStoredFile>>;sourceAvailable:boolean;mailSentAt:string|null;
 correctorUrl:string|null;talentPreviewUrl?:string;mailConfigured:boolean;
}
export function contractEndDate(start:string,days:number) {
 const date=new Date(start+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+days-1);return date.toISOString().slice(0,10);
}
