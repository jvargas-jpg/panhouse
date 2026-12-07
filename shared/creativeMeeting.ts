export type CreativeSubtitleMode = 'pending' | 'none' | 'custom';
export interface CreativeMeetingInput {
 meetingAt:string; hasBrandManual:boolean; socialNetworks:Partial<Record<'x'|'instagram'|'facebook'|'linkedin'|'tiktok'|'youtube',string>>;
 synopsis:string; subtitleMode:CreativeSubtitleMode; subtitle?:string; examplesText?:string;
 references:{name:string;contentBase64:string}[];
}
export interface CreativeMeetingData extends Omit<CreativeMeetingInput,'references'> {authorName:string;bookTitle:string}
export interface CreativeMeetingFile {id:string;name:string;kind:'reference'|'brand_manual';size:number;url:string;createdAt:string}
export interface CreativeMeetingRecord extends CreativeMeetingData {requestId:string;projectId:string;files:CreativeMeetingFile[]}
export interface CreativeMeetingDefaults {authorName:string;bookTitle:string;socialNetworks:CreativeMeetingInput['socialNetworks'];subtitle:string|null}
