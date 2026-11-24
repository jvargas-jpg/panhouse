import type { QueryClient } from '@tanstack/react-query';

// Only invalidation signals travel over SSE; every screen re-reads its authorized DTO.
export function connectAuthorPortalLive(cache:QueryClient,createSource:(url:string)=>EventSource=url=>new EventSource(url)){
 const source=createSource('/api/autor/events');
 let disposed=false;
 const refresh=()=>{
  if(disposed)return;
  void cache.invalidateQueries({queryKey:['author-portal']});
  void cache.invalidateQueries({queryKey:['notificaciones']});
 };
 // Initial connection/reconnection closes any gap while the tab was disconnected.
 source.addEventListener('ready',refresh);source.addEventListener('change',refresh);
 return ()=>{disposed=true;source.removeEventListener('ready',refresh);source.removeEventListener('change',refresh);source.close();};
}
