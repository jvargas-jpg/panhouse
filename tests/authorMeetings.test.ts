import { describe, expect, it } from 'vitest';
import { currentAuthorMeetingIds, meetingDay } from '../shared/authorMeetings.js';
const session=(id:string,date:string,realizada=false,projectId='book')=>({id,fechaHora:date,realizada,projectId});
const first=session('8','2026-12-08T09:00:00-04:00'),next=session('10','2026-12-10T09:00:00-04:00');
const selected=(rows:ReturnType<typeof session>[],now:string)=>[...currentAuthorMeetingIds(rows,new Date(now))];
describe('Reunión destacada por día de Caracas',()=>{
 it('si se completan todas anticipadamente, no vuelve a ofrecer enlaces en sus fechas originales',()=>{
  const completed=[{...first,realizada:true},{...next,realizada:true}];
  for(const now of ['2026-12-05T12:00:00-04:00','2026-12-08T12:00:00-04:00','2026-12-10T12:00:00-04:00'])expect(selected(completed,now)).toEqual([]);
 });
 it('conserva la sesión del 8 antes y después de las 9, hasta el fin del día',()=>{
  for(const now of ['2026-12-08T08:59:59-04:00','2026-12-08T09:00:01-04:00','2026-12-08T23:59:59-04:00'])expect(selected([next,first],now)).toEqual(['8']);
 });
 it('avanza al cruzar medianoche de Caracas, no medianoche UTC',()=>{
  expect(meetingDay('2026-12-09T03:59:59Z')).toBe('2026-12-08');
  expect(selected([first,next],'2026-12-09T03:59:59Z')).toEqual(['8']);
  expect(selected([first,next],'2026-12-09T04:00:00Z')).toEqual(['10']);
 });
 it('si el Editor completó la sesión de hoy, espera hasta mañana para mostrar la siguiente',()=>{
  expect(selected([{...first,realizada:true},next],'2026-12-08T15:00:00-04:00')).toEqual([]);
  expect(selected([{...first,realizada:true},next],'2026-12-09T00:00:00-04:00')).toEqual(['10']);
 });
 it('una reprogramación conserva el ID y enlace de la sesión; ordena por la fecha aceptada',()=>{
  expect(selected([{...first,fechaHora:'2026-12-09T09:00:00-04:00'},next],'2026-12-09T13:00:00-04:00')).toEqual(['8']);
  expect(selected([{...first,fechaHora:'2026-12-11T09:00:00-04:00'},next],'2026-12-09T13:00:00-04:00')).toEqual(['10']);
 });
 it('la finalización de un libro no bloquea las reuniones de otro',()=>{
  expect(selected([{...first,realizada:true},next,session('other','2026-12-08T10:00:00-04:00',false,'other-book')],'2026-12-08T15:00:00-04:00')).toEqual(['other']);
 });
 it('no adelanta otra sesión del mismo día al completar la primera',()=>{
  expect(selected([{...first,realizada:true},session('afternoon','2026-12-08T16:00:00-04:00'),next],'2026-12-08T15:00:00-04:00')).toEqual([]);
 });
});
