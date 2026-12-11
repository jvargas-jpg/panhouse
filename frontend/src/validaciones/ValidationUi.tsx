import { Link, useLocation } from 'react-router-dom';
import { RrppIcon } from '../rrpp/RrppIcons';
export function ValidationNavigation({ close }: { close?: () => void }) {
 const { search } = useLocation();
 const params = new URLSearchParams(search);
 const projects = ['proyectos','mi-trabajo','mis-proyectos','validaciones'].includes(params.get('vista') ?? '') || params.has('validacion') || params.has('workItem');
 return <nav aria-label="Navegación de Validadores">{[
  { label: 'Inicio', to: '/', icon: 'inicio', active: !projects },
  { label: 'Proyectos', to: '/?vista=proyectos', icon: 'proyectos', active: projects },
 ].map(item => <Link key={item.to} to={item.to} aria-current={item.active ? 'page' : undefined} onClick={close}><RrppIcon nombre={item.icon as 'inicio' | 'proyectos'} />{item.label}</Link>)}</nav>;
}
export function validationDate(value: string | null, full = false) {
 if (!value) return 'Sin fecha límite';
 return new Intl.DateTimeFormat('es-VE', { timeZone: 'America/Caracas', day: 'numeric', month: full ? 'long' : 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}
export function validationWaitingLabel(item: { expectedVersion?: string }) {
 return item.expectedVersion ? `Esperando ${item.expectedVersion} del diseñador` : 'Esperando archivos del diseñador';
}
