import type { Notificacion, Rol } from '../types/api';

export type NotificationKind = 'contract' | 'payment' | 'review' | 'assignment' | 'approval' | 'project' | 'update';
export function notificationPresentation(n: Notificacion) {
  // These labels describe the content; they do not invent urgency or workflow state.
  const text = n.mensaje.toLocaleLowerCase('es');
  if (/contrat/.test(text)) return { kind: 'contract' as const, label: 'Contrato', title: /actualiz|cambio/.test(text) ? 'Cambio en el contrato' : 'Novedad del contrato' };
  if (/pago|solvencia|moneda|saldo/.test(text)) return { kind: 'payment' as const, label: 'Pagos', title: /sobrepago/.test(text) ? 'Revisar sobrepago' : 'Novedad de pagos' };
  if (/ajustes|cambios|devolvi|devuelt|rechaz/.test(text)) return { kind: 'review' as const, label: 'Revisión', title: 'Hay observaciones para revisar' };
  if (n.decisionId) return { kind: 'review' as const, label: 'Decisión', title: 'Una decisión necesita revisión' };
  if (/aprob/.test(text)) return { kind: 'approval' as const, label: 'Aprobaciones', title: 'Novedad de una aprobación' };
  if (n.editorialRequestId || /asign|solicitud/.test(text)) return { kind: 'assignment' as const, label: 'Equipo', title: 'Novedad en una gestión' };
  if (/nuevo proyecto|proyecto creado|proyecto registrado/.test(text)) return { kind: 'project' as const, label: 'Proyectos', title: 'Un nuevo proyecto en el flujo' };
  return { kind: 'update' as const, label: 'Actividad', title: 'Actualización de tu equipo' };
}

export function notificationTarget(n: Notificacion, role?: Rol): string | null {
  // Only local paths are valid destinations; respect the source's exact section.
  if (n.targetPath && /^\/(?!\/)[^\\\x00-\x1f]*$/.test(n.targetPath)) return n.targetPath;
  if (n.decisionId) return role === 'jefe_area' ? `/?vista=decisiones&decision=${n.decisionId}` : `/decisiones/${n.decisionId}/responder`;
  if (role === 'jefe_edicion') return n.editorialRequestId ? `/?vista=asignaciones&request=${n.editorialRequestId}` : '/?vista=asignaciones&tab=all';
  if (role === 'editor') return n.proyectoId ? `/?vista=mi-trabajo&project=${n.proyectoId}` : '/?vista=mi-trabajo';
  if (n.proyectoId) return `/proyectos/${n.proyectoId}${role === 'comercial' ? '/ingreso-comercial' : ''}`;
  return null;
}

export function notificationAction(target: string) {
  if (target.startsWith('/comercial/pagos')) return 'Revisar pagos';
  if (target.includes('/ingreso-comercial')) return 'Abrir ficha comercial';
  if (target.includes('decision')) return 'Revisar decisión';
  if (/solicitudes|request=/.test(target)) return 'Ver solicitud';
  if (target.includes('asignaciones')) return 'Ver asignación';
  if (target.includes('validacion=')) return 'Revisar entrega';
  if (target.startsWith('/proyectos/')) return 'Ver proyecto';
  return 'Ver detalle';
}

export function notificationDateGroup(value: string, now = new Date()): 'Hoy' | 'Ayer' | 'Anteriores' {
  const key = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas' }).format(d);
  if (key(new Date(value)) === key(now)) return 'Hoy';
  if (key(new Date(value)) === key(new Date(now.getTime() - 86_400_000))) return 'Ayer';
  return 'Anteriores';
}

export function notificationTime(value: string, now = new Date()) {
  const group = notificationDateGroup(value, now);
  const time = new Intl.DateTimeFormat('es-VE', { timeZone: 'America/Caracas', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
  if (group === 'Hoy') return `Hoy, ${time}`;
  if (group === 'Ayer') return `Ayer, ${time}`;
  return new Intl.DateTimeFormat('es-VE', { timeZone: 'America/Caracas', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(value));
}
