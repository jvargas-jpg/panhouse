import { describe, expect, it } from 'vitest';
import type { GuidePath, FinalPackageGate } from '../../../shared/projectGuide';
import { finalPackageContext, guideActionTip, guideStageContext } from './guideStageContext';
const path:GuidePath={id:'correccion',label:'Corrección',state:'Disponible',currentStep:'Gestionar contrato',instruction:'Completa los datos solicitados',responsible:'Especialista',waitingFor:null,assignee:'María',canOperate:true,canContinue:false,requiresAction:true,historicalReadOnly:false,editWarning:null,requestedAt:null,assignedAt:null,waitingSince:null,dueAt:null,delivery:null,steps:[],requirements:[{id:'contrato',label:'Contrato confirmado',satisfied:false,source:'contratos_correccion'}],blockingReasons:[],action:{kind:'correction_contract',label:'Solicitar contrato'}};
describe('Orientación contextual del recorrido',()=>{
 it('identifica la acción y el contrato pendiente sin inventar fechas',()=>{
  expect(guideStageContext(path,'operate')).toMatchObject({label:'Tu siguiente acción',summary:'Solicitar contrato',responsible:'Especialista',person:'María',requirements:['Contrato confirmado']});
  expect(guideActionTip(path)).toContain('Talento Humano');
 });
 it('distingue la espera de terceros de una tarea propia',()=>{
  const result=guideStageContext({...path,state:'Esperando tercero',waitingFor:'Talento Humano'},'operate');
  expect(result).toMatchObject({tone:'waiting',responsible:'Talento Humano',requirements:[]});expect(result.summary).toContain('depende de Talento Humano');
 });
 it('prioriza el bloqueo sobre una espera anterior y elimina requisitos repetidos',()=>{
  expect(guideStageContext({...path,state:'Bloqueado',waitingFor:'Editor',blockingReasons:['Confirmar alcance','Confirmar alcance']},'operate')).toMatchObject({tone:'blocked',requirements:['Confirmar alcance']});
 });
 it('consulta de Jefatura y etapa completada no invitan a ejecutar una acción',()=>{
  expect(guideStageContext(path,'supervise')).toMatchObject({tone:'readonly',label:'En seguimiento',summary:path.instruction});
  expect(guideStageContext({...path,state:'Completado',dueAt:'2026-11-24T12:00:00Z'},'operate')).toMatchObject({tone:'done',requirements:[],dueAt:null});
 });
 it('explica que un paquete preparado aún depende de solvencia',()=>{
  const gate:FinalPackageGate={prepared:true,canPrepare:true,canRelease:false,financialSatisfied:false,financialMessage:'Pendiente de solvencia',requirements:[],configurationSource:'service_configuration'};
  expect(finalPackageContext(gate)).toMatchObject({label:'Paquete preparado',responsible:'Comercial / Cobranzas',requirements:['Pendiente de solvencia']});
 });
});
