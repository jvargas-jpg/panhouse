import type {RawChapterSubmission} from './crudoChapter.js';
export interface SelloAuthorSource extends RawChapterSubmission {title:string;subtitle:string}
export interface SelloAuthorProgress {source:SelloAuthorSource|null;canSubmit:boolean;blockedReason:string|null}
