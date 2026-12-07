export const CHAT_LIMITS = { image: 20 * 1024 ** 2, audio: 50 * 1024 ** 2, video: 200 * 1024 ** 2 } as const;
export type MediaKind = keyof typeof CHAT_LIMITS;
export function mediaKind(mime: string): MediaKind | null {
 if (['image/jpeg','image/png','image/webp','image/gif'].includes(mime)) return 'image';
 if (['audio/mpeg','audio/mp4','audio/ogg','audio/webm','audio/wav','audio/x-wav'].includes(mime)) return 'audio';
 if (['video/mp4','video/webm','video/ogg','video/quicktime'].includes(mime)) return 'video';
 return null;
}
export interface ChatContact { id:string; name:string; online:boolean; canSend:boolean; unread:number; lastMessage:string|null; lastAt:string|null; projects:{id:string;title:string;current:boolean}[] }
export interface ChatAttachment { id:string; name:string; mime:string; size:number; kind:MediaKind; url:string }
export interface ChatMessage { id:number; mine:boolean; text:string; sentAt:string; attachments:ChatAttachment[] }
export interface ChatPage { messages:ChatMessage[]; hasMore:boolean; peerReadThrough:number }
