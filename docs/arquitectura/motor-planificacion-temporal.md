# Auditoría y motor temporal de PanHouse

## Ajuste de presentación: GAP y etapa seleccionada

La cabecera de la guía se simplificó a una barra de GAP general y el plazo configurado del servicio. El plazo de Ghost se obtiene del servicio (180 días); el presupuesto operativo de actividades no lo sustituye. Se retiraron de esta vista las tarjetas grandes de avance, proyección, supuestos e impactos. El cálculo centralizado conserva esos datos.

La etapa seleccionada muestra un único reloj elegido en backend mediante `timingActivityId`: verde dentro de su plazo, rojo si lo excede y neutro sin inicio o duración suficientes. Primer contacto muestra su plazo de 24 horas. Edición selecciona el segmento vigente del capítulo y actor correspondiente. Una etapa no se colorea de rojo por el riesgo general del proyecto.

Los diagnósticos antiguos todavía abiertos se consideran finalizados cuando existe el traspaso al Especialista. No se inventa una fecha de cierre histórica ni se sigue acumulando retraso después del traspaso.

Verificación de este ajuste: 74 pruebas dirigidas aprobadas, 23 pruebas del motor repetidas tras ajustar los textos de unidades, typecheck y build de frontend aprobados. La comprobación de navegador cubrió verde/rojo, etapa seleccionada, plazo Ghost y ausencia de desbordamiento a 1440, 768 y 375 px (19 comprobaciones). Evidencias: `docs/evidencias/project-planning-simple/`. Se utilizó una base desechable, sin modificar datos del proyecto real.

## Auditoría previa a la implementación (23 de noviembre de 2026)

Se inspeccionaron `work_items`, `fases/pasos/servicio_fases`, asignaciones, capítulos, extracciones, aprobaciones del Autor, entregas editoriales y de Diseño, Corrección, Calidad, pausas, preparación, cronogramas, alertas, desempeño, objetivos mensuales, Jefatura, guía y portafolio. Los cambios de interfaz anteriores en el directorio de trabajo se conservan.

- `work_items` ya representa instancias repetibles y conserva fechas de día. Un capítulo reutiliza la misma fila al aplicar feedback y sobrescribe su inicio/cierre: esas columnas solas no permiten reconstruir las tres actividades temporales.
- `servicio_fases.orden` ya define etapas secuenciales y ramas paralelas con el mismo orden. Los gates de negocio siguen siendo la autoridad de ejecución; el dibujo de React no define dependencias temporales.
- `proyectos.fechaFinProyectada` se utiliza actualmente como fecha objetivo comprometida, pese a su nombre. No se sobrescribirá con la nueva estimación. Su precedencia sobre el horizonte calculado del servicio debe preservarse.
- `edicionSla.ts`: Editor 3 días hábiles. Feedback del Autor estaba implementado como hábil; el texto real del manual indica 3 días para capítulo y 5 para tripa sin calificar ese calendario.
- `correccionSla.ts`: 120 horas continuas para tripa y 12 para preliminares/cubierta. Se preservan las fracciones de día.
- Diseño y aprobación creativa conservaban referencias, pero exigían fechas manuales por ambigüedad del calendario. La configuración nueva hace explícita la elección operativa y su procedencia.
- `performance.ts` descontaba pausas sumando intervalos, por lo que pausas superpuestas podían descontarse dos veces. La operación de unión de intervalos debe centralizarse.
- Riesgo macro, desempeño y objetivos existentes miden consumo del plazo; eso no es avance operativo ni una proyección por ruta crítica.
- `projectWorkflowFactsMany` ya carga hechos en lote y permite ampliar el DTO sin N+1. Se reutilizará.
- Drive ya correlaciona proyecto, work item, actor, ciclo y entregable. Solo sus eventos de entrega de negocio pueden cerrar relojes.
- El portal del Autor conserva `requestedAt`, `decidedAt`, origen externo y fecha recibida. Se reutilizan; una espera normal del Autor no se convierte en una pausa.

## Fuentes contrastadas

El archivo real `C:\Users\PC\Desktop\Gestor de Proyectos Editoriales\TIEMPOS POR ETAPA PROCESO.xlsx` tiene una hoja denominada **TIEMPOS POR ETAPA PROCESO**, con cuatro bloques: GHOST A:C, CRUDO TRIPA E:G, CRUDO CAPITULO I:K y SELLO M:O. GHOST C43 = SUM(C4:C42) = 103; C44 = C43/20 = 5,15. Crudo Tripa G27 = 68; Crudo Capítulo K42 = 102; Sello O20 = 46. Los seis capítulos de GHOST son una plantilla de referencia, no un límite del dominio.

El manual real `fuentes-negocio/Proceso de adiestramiento - Especialista editorial (3).docx` confirma EF 180 días, Editor 3 hábiles tras cada extracción, feedback 3/5 días y Corrector 5 continuos. Su actualización de Calidad menciona aproximadamente 10 hábiles + 1 hábil de Autor + 4 hábiles finales, frente a 6 + 1 + 1 del Excel: se documenta esta discrepancia y se conserva el presupuesto operativo solicitado del Excel, sin mezclarlo con el compromiso de 180 días.

## Decisiones de implementación

El motor es una proyección de las instancias y gates existentes. Los segmentos temporales son evidencia de inicio/cierre y una instantánea de la regla utilizada, no un segundo estado de workflow. No se persisten porcentajes, GAP ni fechas finales derivadas. La proyección se calcula con reloj explícito, calendarios centralizados y máximo de las dependencias obligatorias en cada convergencia.

Las duraciones sin calendario explícito se configuran como días de calendario y se identifican como interpretación operativa pendiente de validación. `Extracciones = 1 día` queda provisional. Los días hábiles iniciales son lunes a viernes, sin feriados corporativos definidos.

Las métricas históricas sin evidencia suficiente quedan nulas. Una pausa abierta sin fecha de retoma impide prometer una fecha final exacta. El denominador de avance corresponde al alcance real conocido; un total de capítulos no confirmado se debe advertir y nunca sustituir por seis.

## Modelo entregado

`server/helpers/planning/` contiene la configuración, calendario, adaptador de hechos canónicos, proyección pura, deadlines y sincronización transaccional. `shared/projectPlanning.ts` define el contrato de lectura.

`planning_time_segments` conserva una clave estable por instancia/ciclo, vínculo al work item, inicio y cierre evidenciados, precisión, responsable, origen y copia de la regla vigente al iniciar. El conflicto por `(project_id, activity_key)` llena hechos ausentes, pero no reescribe cierres existentes. Una nueva vuelta del Autor tiene otra clave, vinculada a su aprobación real. No se crean nuevos estados de workflow ni trabajos ficticios por cada métrica.

Los comandos aceptados que registran auditoría sincronizan los segmentos dentro de su misma transacción; el portal hace lo mismo al crear, resolver o retirar aprobaciones. Un fallo revierte conjuntamente el cambio y su medición. Los GET no insertan historia. No hay cron que escriba contadores.

Las reglas se versionan en `planning_policies` por servicio, variante y actividad. Las versiones posteriores afectan relojes futuros. Los iniciados mantienen su calendario, duración y peso originales. Administración permite editar duración, calendario y peso, con motivo obligatorio; el backend verifica permisos, versión esperada, dependencias y ciclos. Las reglas técnicas de gates y autorización siguen en los servicios existentes.

## Configuración operacional

| Actividad | EF | Crudo Tripa | Crudo Capítulo | Sello | Calendario inicial |
|---|---:|---:|---:|---:|---|
| Diagnóstico | 3 | 5 | 5 | 5 | Calendario* |
| Ingreso a Producción | 2 | 1 | 2 | 1 | Calendario* |
| Estructura | 3 | 1 | Hito sin peso | No aplica | Calendario* |
| Extracción | 1* | No aplica salvo instancia real | 1* | No aplica | Calendario* |
| Edición por capítulo | 3 | 3 | 3 | No aplica | **Hábiles** |
| Feedback por capítulo | 3 | 3 | 3 | No aplica | Calendario* |
| Aplicación por capítulo | 1 | 1 | 1 | No aplica | Calendario* |
| Tripa y Kit | 5 | 5 | 5 | No aplica | Calendario* |
| Feedback de Tripa | 5 | 5 | 5 | No aplica | Calendario* |
| Aplicación de Tripa | 2 | 4 | 2 | No aplica | Calendario* |
| Corrección de Tripa | 5 | 5 | 5 | 5 | **Continuos** |
| Revisión y aceptación | 1 | 1 | 1 | 1 | Calendario* |
| Creativa / aprobación | 2 / 1 | 2 / 1 | 2 / 1 | 2 / 1 | Calendario* |
| Muestra / aprobación | 3 / 1 | 3 / 1 | 3 / 1 | 3 / 1 | Calendario* |
| Diagramación | 5 | 5 | 5 | 5 | Calendario* |
| Cubierta / aprobación | 3 / 1 | 3 / 1 | 3 / 1 | 3 / 1 | Calendario* |
| Calidad / Autor / Revisión Final | 6 / 1 / 1 | 6 / 1 / 1 | 6 / 1 / 1 | 6 / 1 / 1 | Calendario*, discrepancia documental |
| Paquete Final / Digital | 5 / 5 | 5 / 5 | 5 / 5 | 5 / 5 | Calendario* |

`*` La fuente dice días sin calificarlos: interpretación inicial explícitamente provisional. Editor conserva lunes a viernes; Corrector conserva tiempo continuo, incluidos fines de semana. Preliminares y cubierta mantienen 12 horas continuas en Corrección. Diagramación especial mantiene 15 días; ultra especial requiere una política/estimación aprobada y no recibe una duración inventada. Primer contacto conserva 24 horas y peso operativo cero para no duplicar el presupuesto de Producción.

El bloque de extracción del Excel aporta **peso total 1**. Se reparte entre las sesiones reales para mantener el presupuesto de referencia; cada sesión expone provisionalmente un reloj de 1 día configurable. Esa diferencia entre peso agregado y duración por sesión es una decisión explícita pendiente de negocio, no una afirmación de que seis entrevistas duren conjuntamente un día. Con seis capítulos estándar EF el peso suma 103; con siete suma 110. Prueba integrada incluida. Las vueltas adicionales aumentan el trabajo aplicable; una aprobación sin cambios no acredita una aplicación inexistente.

Los totales de referencia del archivo son EF 103, Crudo Tripa 68, Crudo Capítulo 102 y Sello 46. **No son fechas de terminación ni reemplazan los plazos contractuales.**

## Fórmulas y proyección

Para una actividad medible:

```text
finMedición = completedAt, si terminó; asOf, si sigue activa
consumo = integrar calendario entre inicio y finMedición
          - unión de los intervalos oficiales de pausa aplicables
GAP actividad = consumo - duración prevista
restante activo = máximo(duración prevista - consumo, 0)
restante terminado = 0
```

El resultado terminado se mide contra su cierre, no contra el reloj actual. Las pausas posteriores a ese cierre tampoco desplazan su deadline histórico. Una fecha `DATE` se identifica como precisión de día: no se presenta como evidencia de una hora real. Si faltan inicio/cierre reconstruibles, la desviación es nula y se muestra “GAP histórico no disponible”. Las banderas o hitos posteriores pueden probar trabajo completado para avance sin inventar la duración histórica.

La proyección hace un recorrido topológico del DAG, rechazando identificadores duplicados, dependencias inexistentes y ciclos. Cada rama comienza tras el **máximo** de los cierres proyectados de sus dependencias obligatorias y su eventual fecha programada (`notBefore`). Una extracción reprogramada cambia esa restricción sin borrar su identidad. Una actividad ya iniciada tampoco puede proyectar un cierre anterior a una dependencia obligatoria aún pendiente.

Para trabajo activo se conserva el deadline efectivo o el restante calculado. Una actividad ya vencida no revela por sí sola cuánto trabajo físico falta: el motor usa el mejor caso, entrega desde hoy, y lo advierte entre los supuestos. Si necesita tiempo adicional debe confirmarse su estimación/política, en vez de inventarlo. La estimación es condicional a las duraciones configuradas y a que los gates futuros se satisfagan. Un gate exigible bloqueado sin fecha de resolución, una duración obligatoria desconocida o una pausa abierta impiden prometer una fecha final exacta.

```text
inicio siguiente = máximo(fin proyectado de cada dependencia obligatoria)
final del proyecto = máximo de las ramas obligatorias
GAP general = día civil Caracas(final proyectado) - día civil Caracas(objetivo)
```

Los GAP de actividad **nunca** se suman para obtener el GAP general. La atribución por área es otra métrica, separada: suma desviaciones operativas de sus segmentos para entender dónde se consume tiempo. Los impactos activos indican si pertenecen a la ruta crítica; no se presentan como sumandos del resultado general.

La fecha objetivo usa primero `proyectos.fechaFinProyectada`. Si falta, reutiliza `evaluarExpressJefatura`, incluida la decisión Express vigente, fecha de ingreso y variante de Crudo. No se añade de nuevo 180 al abrir una pantalla. La proyección nueva no escribe sobre ese compromiso. Un proyecto culminado sin evidencia verificable de su cierre global no recibe una fecha histórica inventada.

## Dependencias y convergencias

- Diagnóstico → Producción → estructura/preparación editorial.
- Cada extracción habilita su capítulo: Edición → Autor → aplicación cuando hubo cambios. Las aprobaciones formales separan cada vuelta y conservan sus documentos/versiones.
- Tripa y Kit requieren los capítulos correspondientes; Autor y aplicación son segmentos separados.
- Corrección y Creativa se pueden proyectar como ramas; Creativa conserva el gate canónico de títulos y momento editorial. La asignación formal y contrato del Corrector son requisitos de ejecución, no días atribuidos automáticamente al Corrector antes de recibir el trabajo.
- Muestra y cubierta pueden avanzar por ramas. Diagramación requiere muestra aprobada y Corrección aceptada. Se conservan los gates canónicos de concepto, brief y recursos.
- Calidad, Autor y Revisión Final preceden la convergencia de Paquete Final; Digital depende del paquete.
- Fases adicionales configuradas usan `servicio_fases.orden`; órdenes iguales permiten paralelismo. Sin política de duración de esas fases no se inventa una fecha. Los pasos y work items propios prueban su estado.
- Las esperas del Autor fuera de los plazos documentados, como elección de títulos, conservan actor y timestamps pero no reciben un SLA arbitrario. Una política explícita puede definirlo.

La ruta crítica devuelta es una cadena determinante, con desempate estable por ID; en una convergencia pueden existir ramas empatadas. No es un cálculo de disponibilidad de recursos ni un optimizador de capacidad de todo el personal. Los gates de operación no se eluden desde el diagrama ni desde el motor de lectura.

## Calendario y pausas

Las operaciones se concentran en `calendar.ts`: días civiles de Caracas, integración fraccionaria, avance hábil/continuo y unión de intervalos. Inicialmente los hábiles son lunes a viernes, sin calendario corporativo de feriados. Se preservan las fracciones de día y las 12 horas de Corrección corta.

Se reutilizan las filas oficiales de `pausas`, conforme a la política ya vigente. Esperar feedback normal no crea una pausa. Una pausa abierta detiene el consumo desde su inicio y deja la fecha final pendiente de retoma; una pausa con fin conocido permite proyectar tras reanudar. Se corrigió además el doble descuento en `performance.ts` al superponerse pausas. Una pausa no reescribe el compromiso guardado: cualquier extensión contractual de la fecha objetivo sigue siendo una decisión canónica del proyecto.

## Avance y consumo global

```text
avance operativo = peso de actividades completadas / peso total aplicable × 100
tiempo consumido = días efectivos del proyecto / horizonte hasta objetivo × 100
```

Una actividad en curso no obtiene crédito solo porque hayan transcurrido días. El avance es nulo cuando el alcance o el denominador no están confirmados; el consumo global es nulo sin inicio real verificable u horizonte válido. La tendencia de consumo superior al avance se expresa de forma informativa, sin convertirla automáticamente en alarma roja.

## API, interfaz y rendimiento

Guía (`command-center.guide.planning`), portafolio e Inicio utilizan la misma proyección y un `asOf` común por consulta. Incluye calendario, plazo, inicio, deadline, cierre, consumo efectivo, restante, desviación, responsable, estado derivado, riesgo, dependencias, desbloqueos, ruta crítica, impactos, avance, objetivo y proyección. React formatea estos valores y mensajes; se retiró el contador temporal principal calculado con `Date.now()` del contacto.

La Guía muestra cuatro métricas compactas y consumo de tiempo separado; el proceso muestra relojes activos e historial de resultados. El portafolio comparte esas cifras y distingue retraso proyectado, riesgo y estados sin precisión suficiente. Inicio prioriza GAP general y retrasos activos, con contexto del actor que debe responder.

La lectura agregada existente `projectWorkflowFactsMany` reúne fechas, aprobaciones, pausas, segmentos y versiones de políticas en la misma consulta SQL para toda la cartera. No se añade una consulta de reglas por proyecto. Se evita también aumentar el presupuesto de consultas de `command-center`. Los tests verifican el mismo conteo al crecer las intervenciones y la cartera. No se introdujo caché ni persistencia de GAP/porcentaje/proyección final. Los agregados JSON grandes se fraccionan para respetar el límite de argumentos de PostgreSQL.

Administración expone `GET/POST /api/admin/planificacion`, con permiso `configuration`, validación estricta, control de concurrencia y auditoría del motivo. La interfaz está en Configuración → SLA y tiempos.

## Migración y operación

Se generó y aplicó `0110_thankful_scrambler.sql`: tablas aditivas `planning_time_segments` y `planning_policies`, sus índices y restricciones. No elimina columnas ni datos históricos. No hace backfill masivo de fechas supuestas. La lectura puede reconstruir únicamente evidencias existentes; los nuevos eventos aceptados guardan sus segmentos de forma idempotente. Las entregas de Drive cierran el reloj solo tras la correlación y validación de negocio que ya exige PanHouse, no por cualquier modificación de archivo.

## Pendientes explícitos de negocio

1. Confirmar si el día de extracción del Excel corresponde a todas las entrevistas, a cada sesión o a otro alcance; ajustar duración y peso por política.
2. Confirmar calendario para los períodos que dicen solo “días”, especialmente feedback del Autor y Diseño.
3. Resolver Excel vs actualización del Manual para Calidad y Revisión Final; se usó 6 / 1 / 1 conforme al presupuesto solicitado.
4. Definir feriados corporativos y eventuales calendarios por área.
5. Definir plazos de fases adicionales como Lanzamiento/Impresión/Distribución cuando se incorporen como obligatorias, y de aprobaciones sin SLA documental como títulos/estructura. El motor no los inventa.
6. Mantener la decisión previa sobre Crudo Tripa: el horizonte existente de 90 días sigue siendo provisional frente a los 150 del Manual; no se sustituyó dentro de esta tarea.
7. Confirmar estimación restante de trabajo ya vencido cuando no sea razonable su entrega desde hoy. La proyección inicial declara esa suposición.

## Verificación y ejemplos

Los tests puros usan `asOf` explícito. Cubren temprano/en plazo/tarde, fines de semana, feedback tardío, Corrección continua, pausas abiertas/cerradas/superpuestas, congelamiento posterior al cierre, pesos, riesgo sin vencimiento, convergencias, ciclos y datos incompletos. Los integrados comprueban versiones, permisos, capítulo 7, presupuesto 103/110, Express canónico, Drive correlacionado y la misma planificación para Jefatura y Especialista.

Ejemplo controlado: Edición 2–9 noviembre de 2026 consume cinco hábiles frente a tres → **+2**. Autor 9–15 noviembre consume seis de calendario frente a tres → **+3**. Aplicación 15–16 noviembre consume uno frente a uno → **en plazo**. Los tres resultados permanecen iguales al consultar en enero y al cambiar la regla futura de Edición. En otra prueba, Corrección **+3** y Creativa **+2** convergen en un proyecto con GAP general **+3**, no +5. Ramas de cinco y ocho días habilitan el siguiente trabajo a los ocho, no a los trece.

QA visual local descartable, sin correos ni Drive corporativo: `project-planning-browser-qa.mjs` pasó 11 comprobaciones, incluidas pantalla 1440 px, tablet 768 px, móvil 375 px, historial, igualdad entre roles y guardado de una política administrativa. Evidencia en `docs/evidencias/project-planning/report.json` y capturas de ese directorio. El ejemplo muestra 21,3% operativo, objetivo 10 dic. 2026, proyección 7 ene. 2027 y 28 días de retraso proyectado, derivados de su trabajo restante y dependencias, no de sumar las tres desviaciones del capítulo.

Resultados de comprobación:

| Comprobación | Resultado |
|---|---|
| Suite específica de flujos, Portal, calendarios, administración de validaciones y frontend de Guía | 125 pruebas aprobadas, 10 archivos |
| Regresión de Command Center, Jefatura de Edición, Indicadores, Guía y motor | 102 pruebas aprobadas, 6 archivos |
| Verificación final tras integrar reglas y gates canónicos | 79 pruebas aprobadas, 4 archivos; incluye objetivos Express y peso 103/110 |
| Motor y políticas/alcance en base aislada | 28 pruebas aprobadas en la corrida registrada; ampliado después con objetivo Express |
| Typecheck backend y frontend | Aprobados |
| Build de producción frontend | Aprobado; advertencia existente por tamaño de chunks |
| QA visual y guardado administrativo | 11 comprobaciones aprobadas; cero errores de navegador |

La corrida general durante la integración produjo **2089 aprobadas y 155 fallidas** (137 archivos). No se presenta como una suite global verde: incluyó fallos transitorios de esta implementación que después se corrigieron y se volvieron a comprobar en las suites específicas, expectativas antiguas sin SLA de aplicación de feedback que se actualizaron al nuevo requisito y fallos de módulos legacy de acceso/roles. Se verificaron por separado cuatro fallos representativos también en el commit original `d4f6598`: dos de Administración y ejemplos de Diseño/Calidad. No se afirma haber auditado individualmente los restantes fallos generales. Los logs locales conservan cada corrida en `docs/evidencias/planning-*.log`.

El trabajo anterior no confirmado del usuario se preserva. El estado de Git incluye también esas modificaciones previas de mapa, portafolio y procesos independientes; no debe interpretarse todo el diff como nuevo en esta tarea.

Comandos reproducibles: `npm run db:migrate`, `npm run typecheck`, `npm --prefix frontend run build` y `node scripts/planning-focused-tests.mjs` (base local de pruebas independiente). Para QA visual, iniciar `project-guide-qa-server.ts` con `PANHOUSE_QA_PLANNING=1` y un nombre nuevo de base descartable, Vite en 5177 apuntando a 3017 y ejecutar `project-planning-browser-qa.mjs` con Playwright disponible. No se ejecutó un worker ni se contactó Drive corporativo o correo real. Los servidores de desarrollo originales del usuario se conservan.

Los logs locales de las suites contienen resultados superpuestos: **no se deben sumar sus conteos** como si fueran pruebas distintas.

## Snapshot de Git al entregar

Los archivos nuevos todavía no agregados no aparecen en el total de diff --stat; sí aparecen en status.

```text
git diff --stat
 frontend/src/admin/AdminConfiguration.tsx    |   3 +-
 frontend/src/proyectos/OperationHomePage.tsx |   2 +-
 frontend/src/proyectos/ProjectGuide.tsx      | 153 ++++++++++++---------------
 frontend/src/proyectos/ProjectPortfolio.tsx  |  75 +++++--------
 frontend/src/proyectos/projectGuide.test.tsx |  50 +++++++++
 frontend/src/rrpp/RrppIcons.tsx              |   1 +
 scripts/project-guide-qa-server.ts           |  54 +++++++++-
 server/db/migrations/meta/_journal.json      |   7 ++
 server/db/schema/index.ts                    |   1 +
 server/helpers/auditLog.ts                   |   4 +
 server/helpers/authorFinalReview.ts          |   4 +-
 server/helpers/authorPortal.ts               |   8 +-
 server/helpers/calidad.ts                    |   4 +-
 server/helpers/correccionSla.ts              |  11 +-
 server/helpers/correcciones.ts               |   4 +-
 server/helpers/diseno.ts                     |  12 ++-
 server/helpers/disenoSla.ts                  |   7 +-
 server/helpers/edicionSla.ts                 |  42 +++-----
 server/helpers/editorialInterventions.ts     |   6 +-
 server/helpers/editorialReview.ts            |   5 +-
 server/helpers/finalPackage.ts               |  15 ++-
 server/helpers/performance.ts                |  18 +---
 server/helpers/preparacionInicial.ts         |   4 +-
 server/helpers/projectExperiences.ts         |  20 ++--
 server/helpers/projectGuide.ts               |  23 +++-
 server/helpers/validaciones.ts               |   4 +-
 server/modules/admin/routes.ts               |  24 ++++-
 shared/operationHome.ts                      |   2 +-
 shared/projectGuide.ts                       |  13 +++
 shared/projectPortfolio.ts                   |   1 +
 tests/edicionSla.test.ts                     |  14 ++-
 tests/editorialChief.test.ts                 |   4 +-
 tests/editorialIndicadores.test.ts           |   8 +-
 tests/helpers/db.ts                          |   2 +
 tests/projectGuide.test.ts                   |  73 ++++++++++++-
 35 files changed, 444 insertions(+), 234 deletions(-)
```

```text
git status --short
 M frontend/src/admin/AdminConfiguration.tsx
 M frontend/src/proyectos/OperationHomePage.tsx
 M frontend/src/proyectos/ProjectGuide.tsx
 M frontend/src/proyectos/ProjectPortfolio.tsx
 M frontend/src/proyectos/projectGuide.test.tsx
 M frontend/src/rrpp/RrppIcons.tsx
 M scripts/project-guide-qa-server.ts
 M server/db/migrations/meta/_journal.json
 M server/db/schema/index.ts
 M server/helpers/auditLog.ts
 M server/helpers/authorFinalReview.ts
 M server/helpers/authorPortal.ts
 M server/helpers/calidad.ts
 M server/helpers/correccionSla.ts
 M server/helpers/correcciones.ts
 M server/helpers/diseno.ts
 M server/helpers/disenoSla.ts
 M server/helpers/edicionSla.ts
 M server/helpers/editorialInterventions.ts
 M server/helpers/editorialReview.ts
 M server/helpers/finalPackage.ts
 M server/helpers/performance.ts
 M server/helpers/preparacionInicial.ts
 M server/helpers/projectExperiences.ts
 M server/helpers/projectGuide.ts
 M server/helpers/validaciones.ts
 M server/modules/admin/routes.ts
 M shared/operationHome.ts
 M shared/projectGuide.ts
 M shared/projectPortfolio.ts
 M tests/edicionSla.test.ts
 M tests/editorialChief.test.ts
 M tests/editorialIndicadores.test.ts
 M tests/helpers/db.ts
 M tests/projectGuide.test.ts
?? docs/arquitectura/motor-planificacion-temporal.md
?? docs/evidencias/preparation-processes/
?? docs/evidencias/project-planning/
?? docs/evidencias/project-portfolio/
?? docs/evidencias/project-process-map/
?? frontend/src/admin/PlanningConfiguration.tsx
?? frontend/src/admin/planningConfiguration.css
?? frontend/src/proyectos/ProjectPlanning.tsx
?? frontend/src/proyectos/ProjectProcessMap.tsx
?? frontend/src/proyectos/ProjectProgress.tsx
?? frontend/src/proyectos/projectPlanning.css
?? frontend/src/proyectos/projectPortfolio.css
?? frontend/src/proyectos/projectProcessMap.css
?? scripts/planning-focused-tests.mjs
?? scripts/preparation-processes-browser-qa.mjs
?? scripts/project-planning-browser-qa.mjs
?? scripts/project-portfolio-browser-qa.mjs
?? scripts/project-process-map-browser-qa.mjs
?? server/db/migrations/0110_thankful_scrambler.sql
?? server/db/migrations/meta/0110_snapshot.json
?? server/db/schema/projectPlanning.ts
?? server/helpers/planning/
?? server/helpers/preparationPaths.ts
?? server/helpers/projectProgress.ts
?? shared/projectPlanning.ts
?? tests/projectPlanning.integration.test.ts
?? tests/projectPlanning.test.ts
```
