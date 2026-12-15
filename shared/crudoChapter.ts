export const isCrudoChapter=(code:string|null|undefined,subtype:string|null|undefined)=>code==='CR'&&subtype?.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase()==='capitulo';
export interface RawChapterSubmission {
 requestKey:string;fileId:string;name:string;mimeType:string;revisionId:string;
 submittedAt:string;submittedBy:string;omitUpload?:true;finalChapter?:true;
}
export interface EditorialWelcomeMeeting {
 id:string;fechaHora:string|null;duracionMinutos:number|null;meetUrl:string|null;realizada:boolean;
 change?:{id:string;proposedBy:'editor'|'autor';fechaHora:string;motivo:string|null};
}
export interface RawChapterSummary {number:number;source:RawChapterSubmission|null;state:string;approvalId?:string|null}
export interface CrudoAuthorProgress {
 scopeConfirmed:boolean;chapters:RawChapterSummary[];nextNumber:number|null;canSubmit:boolean;
 rawChaptersComplete:boolean;canSubmitPreliminaries:boolean;blockedReason:string|null;
 preliminaries:import('./editorialAssets.js').EditorialAsset[];
}
export function rawChapterScope(chapters:{numero:number;crudoAutor?:RawChapterSubmission|null}[],agreed:string|null|undefined){
 const exact=/^\d+$/.test(agreed?.trim()??'')?Number(agreed):0;
 const final=chapters.find(c=>c.crudoAutor?.finalChapter)?.numero??0;
 const count=exact>0&&exact<=200?exact:final;
 return {confirmed:count>0,numbers:[...new Set([...chapters.map(c=>c.numero),...Array.from({length:count},(_,i)=>i+1)])].sort((a,b)=>a-b)};
}
