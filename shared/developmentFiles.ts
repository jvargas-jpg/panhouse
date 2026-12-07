// Explicit markers for development steps completed without uploading content.
export const OMITTED_FILE_PREFIX = 'development-omitted:';
export function omittedFileId(folderId: string) { return OMITTED_FILE_PREFIX + folderId; }
export function isOmittedFileId(id: string) { return id.startsWith(OMITTED_FILE_PREFIX); }
export function omittedFileUrl(folderId: string) {
  return `https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}#panhouse-development-omitted`;
}
export function isOmittedFileUrl(url: string | null | undefined) {
  return !!url?.endsWith('#panhouse-development-omitted');
}
