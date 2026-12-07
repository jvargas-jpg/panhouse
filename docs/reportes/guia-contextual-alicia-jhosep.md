# Guía contextual y reinicio de Jhosep con Alicia — 24 de noviembre de 2026

El proyecto local AFBB96 (`53295c06-1aab-46b2-903e-4c0f4f6fa993`) pertenece a Jhosep Vargas y está asignado a Alicia. Los scripts históricos de Jhosep apuntan a otro UUID y a Lisa; no se utilizaron para este reinicio.

La auditoría del estado previo confirma el origen del salto: el espacio documental estaba READY y no existía ninguna fila de preparación/recepción. La navegación anterior consideraba suficiente que las carpetas estuvieran listas para entrar al primer contacto.

## Cambios

- La entrada a Preparación inicial exige recepción registrada antes de saltar a contacto. Un espacio documental creado por anticipado ya no omite la bienvenida ni el botón Comencemos.
- Todas las etapas de la guía comparten el panel editorial lateral de la referencia. Se añadió situación contextual: acción actual, persona/responsable, plazo conocido en Caracas, requisitos pendientes, esperas, bloqueos y consulta de etapas terminadas.
- Las recomendaciones cambian según la operación: solicitud de Editor, capítulos, brief, concepto, contrato/asignación/revisión de Corrección, decisiones y validación. Paquete Final distingue preparación documental y solvencia.
- Se mantiene el modelo de permisos y los comandos existentes. El panel proyecta la información de la guía sin guardar un workflow adicional.
- Se corrigió una contradicción de Edición: cuando faltan archivos de una entrevista realizada, se espera al Editor en vez de ofrecer al Especialista una carga que el servidor le prohíbe. Las sesiones futuras no generan esa espera.
- Diseño selecciona el entregable pendiente por su orden editorial (muestra, cubierta, diagramación). Una solicitud posterior ya no oculta la aprobación pendiente de una muestra; se eliminó la dependencia de fechas artificiales en la regresión.

## Reinicio aplicado

`scripts/restart-alicia-jhosep-project.ts` comprueba base local de desarrollo, UUID, código, autor, responsable, ausencia de producción posterior y bloqueos de Drive. Antes de modificar, genera un respaldo PostgreSQL completo mediante el contenedor existente. La transacción reinicia preparación, solicitud documental, reloj y asignación vigente de Alicia; conserva las cuentas, ingreso comercial/RRPP y otros proyectos. No elimina archivos de Google Drive.

Resultado: recepción pendiente, reunión inicial limpia, documentos 0/7, espacio NOT_CONFIGURED. Se conserva el historial de asignaciones y se registra el reinicio en auditoría. El respaldo y el resultado están en `C:\Users\Jhose\.codex\backups\panhouse\alicia-jhosep-2026-11-24T22-08-06-383Z`.

`scripts/verify-alicia-guide.ts` comprobó HTTP 200 a través de Vite 5173, permisos reales de Alicia, proceso inicial, recepción vacía, espacio sin configurar y frontend actualizado. Su sesión temporal se revocó al terminar.

## Verificación visual

Pendiente: el host de Browser Use no está disponible y Computer Use detuvo el acceso a Chrome al no poder determinar con suficiente confianza la URL actual. No se presentan capturas ni se declara aprobada la apariencia responsive o un recorrido editorial completo por UI.

## Validación automática

- Corrida dirigida de seis archivos: 101 pruebas aprobadas de 102. La única fallida detectó la selección incorrecta del entregable de Diseño.
- Tras corregir Diseño y quitar la fecha artificial del fixture, la repetición de Diseño y Extracción aprobó ambos casos (20 casos no seleccionados). Los 102 casos distintos de la selección tienen una ejecución aprobada; esto no equivale a correr la suite completa del repositorio.
- Los archivos cubren 46 pruebas de interfaz, 6 de navegación, 5 de contexto lateral, 22 de guía/integración, 15 de primer contacto y 8 de planificación integrada.
- `npm run build` y `npm --prefix frontend run build`: aprobados. Vite conserva el aviso de chunks mayores de 500 kB. La comprobación HTTP real pasó; `git diff --check` no reportó errores.

Los cambios permanecen locales, sin commit ni despliegue.
