import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AutoresPage } from './autores/AutoresPage';
import { LoginPage } from './auth/LoginPage';
import { RespuestaDecisionPage } from './jefatura/RespuestaDecisionPage';
import { RequireAuth } from './auth/RequireAuth';
import { RegistrarPagoPage } from './comercial/RegistrarPagoPage';
import { IndicadoresLoading } from './comercial/IndicadoresComponents';
import { HomePage } from './HomePage';
import { AppLayout } from './layout/AppLayout';
import { FullscreenLayout } from './layout/FullscreenLayout';
import { AutorLayout } from './portalAutor/AutorLayout';
import { AuthorHome,AuthorProjects,AuthorProjectDetail,AuthorApprovals,AuthorApprovalDetail,AuthorDocuments,AuthorRequests,AuthorNotifications } from './portalAutor/AuthorPortalViews';
import { AuthorCredentials } from './portalAutor/AuthorCredentials';
import { FichaTrazabilidadPage } from './proyectos/FichaTrazabilidadPage';
import { CommercialIntakePage } from './trazabilidad/CommercialIntakePage';
import { ProyectoDetallePage } from './proyectos/ProyectoDetallePage';
import { RrppIndicadoresLoading } from './rrpp/RrppIndicadoresLoading';
import { RrppIngresosPage } from './rrpp/RrppIngresosPage';
import { RrppProyectosPage } from './rrpp/RrppProyectosPage';
import { RrppLanzamientosPage } from './rrpp/RrppLanzamientosPage';
import { SolicitudesPage } from './especialista/SolicitudesPage';
import { GoogleDrivePage } from './integrations/GoogleDrivePage';
import { useMe } from './auth/useAuth';
import { Messenger } from './messenger/Messenger';
import {ExternalCorrectionPage} from './externo/ExternalCorrectionPage';
import {ExternalDesignPage} from './externo/ExternalDesignPage';

// Los gráficos se comparten entre Indicadores Comerciales y RRPP.
const MetricasPage = lazy(() => import('./comercial/MetricasPage').then((m) => ({ default: m.MetricasPage })));
const ProyectoCommandCenterPage = lazy(() => import('./proyectos/ProyectoCommandCenterPage').then(m => ({ default: m.ProyectoCommandCenterPage })));
const RrppMetricasPage = lazy(() => import('./rrpp/RrppMetricasPage').then((m) => ({ default: m.RrppMetricasPage })));
const AdminApp=lazy(()=>import('./admin/AdminApp').then(m=>({default:m.AdminApp})));
function ProjectListEntry() {
  const {data:user}=useMe();
  return user && ['especialista','jefe_area'].includes(user.rol) ? <Navigate to="/?vista=proyectos" replace/> : <AutoresPage vistaInicial="proyectos"/>;
}

export function App() {
  return (
    <><Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/externo/contrato" element={<ExternalCorrectionPage talent/>}/>
      <Route path="/externo/correccion" element={<ExternalCorrectionPage/>}/>
      <Route path="/externo/diseno" element={<ExternalDesignPage/>}/>
      <Route path="/autor/activar" element={<AuthorCredentials/>}/>
      <Route path="/autor/recuperar" element={<AuthorCredentials reset/>}/>

      <Route element={<RequireAuth />}>
        <Route path="/admin/*" element={<Suspense fallback={<p role="status">Abriendo Administración…</p>}><AdminApp/></Suspense>}/>
        <Route element={<AppLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/configuracion/integraciones/google-drive" element={<GoogleDrivePage />} />
          <Route path="/decisiones/:id/responder" element={<RespuestaDecisionPage />} />
          {/* Rutas explícitas del CRM que antes solo se veía como pestaña
              interna de AutoresPage.tsx en "/" — a pedido explícito del
              negocio, ahora que comercial tiene su propio Inicio
              (ComercialDashboardPage.tsx, ver HomePage.tsx), "Autores" y
              "Proyectos" necesitan un link real al que apuntar desde su
              sidebar. Mismo componente que ya existía, con la pestaña
              inicial fijada por prop — dirección sigue entrando por "/"
              exactamente igual que siempre, sin pasar por acá. */}
          <Route path="/autores" element={<AutoresPage vistaInicial="clientes" />} />
          <Route path="/proyectos" element={<ProjectListEntry />} />
          <Route path="/comercial/pagos" element={<RegistrarPagoPage />} />
          <Route
            path="/comercial/metricas"
            element={
              <Suspense fallback={<IndicadoresLoading />}>
                <MetricasPage />
              </Suspense>
            }
          />
          {/* Análisis RRPP derivado de PostgreSQL; acceso RRPP/Dirección. */}
          <Route path="/rrpp/metricas" element={<Suspense fallback={<RrppIndicadoresLoading />}><RrppMetricasPage /></Suspense>} />
          <Route path="/rrpp/ingresos" element={<RrppIngresosPage />} />
          <Route path="/rrpp/proyectos" element={<RrppProyectosPage />} />
          <Route path="/rrpp/lanzamientos" element={<RrppLanzamientosPage />} />
          <Route path="/rrpp/solicitudes" element={<SolicitudesPage />} />
        </Route>

        {/* Detalle de proyecto: fuera de AppLayout (sin su <main
            max-w-4xl>) para que el formulario use el 100% del ancho —
            mismo TopBar, layout hermano, no una página sin autenticar. */}
        <Route element={<FullscreenLayout />}>
          <Route path="/proyectos/:id" element={<ProyectoDetallePage />} />
          {['operacion', 'equipo', 'ficha', 'actividad', 'archivos', 'auditoria'].map(tab => <Route key={tab} path={'/proyectos/:id/'+tab} element={<Suspense fallback={<p role="status">Abriendo proyecto…</p>}><ProyectoCommandCenterPage /></Suspense>} />)}
          {/* "Ficha de Trazabilidad": módulo independiente, fuera de la
              vista unificada del proyecto — ver el comentario completo en
              FichaTrazabilidadPage.tsx (antes Fase 1 del stepper, y antes
              de eso "Matriz de Ingreso" en /rrpp/matriz/:proyectoId,
              retirado). Mismo FullscreenLayout que el detalle de proyecto
              (formulario a ancho completo). */}
          <Route path="/proyectos/:id/ficha-trazabilidad" element={<FichaTrazabilidadPage />} />
          <Route path="/proyectos/:id/ingreso-comercial" element={<CommercialIntakePage />} />
        </Route>

        {/* Portal del Autor: layout propio (top bar clara), no AppLayout
            (sidebar oscuro interno) — rama hermana bajo el mismo RequireAuth. */}
        <Route element={<AutorLayout />}>
          <Route path="/mis-libros" element={<Navigate to="/autor" replace/>} />
          <Route path="/mis-libros/:id" element={<AuthorProjectDetail />} />
          <Route path="/autor" element={<AuthorHome/>}/>
          <Route path="/autor/proyectos" element={<AuthorProjects/>}/>
          <Route path="/autor/proyectos/:id" element={<AuthorProjectDetail/>}/>
          <Route path="/autor/aprobaciones" element={<AuthorApprovals/>}/>
          <Route path="/autor/aprobaciones/:id" element={<AuthorApprovalDetail/>}/>
          <Route path="/autor/documentos" element={<AuthorDocuments/>}/>
          <Route path="/autor/solicitudes" element={<AuthorRequests/>}/>
          <Route path="/autor/notificaciones" element={<AuthorNotifications/>}/>
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes><Messenger/></>
  );
}
