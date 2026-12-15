import type { EditorWorkDetail } from './editorOwn.js';
import type {EditorialAsset} from './editorialAssets.js';
export type EditorialReviewKind = 'chapter' | 'manuscript' | 'titles';
export interface EditorialReviewMetadata {
  omitUpload?: true;
  kind: EditorialReviewKind;
  version: number;
  requestKey: string;
  chapterNumber?: number;
  proposedTitles?: string[];
}
export interface EditorialReviewResponse {
  omitUpload?: true;
  feedbackFile?: { id: string; name: string; url: string; mimeType: string; revisionId: string };
  selectedTitle?: string;
}
export interface EditorialReviewVersion {
  id: string;
  status: 'pending' | 'approved' | 'changes_requested' | 'cancelled';
  metadata: EditorialReviewMetadata;
  response: EditorialReviewResponse | null;
  feedback: string | null;
  requestedAt: string;
  decidedAt: string | null;
  file: { name: string; url: string } | null;
}
export interface EditorialReviewGuide {
  mode?: 'crudo_chapter' | 'crudo_manuscript';
  rawManuscript?: import('./crudoManuscript.js').RawManuscriptSubmission | null;
  scopeConfirmed?: boolean;
  rawChaptersComplete?: boolean;
  preliminariesComplete?: boolean;
  projectId: string;
  title: string;
  authors: string;
  serviceCode: string;
  currentStep: 'interviews' | 'chapters' | 'kit' | 'audio' | 'manuscript' | 'titles' | 'complete';
  assets?:EditorialAsset[];
  kitComplete?:boolean;
  audioStepContinuedAt?:string|null;
  blockedReason: string | null;
  authorHasAccount: boolean;
  chapters: { number: number; source?: import('./crudoChapter.js').RawChapterSubmission | null; latest: EditorialReviewVersion | null; history: EditorialReviewVersion[] }[];
  manuscript: EditorialReviewVersion | null;
  titles: EditorialReviewVersion | null;
  history: EditorialReviewVersion[];
  selectedTitle: string | null;
  extraction?: EditorWorkDetail['extraction'];
}
export interface EditorialReviewFile { name: string; contentBase64: string }
export interface SubmitEditorialReview {
  omitUpload?: true;
  kind: EditorialReviewKind;
  chapterNumber?: number;
  expectedVersion: number;
  requestKey: string;
  file?: EditorialReviewFile;
  driveUrl?:string;
  proposedTitles?: string[];
  chaptersConfirmed?: boolean;
}
