> Actualización 12/11/2026: las decisiones históricas de bandeja compartida y cuentas de Diseño/Corrección quedan sustituidas por [Validadores](../auditoria/38-validadores.md). La asignación individual de Jefatura y las entregas externas de Drive son la política vigente.

# Fase 5D Diseño y diagramación

## Flujo de enlace del diseñador · 8 de diciembre de 2026

Los proyectos sin trabajos históricos de Diseño usan la preparación guiada del Especialista. Requiere brief firmado, portada aprobada por RRPP y Autor, PDF e imagen archivados en Diseño / Portada aprobada y Corrección completada con archivos revisado y corregido. El Especialista sube la muestra a Diseño / Tripa para muestra y la tripa completa y sinopsis a Diseño / Tripa para diagramar. Se admiten PDF, DOC y DOCX de hasta 20 MB.

Al generar el enlace, se fijan las revisiones de los cinco archivos: muestra, tripa, sinopsis, portada PDF e imagen. El diseñador entra sin cuenta mediante un token en el fragmento de la URL, descarga esas revisiones y carga cubierta extendida y tripa diagramada. Se renombran automáticamente como `V0 Cubierta.ext` y `V0 Tripa.ext` en Diseño. Puede reemplazarlos hasta completar y enviar ambos. La entrega registra versiones canónicas V0 y conserva las revisiones creativa, interna y de validación de cubierta; la tripa queda disponible para envío a Calidad por el Especialista.

Los permisos y las aprobaciones se comprueban en cada operación. Un proyecto en pausa o un cambio de portada aprobada bloquea el enlace. Las versiones históricas y el flujo previo de detección en Drive permanecen separados. Implementación: `designHandoffs`, `designHandoff.ts`, `designHandoff.routes.ts`, `DesignHandoffPanel` y `ExternalDesignPage`.

Fecha: 8 de octubre de 2026. Continuación del checkpoint `ea389f7`.

Se revisaron los cambios de Corrección y Diseño encontrados sin commit antes de modificarlos. El ajuste de 5B agrega `correcciones.entregadoEn` sin eliminar `fechaEntrega`: las nuevas entregas comparan instantes reales contra `dueAt`, incluidos SLA de 12 horas y offsets horarios. Los históricos sin hora conservan su comparación por fecha; no se inventa una hora mediante backfill.

## Fuentes y reglas

Lectura local del Manual del Especialista, §4.2.1–4.2.4 y actualización «Revisión de la cubierta extendida», y de la Ficha de Trazabilidad, hojas «DISEÑO Y DIAGRAMACIÓN», «INS.DISEÑO Y DIAGRAMACIÓN» y condiciones contractuales de «PROYECTO».

- Muestra: al menos los primeros tres capítulos de la tripa enviada a corrección; referencia de tres días para Diseño. Especialista revisa, registra envío al autor, feedback, iteraciones y aprobación.
- Diagramación: tripa corregida del mismo proyecto, evidencia de aprobación de Jefatura de Edición y preparación de créditos, preliminares, destacados y editables aplicables. Consume muestra aprobada y fuentes creativas canónicas.
- Estándar: referencia de cinco días para V1. «Diagramación especial» está estructurada en `condicionesEspeciales`, confirmado en la Ficha; referencia de quince días. No se clasifica desde observaciones libres.
- Cubierta extendida: consume los recursos del concepto aprobado; referencia de tres días. Cada entrega activa una `direccion_creativa` de tipo `revision_cubierta` y una revisión interna separada. La aprobación interna corresponde a `jefe_edicion`, según §4.2.3. Autor recibe la versión después de ambas aprobaciones.
- Muestra y cubierta: referencia de un día para feedback del autor. Se registra el vencimiento exacto pautado; el calendario del Manual aún requiere confirmación.
- Handoff inicial: V1 diagramada y fuente relevante, relacionados por `diseno_versiones` con un work item de Calidad y `ficha_calidad_fases` fase 1. No se deduce una transición de fase por la cantidad de filas legacy.

## Modelo y permisos

`disenos` representa trabajos repeatable de muestra, diagramación o cubierta; `diseno_versiones` registra V1…Vn con entregas inmutables, autor y timestamp, feedback y revisiones por versión. `ficha_diseno_propuestas` continúa representando conceptos creativos, sin duplicarlos como versiones de ejecución. Brief, recursos, títulos y datos del proyecto se leen de sus entidades canónicas.

El especialista propietario solicita, asigna/reasigna y coordina. `proyectos.disenadorId` conserva el responsable actual; `project_assignments` conserva el historial. El diseñador actual ejecuta; otro diseñador, especialista ajeno, editor y corrector no obtienen permisos por conocer IDs. Líder Creativo verifica únicamente su revisión asignada. Jefatura de Edición realiza la revisión interna. Soporte Editorial recibe el handoff.

Las mutaciones bloquean la fila del proyecto dentro de una transacción. Solicitud, entrega, revisiones, assignment y handoff son idempotentes frente a retries concurrentes; claves de entrega/solicitud incompatibles se rechazan. Solo la versión activa admite nuevas acciones. Un rechazo cancela la revisión contraparte que aún no había concluido; V(n+1) tiene revisiones nuevas. El plazo de V1 no se reescribe después de la primera entrega, incluso al reasignar.

Las migraciones 0069 y 0070 son aditivas. La segunda difiere la comprobación de las referencias cruzadas entre hijos del proyecto hasta el final de la transacción, para que el CASCADE no dependa del orden de triggers. No se eliminan campos, tablas ni datos históricos.

## UI

Mis trabajos de Diseño muestra entregables, autor/proyecto, servicio/modalidad, responsable, fuentes canónicas, vencimiento, versión activa, historial y feedback. La sección Diseño del Command Center y de la Ficha utiliza el modelo nuevo; los registros legacy permanecen disponibles para consulta. Las revisiones de cubierta se integran en la bandeja existente del Líder Creativo y la revisión interna en Jefatura de Edición.

## Verificación y pendientes

- Suite completa: 675/675 tests en 41 archivos. Typecheck y build de backend y frontend correctos.
- Verificación HTTP real en servidor local con puerto efímero y base de desarrollo: solicitud, asignación, bandeja, muestra V1/feedback/V2, diagramación, cubierta, revisión creativa/interna y handoff inicial. Limpieza completa de los datos temporales propios confirmada. La primera limpieza detectó el problema de orden de CASCADE; se corrigió en 0070 y se verificó por test y por una nueva corrida HTTP con limpieza exitosa.
- Se comprueban solicitud/gates, asignaciones, ownership/IDOR, muestra, versiones, revisiones por versión, concurrencia, reasignación, handoff con contexto, SLA exacto, audit/notificaciones y CASCADE.
- `TEST_INFRA_FLAKINESS`: el handoff documenta una incidencia anterior de contención del pool, seguida de dos corridas completas de 652/652. No se elimina esa nota ni se interpreta como defecto funcional sin reproducción. En la primera corrida de esta continuación hubo un fallo determinista en el nuevo test de reasignación: intentaba modificar el plazo después de la entrega; se corrigió para verificar la conservación del plazo histórico y la reasignación de forma independiente.
- `PENDIENTE_CONFIRMACION_CALENDARIO_SLA_DISENO`: las fuentes dicen días sin especificar hábiles/continuos. Se conservan referencias de 3/5/15 días y se pauta `dueAt` como timestamp explícito, sin convertir automáticamente días a horas.
- `PENDIENTE_DEFINICION_DIAGRAMACION_ULTRA_ESPECIAL_SLA`: la condición existe, pero no tiene plazo definido en estas fuentes; no se infieren quince días.
- `PENDIENTE_QA_VISUAL`: 375px y 1440px. Solo revisión estática de wrapping, `min-w-0` y columnas que se apilan; no se declara QA visual completado.
- No se modifican SLA históricos de Crudo ni se retira `PENDIENTE_CONFIRMACION_NEGOCIO_CRUDO_TRIPA_SLA`.

La definición histórica del 8 de octubre de 2026 fue reemplazada por el recorrido confirmado el 8 de diciembre de 2026: Jefatura asigna un Validador individual en paralelo a la preparación de V0 Tripa.

## Guía externa por etapas (diciembre de 2026)

Los nuevos enlaces de `design_handoffs` guardan `journey.version=2`. Los enlaces anteriores conservan su recorrido y sus entregas. La guía utiliza el mismo enlace firmado durante todas las etapas y permanece consultable después de la validación, mientras el proyecto siga activo. Las pausas y los cambios del material creativo aprobado invalidan las operaciones.

1. El Especialista elige primero al diseñador por nombre y después prepara muestra, tripa y sinopsis. Al pulsar Enviar al diseñador por Slack se prepara la invitación y se intenta su entrega inmediata. La pantalla pasa al seguimiento de Autor y Diseñador; no muestra el enlace. Solo la muestra y la portada aprobada se exponen inicialmente al diseñador. Los documentos de tripa se protegen también en las rutas de descarga.
2. El diseñador lee la bienvenida y continúa. Entrega cubierta extendida y muestra, cada una con su secuencia independiente V0/V1/V2. Los archivos se guardan en el almacenamiento privado de PanHouse y se vinculan a versiones canónicas y solicitudes del Portal del Autor. El Autor puede aprobar, escribir feedback o adjuntar un PDF/Word privado. Las decisiones y sus archivos históricos se conservan.
3. Ambas aprobaciones habilitan inmediatamente Continuar para el Especialista, sin esperar otra confirmación del diseñador. Continúa a Solicitar Validador y espera la asignación individual de Jefatura. En paralelo se encola un aviso de Slack con el enlace de diagramación (`?fase=tripa`, conservando la credencial en el fragmento). La nueva bienvenida explica la aprobación del Autor y la preparación de V0. Al continuar en esa bienvenida, el diseñador obtiene tripa y sinopsis; puede descargar y entregar aunque Jefatura aún no haya asignado al Validador. La solicitud y su aviso son idempotentes.
4. El Validador ve el proyecto desde la asignación, con bienvenida y estado Esperando archivos del diseñador. Esto no crea una versión ficticia. La primera entrega real V0 crea la ronda canónica de Calidad; hereda la asignación si existe. Si V0 llegó antes, Jefatura asigna la ronda real; una solicitud abierta anteriormente apunta también a esa ronda. Se archivan las versiones aprobadas de cubierta y muestra junto a V0 en Diseño. La guía del Validador ofrece los archivos recibidos y las decisiones; sus comentarios quedan en Tripa con comentarios. El diseñador descarga esos comentarios y entrega V1/V2… en Diseño, esperando la respuesta del Validador entre entregas. Cada versión conserva la asignación individual vigente. Puede aprobar también V0 si no necesita cambios. Una reasignación revoca el acceso del Validador anterior, incluida la bienvenida.

El Especialista registra los diseñadores por nombre, selecciona uno por proyecto y puede añadir su ID de miembro de Slack después. No hace falta un canal por proyecto. El bot abre o retoma la conversación individual con `conversations.open` y envía por `chat.postMessage`; reutiliza la conversación de esa persona para los proyectos que tenga asignados.

Para seleccionar un diseñador y enviarle trabajo, su ID de Slack debe estar configurado. Bajo su silueta se muestra Link enviado únicamente cuando Slack confirma la entrega en el outbox. Antes de esa confirmación dice Envío del link pendiente. Al pulsar Continuar en la bienvenida cambia a Preparando los archivos; la silueta del Autor muestra Esperando para aprobación hasta recibir una versión. Las invitaciones tienen clave única para que un doble clic no duplique el aviso. Un enlace antiguo sin entregas ni versiones puede adaptarse al elegir diseñador, conservando los archivos fuente; una entrega histórica con trabajo registrado conserva su revisión anterior.

Para activar los avisos, crear una aplicación de Slack de PanHouse, conceder al bot `chat:write` e `im:write`, instalarla en el workspace y configurar `SLACK_BOT_TOKEN` únicamente en el entorno del servidor/worker. Registrar los IDs de miembro de los diseñadores en Diseño. No pegar el token en el frontend ni en el chat. El worker existente `npm run worker` procesa `design_slack_outbox` cada minuto; los avisos permanecen pendientes si falta configuración y los fallos se reintentan a los 15 minutos. No se enviaron mensajes reales durante la implementación. Los archivos se entregan en la guía de PanHouse; Slack contiene el aviso y el enlace.

Las migraciones 0123–0125 son aditivas. El almacenamiento privado editorial debe persistir y entrar en las copias de seguridad, igual que el resto de archivos privados del Portal del Autor.
