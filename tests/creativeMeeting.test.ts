import {entregarSelloDePrueba} from './helpers/fixtures.js';
import {randomUUID} from 'node:crypto';
import {afterAll,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import {eq} from 'drizzle-orm';
import {db} from '../server/db/client.js';
import {autores,creativeMeetingFiles,creativeMeetingForms,direccionesCreativas,notificaciones,proyectos,servicios,solicitudesArea} from '../server/db/schema/index.js';
import {buildApp} from '../server/app.js';
import {createSession} from '../server/helpers/session.js';
import {getCreativeWorkDetail} from '../server/helpers/creativeLeader.js';
import {getCreativeProjectDetail} from '../server/helpers/creativePortfolio.js';
import {crearAutor,crearProyectoDePrueba,crearUsuario} from './helpers/fixtures.js';
import {limpiarBaseDeDatos} from './helpers/db.js';
import type {CreativeMeetingInput} from '../shared/creativeMeeting.js';
import {evaluarGateTituloAprobado} from '../server/helpers/gates.js';
const drive=vi.hoisted(()=>vi.fn(()=>{throw Error('Creative meeting attachments must not use Drive');}));
vi.mock('../server/modules/integrations/google-drive/corporate.js',()=>({withCorporateDrive:drive}));
const app=buildApp();beforeAll(()=>app.ready());afterAll(()=>app.close());beforeEach(async()=>{await limpiarBaseDeDatos();drive.mockClear();});
const input:CreativeMeetingInput={meetingAt:'2026-12-12T15:30:00-04:00',hasBrandManual:true,socialNetworks:{instagram:'@autora',linkedin:'autora'},synopsis:'Una historia sobre los caminos que elegimos.',subtitleMode:'pending',examplesText:'Una cubierta sobria con colores cálidos.',references:[{name:'ejemplo.txt',contentBase64:Buffer.from('Referencia visual del Autor').toString('base64')}]};
async function fixture(){
 const specialist=await crearUsuario('especialista'),leader=await crearUsuario('lider_creativo'),otherLeader=await crearUsuario('lider_creativo'),outsider=await crearUsuario('especialista');
 const p=await crearProyectoDePrueba({especialistaId:specialist.id});await db.update(servicios).set({codigo:'SE'}).where(eq(servicios.id,p.servicioId));await db.update(proyectos).set({tituloDefinitivo:'La historia acordada',subtituloDefinitivo:null}).where(eq(proyectos.id,p.id));
 await db.update(autores).set({nombre:'Autora del proyecto',redesSociales:{instagram:'@original'}}).where(eq(autores.id,p.autorId));
 const otherAuthor=await crearAutor();const author=await crearUsuario('autor',p.autorId),foreignAuthor=await crearUsuario('autor',otherAuthor.id);
 await entregarSelloDePrueba(p.id);
 const cookies=new Map(await Promise.all([specialist,leader,otherLeader,outsider,author,foreignAuthor].map(async u=>[u.id,'panhouse_sid='+await createSession(u.id)] as const)));
 const call=(method:'GET'|'POST'|'PATCH',url:string,user=specialist.id,payload?:unknown)=>app.inject({method,url:'/api'+url,headers:{cookie:cookies.get(user)??''},...(payload?{payload:payload as object}:{})});
 const create=(data:unknown=input)=>call('POST',`/proyectos/${p.id}/direccion-creativa`,specialist.id,data);
 return {p,specialist,leader,otherLeader,outsider,author,foreignAuthor,call,create};
}
describe('Formulario y archivos privados de reunión creativa',()=>{
 it('autocompleta datos del proyecto, guarda el formulario, y lo conserva al aceptar la solicitud',async()=>{
  const f=await fixture();
  const defaults=await f.call('GET',`/proyectos/${f.p.id}/reunion-creativa/formulario`);expect(defaults.statusCode,defaults.body).toBe(200);expect(defaults.json()).toMatchObject({authorName:'Autora del proyecto',bookTitle:'La historia acordada',socialNetworks:{instagram:'@original'}});
  expect((await f.call('GET',`/proyectos/${f.p.id}/reunion-creativa/formulario`,f.outsider.id)).statusCode).toBe(404);
  const r=await f.create();expect(r.statusCode,r.body).toBe(201);const id=r.json().id;
  const detail=await f.call('GET',`/direccion-creativa/solicitudes/${id}`,f.leader.id);expect(detail.statusCode,detail.body).toBe(200);expect(detail.json().meetingForm).toMatchObject({synopsis:input.synopsis,hasBrandManual:true,socialNetworks:input.socialNetworks,subtitleMode:'pending',authorName:'Autora del proyecto',bookTitle:'La historia acordada'});
  expect(detail.json().meetingForm.files).toHaveLength(1);expect(detail.json().canAccept).toBe(true);
  expect((await f.create()).json().id).toBe(id);expect(await db.select().from(creativeMeetingForms)).toHaveLength(1);expect(await db.select().from(creativeMeetingFiles)).toHaveLength(1);
  expect((await db.select().from(notificaciones)).filter(n=>n.usuarioDestinoId===f.author.id)).toHaveLength(1);
  expect((await f.call('POST',`/direccion-creativa/solicitudes/${id}/aceptar`,f.leader.id,{})).statusCode).toBe(200);
  expect((await getCreativeWorkDetail(id,f.leader.id)).meetingForm?.synopsis).toBe(input.synopsis);
  expect((await getCreativeProjectDetail(f.p.id,f.leader.id)).meetingForm?.files).toHaveLength(1);
  expect((await db.select().from(direccionesCreativas))[0]).toMatchObject({fechaReunion:'2026-12-12',reunionRealizada:false});expect(drive).not.toHaveBeenCalled();
 });
 it('muestra la tarea solo al Autor vinculado y comparte su manual con el Líder Creativo autorizado',async()=>{
  const f=await fixture(),r=await f.create();expect(r.statusCode,r.body).toBe(201);const id=r.json().id;
  const meetings=await f.call('GET','/autor/creative-meetings',f.author.id);expect(meetings.json().meetings).toHaveLength(1);expect((await f.call('GET','/autor/creative-meetings',f.foreignAuthor.id)).json().meetings).toHaveLength(0);
  const payload={file:{name:'Manual.pdf',contentBase64:Buffer.from('%PDF-1.4\nManual de identidad').toString('base64')},uploadKey:randomUUID()};
  expect((await f.call('POST',`/autor/creative-meetings/${id}/brand-manual`,f.foreignAuthor.id,payload)).statusCode).toBe(404);
  const upload=await f.call('POST',`/autor/creative-meetings/${id}/brand-manual`,f.author.id,payload);expect(upload.statusCode,upload.body).toBe(200);
  expect((await f.call('POST',`/autor/creative-meetings/${id}/brand-manual`,f.author.id,payload)).json().id).toBe(upload.json().id);expect(await db.select().from(creativeMeetingFiles)).toHaveLength(2);
  const detail=(await f.call('GET',`/direccion-creativa/solicitudes/${id}`,f.leader.id)).json(),manual=detail.meetingForm.files.find((a:{kind:string})=>a.kind==='brand_manual');
  const url=manual.url.replace('/api',''),download=await f.call('GET',url,f.leader.id);expect(download.statusCode,download.body).toBe(200);expect(download.headers['content-disposition']).toContain('attachment');expect(download.body).toContain('%PDF-1.4');
  expect((await f.call('GET',url,f.outsider.id)).statusCode).toBe(403);expect((await f.call('GET',url,f.foreignAuthor.id)).statusCode).toBe(403);
  const authorFiles=(await f.call('GET','/autor/creative-meetings',f.author.id)).json().meetings[0].files,authorUrl=authorFiles.find((a:{kind:string})=>a.kind==='brand_manual').url.replace('/api','');
  expect((await f.call('GET',authorUrl,f.author.id)).statusCode).toBe(200);expect((await f.call('GET',authorUrl,f.foreignAuthor.id)).statusCode).toBe(404);
  await f.call('POST',`/direccion-creativa/solicitudes/${id}/aceptar`,f.leader.id,{});expect((await f.call('GET',url,f.otherLeader.id)).statusCode).toBe(403);expect((await f.call('GET',url,f.leader.id)).statusCode).toBe(200);expect(drive).not.toHaveBeenCalled();
 });
 it.each(['pending','none','custom'] as const)('admite subtítulo %s y no pide manual cuando se marca No',async mode=>{
  const f=await fixture();const r=await f.create({...input,hasBrandManual:false,subtitleMode:mode,...(mode==='custom'?{subtitle:'El subtítulo elegido'}:{}),references:[]});expect(r.statusCode,r.body).toBe(201);
  expect((await f.call('GET','/autor/creative-meetings',f.author.id)).json().meetings).toHaveLength(0);
  const upload=await f.call('POST',`/autor/creative-meetings/${r.json().id}/brand-manual`,f.author.id,{file:{name:'manual.txt',contentBase64:Buffer.from('Manual de marca').toString('base64')},uploadKey:randomUUID()});expect(upload.statusCode,upload.body).toBe(409);
  const accepted=await f.call('POST',`/direccion-creativa/solicitudes/${r.json().id}/aceptar`,f.leader.id,{});expect(accepted.statusCode,accepted.body).toBe(200);
  const meeting=await f.call('PATCH',`/direccion-creativa/${r.json().id}/reunion`,f.leader.id,{fecha:'2026-12-12',realizada:true});expect(meeting.statusCode,meeting.body).toBe(409);
  const portfolio=await getCreativeProjectDetail(f.p.id,f.leader.id);expect(portfolio.summary.creativeState).toBe('MEETING');expect(portfolio.summary.currentWorkItem).toBeNull();
  const [savedProject]=await db.select().from(proyectos).where(eq(proyectos.id,f.p.id));expect(evaluarGateTituloAprobado(savedProject!).desbloqueado).toBe(mode!=='pending');
 });
 it('valida datos y archivos, impide suplantar los campos automáticos y revierte una carga inválida',async()=>{
  const f=await fixture();for(const data of [{},{...input,hasBrandManual:'si'},{...input,meetingAt:'mañana'},{...input,subtitleMode:'custom'},{...input,authorName:'Otro autor'},{...input,bookTitle:'Otro libro'},{...input,references:[{name:'referencia.pdf',contentBase64:Buffer.from('Esto no es un PDF').toString('base64')}]}]){const r=await f.create(data);expect(r.statusCode,r.body).toBe(400);}
  expect(await db.select().from(creativeMeetingForms)).toHaveLength(0);expect(await db.select().from(creativeMeetingFiles)).toHaveLength(0);expect(await db.select().from(solicitudesArea)).toHaveLength(0);expect(drive).not.toHaveBeenCalled();
 });
});
