import type {RawChapterSubmission} from './crudoChapter.js';
import type {EditorialAsset} from './editorialAssets.js';
export const isCrudoManuscript=(code:string|null|undefined,subtype:string|null|undefined)=>code==='CR'&&subtype?.trim().toLowerCase()==='tripa';
export interface RawManuscriptSubmission extends RawChapterSubmission {preliminariesIncluded:boolean}
export interface CrudoManuscriptProgress {
 source:RawManuscriptSubmission|null;preliminariesComplete:boolean;canSubmit:boolean;canSubmitPreliminaries:boolean;
 blockedReason:string|null;preliminaries:EditorialAsset[];
 review:{id:string;status:string;version:number}|null;selectedTitle:string|null;
}
