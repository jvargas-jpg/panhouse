import { describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { connectAuthorPortalLive } from './authorPortalLive';

class FakeSource extends EventTarget {close=vi.fn();}
describe('Portal autor conectado al backend',()=>{
 it('reconsulta la vista activa en cuanto llega un cambio, sin reloj de polling',async()=>{
  const cache=new QueryClient({defaultOptions:{queries:{retry:false}}}),source=new FakeSource();
  let backend={meetings:[] as string[]};
  const observer=new QueryObserver(cache,{queryKey:['author-portal','author','/meetings'],queryFn:async()=>backend});
  const unsubscribe=observer.subscribe(()=>{}),disconnect=connectAuthorPortalLive(cache,()=>source as unknown as EventSource);
  try{
   await vi.waitFor(()=>expect(observer.getCurrentResult().data).toEqual({meetings:[]}));
   backend={meetings:['https://meet.google.com/abc-defg-hij']};source.dispatchEvent(new Event('change'));
   await vi.waitFor(()=>expect(observer.getCurrentResult().data).toEqual(backend));
   backend={meetings:[]};source.dispatchEvent(new Event('change'));
   await vi.waitFor(()=>expect(observer.getCurrentResult().data).toEqual({meetings:[]}));
  }finally{disconnect();unsubscribe();cache.clear();}
 });
 it('al conectar o reconectar sincroniza los cambios perdidos y al salir cierra la conexión',async()=>{
  const cache=new QueryClient(),source=new FakeSource(),invalidate=vi.spyOn(cache,'invalidateQueries');
  const create=vi.fn(()=>source as unknown as EventSource),disconnect=connectAuthorPortalLive(cache,create);
  try{
   expect(create).toHaveBeenCalledWith('/api/autor/events');source.dispatchEvent(new Event('ready'));
   expect(invalidate).toHaveBeenCalledWith({queryKey:['author-portal']});expect(invalidate).toHaveBeenCalledWith({queryKey:['notificaciones']});
   invalidate.mockClear();source.dispatchEvent(new Event('ready'));expect(invalidate).toHaveBeenCalledTimes(2);
   disconnect();invalidate.mockClear();source.dispatchEvent(new Event('change'));expect(invalidate).not.toHaveBeenCalled();expect(source.close).toHaveBeenCalledOnce();
  }finally{cache.clear();}
 });
});
