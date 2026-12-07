import {describe,it,expect} from 'vitest';
import {nextGuideProcess} from '../shared/projectGuideNavigation.js';
import type {GuidePath} from '../shared/projectGuide.js';

const path=(id:string,state:GuidePath['state']='Disponible',preparationTask?:GuidePath['preparationTask'])=>({id,state,preparationTask});
const previous=[path('preparacion_inicial','Completado'),path('programar_extraccion','Disponible','extraction_schedule'),path('edicion','Completado')];

describe('Continuar por la línea de producción',()=>{
 for(const [current,other] of [['correccion','direccion_creativa'],['direccion_creativa','correccion']]){
  it.each(['Disponible','En curso','Esperando tercero','Bloqueado'] as const)(`desde ${current} abre ${other} si sigue %s`,state=>{
   const paths=[...previous,path('correccion',current==='correccion'?'Completado':state),path('direccion_creativa',current==='direccion_creativa'?'Completado':state),path('diseno')];
   expect(nextGuideProcess(paths,current!)).toBe(other);
  });
  it.each(['Disponible','Esperando tercero','Bloqueado'] as const)(`desde ${current}, ambas terminadas llevan a Diseño aunque esté %s`,state=>{
   const paths=[...previous,path('correccion','Completado'),path('direccion_creativa','Completado'),path('diseno',state),path('lanzamiento')];
   expect(nextGuideProcess(paths,current!)).toBe('diseno');
  });
 }
 it('omite la rama no aplicable y las fases posteriores ya terminadas',()=>{
  const paths=[...previous,path('correccion','Completado'),path('direccion_creativa','No aplica'),path('diseno','Completado'),path('calidad','Esperando tercero')];
  expect(nextGuideProcess(paths,'correccion')).toBe('calidad');
 });
 it('admite servicios sin la otra rama y no regresa a las sesiones',()=>{
  expect(nextGuideProcess([...previous,path('correccion','Completado'),path('diseno')],'correccion')).toBe('diseno');
 });
 it('desde Edición avanza a las ramas sin volver a tareas de preparación',()=>{
  expect(nextGuideProcess([...previous,path('correccion','Esperando tercero'),path('direccion_creativa')],'edicion')).toBe('correccion');
 });
 it('al terminar todo devuelve el recorrido en vez de abrir una fase anterior',()=>{
  const paths=[...previous,path('correccion','Completado'),path('direccion_creativa','Completado'),path('diseno','Completado')];
  expect(nextGuideProcess(paths,'correccion')).toBeNull();
  expect(nextGuideProcess(paths,'direccion_creativa')).toBeNull();
  expect(nextGuideProcess(paths,'desconocido')).toBeNull();
 });
});
