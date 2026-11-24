import { describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { connectProjectLive } from './projectLive';
class FakeSource extends EventTarget {close=vi.fn();}
describe('Actualización del proyecto desde el backend',()=>{
 it('reconsulta al recibir una asignación y mantiene aislados otros proyectos',async()=>{
  const cache=new QueryClient({defaultOptions:{queries:{retry:false}}}),source=new FakeSource();
  let backend={editor:null as string|null};
  const observer=new QueryObserver(cache,{queryKey:['proyecto','own','command-center'],queryFn:async()=>backend});
  cache.setQueryData(['proyecto','foreign','command-center'],{editor:'Otro'});
  const unsubscribe=observer.subscribe(()=>{}),create=vi.fn(()=>source as unknown as EventSource),disconnect=connectProjectLive(cache,'own',create);
  try{
   await vi.waitFor(()=>expect(observer.getCurrentResult().data).toEqual({editor:null}));
   backend={editor:'Luis'};source.dispatchEvent(new Event('change'));
   await vi.waitFor(()=>expect(observer.getCurrentResult().data).toEqual({editor:'Luis'}));
   expect(cache.getQueryState(['proyecto','foreign','command-center'])?.isInvalidated).toBe(false);
   expect(create).toHaveBeenCalledWith('/api/proyectos/own/events');
   const invalidate=vi.spyOn(cache,'invalidateQueries');source.dispatchEvent(new Event('ready'));expect(invalidate).toHaveBeenCalledWith({queryKey:['proyecto','own']});
   disconnect();invalidate.mockClear();source.dispatchEvent(new Event('change'));expect(invalidate).not.toHaveBeenCalled();expect(source.close).toHaveBeenCalledOnce();
  }finally{disconnect();unsubscribe();cache.clear();}
 });
});
