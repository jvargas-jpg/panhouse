import { useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState, MetricCard, PageHeader, StatusBadge, Surface } from '../design-system/components';
import { RrppIcon } from '../rrpp/RrppIcons';
import { validationWorkLabel } from '../../../shared/validationWork.js';
import type { ValidationRow } from './ValidacionesPage';
import { validationDate, validationWaitingLabel } from './ValidationUi';

export const validationGuideUrl = (id: string) => '/?vista=proyectos&validacion=' + encodeURIComponent(id);
export function validationSummary(items: ValidationRow[], now = Date.now()) {
 const ready = items.filter(item => !item.waitingForDesign);
 return {
  total: items.length,
  ready: ready.length,
  waiting: items.length - ready.length,
  overdue: ready.filter(item => item.dueAt && new Date(item.dueAt).getTime() < now).length,
 };
}
function AssignmentStatus({ item }: { item: ValidationRow }) {
 return <StatusBadge tone={item.waitingForDesign ? 'neutral' : 'info'}>{item.waitingForDesign ? validationWaitingLabel(item) : 'Revisión disponible'}</StatusBadge>;
}
function AssignmentLink({ item }: { item: ValidationRow }) {
 return <article className="vw-assignment"><span className="vw-book-icon"><RrppIcon nombre="libro"/></span><div className="vw-assignment-main"><h3>{item.title}</h3><p>{item.author} · {validationWorkLabel(item)}</p><small>{item.waitingForDesign ? validationWaitingLabel(item) : `${item.version} · Ronda ${item.round}`}{item.dueAt ? ` · Entrega: ${validationDate(item.dueAt)}` : ''}</small></div><Link className="ph-button ph-button-secondary" to={validationGuideUrl(item.id)}>Abrir guía <span aria-hidden="true">→</span></Link></article>;
}
export function ValidationDashboard({ items, name }: { items: ValidationRow[]; name: string }) {
 const summary = validationSummary(items);
 const ready = items.filter(i => !i.waitingForDesign).sort((a, b) => (a.dueAt ? Date.parse(a.dueAt) : Infinity) - (b.dueAt ? Date.parse(b.dueAt) : Infinity));
 const waiting = items.filter(i => i.waitingForDesign);
 return <div className="vw-dashboard">
  <PageHeader eyebrow="Validador · Inicio" title={`Bienvenido, ${name}`} description="Tu mirada cuida cada detalle. Organiza tus revisiones y acompaña la próxima versión de cada libro." action={<Link className="ph-button ph-button-secondary" to="/?vista=proyectos">Ver proyectos <RrppIcon nombre="flecha"/></Link>}/>
  <div className="vw-metrics">
   <MetricCard icon={<RrppIcon nombre="proyectos"/>} label="Revisiones asignadas" value={summary.total} detail="Tu trabajo pendiente"/>
   <MetricCard icon={<RrppIcon nombre="proceso"/>} label="Para revisar" value={summary.ready} detail="Con archivos disponibles"/>
   <MetricCard icon={<RrppIcon nombre="actividad"/>} label="Esperando a Diseño" value={summary.waiting} detail="Pendientes de una entrega"/>
   <MetricCard icon={<RrppIcon nombre="calendario"/>} label="Plazos vencidos" value={summary.overdue} detail="Revisiones disponibles fuera de plazo"/>
  </div>
  <div className="vw-dashboard-grid"><div className="vw-panel-stack">
   <Surface><header className="vw-panel-heading"><h2><RrppIcon nombre="rapido"/>Requieren tu atención <span>{ready.length}</span></h2><Link to="/?vista=proyectos">Ver todos →</Link></header>{ready.length ? ready.slice(0, 5).map(item => <AssignmentLink key={item.id} item={item}/>) : <EmptyState title="Todo al día">No tienes revisiones disponibles pendientes.</EmptyState>}</Surface>
   <Surface><header className="vw-panel-heading"><h2><RrppIcon nombre="actividad"/>Esperando archivos <span>{waiting.length}</span></h2></header>{waiting.length ? waiting.slice(0, 3).map(item => <AssignmentLink key={item.id} item={item}/>) : <EmptyState>Las entregas pendientes de Diseño aparecerán aquí.</EmptyState>}</Surface>
  </div><aside className="vw-panel-stack">
   <section className="vw-welcome-card"><span className="vw-kicker">TU MESA DE VALIDACIÓN</span><RrppIcon nombre="libro"/><h2>Cada detalle cuenta una historia.</h2><p>Entra a un proyecto y sigue su guía. Encontrarás la versión asignada, los archivos de referencia y el siguiente paso.</p><Link to="/?vista=proyectos">Explorar mis proyectos <span aria-hidden="true">→</span></Link></section>
   <Surface className="vw-how"><h2>Tu recorrido de revisión</h2><ol><li><span>01</span><div><strong>Revisa los archivos</strong><p>Compara la versión actual con las referencias disponibles.</p></div></li><li><span>02</span><div><strong>Comenta la primera versión</strong><p>En V0, envía el PDF o Word con los ajustes que Diseño debe aplicar.</p></div></li><li><span>03</span><div><strong>Decide desde V1</strong><p>Marca los cambios como aplicados o envía nuevos comentarios y espera la siguiente versión.</p></div></li></ol></Surface>
  </aside></div>
 </div>;
}
export function ValidationProjects({ items }: { items: ValidationRow[] }) {
 const [search, setSearch] = useState(''), [filter, setFilter] = useState('all');
 const needle = search.trim().toLocaleLowerCase('es');
 const filtered = items.filter(item => (!needle || `${item.title} ${item.author} ${validationWorkLabel(item)}`.toLocaleLowerCase('es').includes(needle)) && (filter === 'all' || (filter === 'waiting' ? item.waitingForDesign : !item.waitingForDesign)));
 return <div className="vw-projects">
  <PageHeader eyebrow="Validador · Proyectos" title="Tus proyectos" description="Las revisiones que Jefatura te asignó. Abre la guía del libro para conocer su estado y continuar."/>
  <Surface><div className="vw-project-toolbar"><label className="vw-search"><RrppIcon nombre="buscar"/><input aria-label="Buscar proyecto o autor" placeholder="Buscar por libro o autor…" value={search} onChange={e => setSearch(e.target.value)}/></label><label className="vw-filter">Estado<select value={filter} onChange={e => setFilter(e.target.value)}><option value="all">Todos los estados</option><option value="ready">Para revisar</option><option value="waiting">Esperando a Diseño</option></select></label><span className="vw-result-count" role="status">{filtered.length} {filtered.length === 1 ? 'revisión' : 'revisiones'}</span></div>
   {filtered.length ? <div className="vw-project-list">{filtered.map(item => <article className="vw-project-card" key={item.id}><div className="vw-project-cover" aria-hidden="true"><RrppIcon nombre="libro"/><span>PANHOUSE</span></div><div className="vw-project-info"><div className="vw-project-topline"><span className="vw-kicker">{validationWorkLabel(item)}</span><AssignmentStatus item={item}/></div><h2>{item.title}</h2><p className="vw-author">{item.author}</p><dl><div><dt>Versión</dt><dd>{item.waitingForDesign ? item.expectedVersion ? 'Próxima: ' + item.expectedVersion : 'Pendiente de entrega' : `${item.version} · Ronda ${item.round}`}</dd></div><div><dt>Diseño aliado</dt><dd>{item.provider || 'Sin nombre registrado'}</dd></div><div><dt>Fecha de entrega · Caracas</dt><dd>{validationDate(item.dueAt)}</dd></div></dl><div className="vw-project-bottom"><p>{item.waitingForDesign ? item.expectedVersion ? 'Comentarios enviados sobre ' + item.version + '. ' + validationWaitingLabel(item) + '.' : 'Puedes consultar tu guía mientras llega la entrega.' : 'Todo listo para comenzar tu revisión.'}</p><Link aria-label={`Abrir guía de ${item.title} · ${validationWorkLabel(item)}`} className="ph-button ph-button-primary" to={validationGuideUrl(item.id)}>Abrir guía <span aria-hidden="true">→</span></Link></div></div></article>)}</div> : <EmptyState title={items.length ? 'No encontramos coincidencias' : 'Tu próxima historia comienza aquí'}>{items.length ? 'Prueba otro nombre o cambia el filtro de estado.' : 'Cuando Jefatura te asigne una revisión, podrás abrir su guía desde esta sección.'}</EmptyState>}
  </Surface><p className="vw-footnote">Cada entrada corresponde a una revisión asignada. Un libro puede tener revisiones de tripa y cubierta por separado.</p>
 </div>;
}
