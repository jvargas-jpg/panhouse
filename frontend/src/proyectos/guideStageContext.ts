import type { FinalPackageGate, GuidePath, ProjectGuide } from '../../../shared/projectGuide';

export interface GuideStageContext {
 label: string;
 summary: string;
 tone: 'active' | 'waiting' | 'blocked' | 'done' | 'readonly';
 responsible?: string;
 person?: string | null;
 dueAt?: string | null;
 requirements: string[];
}

export function finalPackageContext(gate: FinalPackageGate): GuideStageContext {
 return {
  label: gate.canRelease ? 'Listo para liberar' : gate.prepared ? 'Paquete preparado' : gate.canPrepare ? 'Listo para preparar' : 'Antes de continuar',
  summary: gate.canRelease ? 'Comprueba los entregables y registra la liberación del paquete.' : gate.prepared ? gate.financialMessage : gate.canPrepare ? 'Los entregables requeridos están completos. Registra el paquete preparado.' : 'Reúne los entregables aprobados que exige este servicio.',
  tone: gate.canRelease || gate.canPrepare ? 'active' : 'blocked',
  responsible: gate.prepared && !gate.financialSatisfied ? 'Comercial / Cobranzas' : 'Especialista',
  requirements: [...gate.requirements.filter(r=>!r.satisfied).map(r=>r.label), ...(!gate.financialSatisfied ? [gate.financialMessage] : [])],
 };
}

/** Presentation only: permissions, blockers and clocks come from the saved workflow. */
export function guideStageContext(path: GuidePath, mode: ProjectGuide['mode']): GuideStageContext {
 const requirements = [...new Set(path.blockingReasons?.length ? path.blockingReasons : path.requirements.filter(r => !r.satisfied).map(r => r.label))];
 const base = { responsible: path.waitingFor ?? path.responsible, person: path.assignee, dueAt: path.dueAt, requirements };
 if (path.state === 'Completado') return { ...base, label: 'Etapa completada', summary: 'El registro de esta etapa está disponible para consulta. Vuelve al recorrido para elegir el siguiente proceso.', tone: 'done', requirements: [], dueAt: null };
 if (path.state === 'No aplica') return { ...base, label: 'Fuera del alcance', summary: 'Esta etapa no forma parte del servicio contratado.', tone: 'readonly', requirements: [], dueAt: null };
 if (path.state === 'Bloqueado') return { ...base, label: 'Antes de continuar', summary: 'Esta etapa se habilitará cuando se resuelvan los requisitos pendientes.', tone: 'blocked' };
 if (path.waitingFor) return { ...base, label: 'Esperando respuesta', summary: `El siguiente avance depende de ${path.waitingFor}. Puedes consultar el seguimiento o elegir otro proceso mientras llega la respuesta.`, tone: 'waiting', requirements: [] };
 if (mode === 'supervise' || path.historicalReadOnly) return { ...base, label: 'En seguimiento', summary: path.instruction, tone: 'readonly' };
 return { ...base, label: 'Tu siguiente acción', summary: path.action?.label ?? path.currentStep, tone: path.canOperate ? 'active' : 'readonly' };
}

export function guideActionTip(path: GuidePath): string | undefined {
 switch (path.action?.kind) {
  case 'request_editor': return 'Jefatura de Edición confirma al Editor. La solicitud y la asignación se reflejan aquí; continúa cuando se confirme el equipo.';
  case 'chapter_author': return `Comparte la entrega del capítulo ${path.action.chapter ?? ''} con el Autor y registra el envío. Su feedback determina la siguiente revisión.`;
  case 'brief_author': return 'Comparte el brief recibido y registra el envío al Autor. Su aprobación permite continuar con el concepto visual.';
  case 'concept_author': return 'Comprueba la revisión de RRPP antes de compartir el concepto. Registra el envío y espera la decisión del Autor.';
  case 'creative_request': return 'Comprueba los títulos definitivos y el hito editorial requerido. La solicitud se dirige al Líder Creativo.';
  case 'correction_start': return 'Define el alcance y las páginas de esta intervención antes de contactar al Corrector y gestionar su contrato.';
  case 'correction_contract': return 'Revisa los datos del Corrector y la solicitud de contrato. La confirmación corresponde a Talento Humano.';
  case 'correction_assign': return 'Con el contrato confirmado, registra la asignación y el plazo acordado con el Corrector.';
  case 'correction_review': return 'Abre el Word con control de cambios y el informe técnico. Evalúa ambos antes de cerrar la intervención.';
  case 'decision_response': return 'Responde a la información que pidió Jefatura y reenvíala. La revisión continuará sobre esa respuesta.';
  case 'validation': return 'Comprueba la versión que se revisa. Jefatura asigna al Validador; las observaciones se resuelven sobre esa misma versión.';
  case 'extraction_files': return 'El Editor que realizó la entrevista incorpora la grabación y las notas de Gemini de cada sesión.';
  default: return undefined;
 }
}
