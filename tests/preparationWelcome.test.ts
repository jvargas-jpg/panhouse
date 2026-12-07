import {describe,expect,it} from 'vitest';
import {preparationWelcome} from '../server/helpers/preparationPaths.js';
import type {GuidePath} from '../shared/projectGuide.js';
import type {PreparacionProyecto} from '../shared/operacionEspecialista.js';

const parent={id:'preparacion_inicial',waitingFor:'Jefatura de Edición',currentStep:'Solicitar Editor',steps:[],requirements:[]} as unknown as GuidePath;
const project=(received:boolean,status:string,changed=false)=>({recibidoEn:received?'2026-11-24T12:00:00Z':null,workspace:{status,contextChanged:changed}} as PreparacionProyecto);
describe('Bienvenida y carpetas independientes',()=>{
 it('comienza por la bienvenida aunque el espacio ya exista',()=>{
  expect(preparationWelcome(parent,project(false,'READY'),true,false)).toMatchObject({state:'Disponible',currentStep:'Bienvenida',canOperate:true,waitingFor:null});
 });
 it.each(['NOT_CONFIGURED','PENDING','PROVISIONING','ERROR'])('mantiene carpetas pendientes con estado %s',status=>{
  expect(preparationWelcome(parent,project(true,status),true,false)).toMatchObject({state:'En curso',currentStep:'Crear carpetas',canContinue:false});
 });
 it('se completa con recepción y carpetas listas y se reabre si cambia el espacio documental',()=>{
  expect(preparationWelcome(parent,project(true,'READY'),true,false)).toMatchObject({state:'Completado',currentStep:'Carpetas creadas',canContinue:true,requiresAction:false,waitingFor:null,action:null});
  expect(preparationWelcome(parent,project(true,'READY',true),true,false).state).toBe('En curso');
 });
});
