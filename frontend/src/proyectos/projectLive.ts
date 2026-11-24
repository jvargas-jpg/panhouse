import type { QueryClient } from '@tanstack/react-query';

export function connectProjectLive(cache:QueryClient,id:string,createSource:(url:string)=>EventSource=url=>new EventSource(url)) {
 const source=createSource('/api/proyectos/'+id+'/events');
 let disposed=false;
 const refresh=()=>{
  if(disposed)return;
  void cache.invalidateQueries({queryKey:['proyecto',id]});
  void cache.invalidateQueries({queryKey:['notificaciones']});
  void cache.invalidateQueries({queryKey:['extraccion',id]});
 };
 source.addEventListener('ready',refresh);source.addEventListener('change',refresh);
 return ()=>{disposed=true;source.removeEventListener('ready',refresh);source.removeEventListener('change',refresh);source.close();};
}
