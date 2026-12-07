# Portal del Autor: reunión vigente y recorrido detallado — 24 de noviembre de 2026

## Reuniones

La extracción dejaba de aparecer al superar su hora exacta (`fecha_hora > ahora`), lo que podía adelantar la siguiente sesión. La selección ahora usa el día civil de Caracas y el registro original de cada sesión.

| Situación | Resultado |
| --- | --- |
| Entrevista el 8 a las 9:00; son las 9:01 | Se conserva el acceso de la sesión del 8; se indica que pasó la hora prevista. |
| Son las 23:59 del 8 | Sigue siendo la sesión del 8, mientras no esté marcada realizada. |
| El Editor marca realizada la sesión del 8 | Esa tarjeta y su acceso desaparecen; la siguiente conserva su fecha en la agenda, sin botón para entrar durante el resto del 8. |
| Comienza el 9 en Caracas | Se destaca la siguiente sesión pendiente, por ejemplo la del 10. |
| La sesión del capítulo 1 cambia del 8 al 9 | Conserva su ID y Meet. La selección utiliza la nueva fecha guardada; la planificación lee esa misma fecha. |
| La sesión del capítulo 1 cambia al 11 y otra sigue el 10 | Se destaca la del 10, por orden de fecha. |

Una propuesta de cambio no mueve la fecha hasta que sea aceptada por la contraparte, conservando los comandos existentes. El calendario sigue mostrando las próximas sesiones; solo la vigente de cada proyecto ofrece acceso. La reunión operativa inicial tiene prioridad hasta completarse. Cada proyecto mantiene su propia selección.

La selección no se guarda en una segunda tabla: se recalcula sobre las sesiones autorizadas del autor. La medianoche se evalúa en Caracas (04:00 UTC), no en la zona horaria del servidor ni del navegador. El portal recibe señales existentes de cambios y mantiene la consulta periódica de 30 segundos, que también actualiza la selección al cambiar de día.

## Avance del libro

Se añadió un adaptador para el Autor sobre los mismos hechos, guía y motor de planificación que utiliza Jefatura. No se exponen notas internas, importes, contratos ni enlaces internos de trabajo.

Inicio muestra la acción concreta actual y un resumen de preparación. Mis proyectos incorpora el progreso canónico. El detalle presenta etapas desplegables y pasos completados, en curso, en espera o pendientes, con responsables y fechas conocidas.

Se desglosan recepción, carpetas, primera reunión, los siete archivos iniciales, agenda y asignación de Editor. Producción expone estructura, entrevistas, edición por capítulo, feedback, aplicación de cambios, tripa y revisiones según las instancias reales del proyecto. Las entrevistas realizadas también reflejan si el Editor ya registró grabación y notas. Se conserva el recorrido posterior de Corrección, Creativa, Diseño, Calidad y salida según el servicio.

Las barras de etapa cuentan pasos registrados. El porcentaje general viene directamente del motor canónico. No se simula avance por tiempo transcurrido ni se afirma observar una carga de archivo en curso: se distingue trabajo pendiente de una entrega ya registrada. Si falta confirmar alcance, se explica que se incorporarán pasos al definirlo.

## Comprobación local

`scripts/verify-author-experience.ts` consulta por HTTP el proyecto AFBB96 con sesión temporal de Jhosep, comprueba coincidencia del porcentaje con el Command Center y revoca la sesión al terminar. Resultado observado: HTTP 200, 10 etapas, 31 pasos, 2 completados, “Tu primera reunión está pendiente”, una reunión vigente y un botón de acceso. No modificó el proyecto ni su calendario.

La comprobación visual sigue pendiente: Computer Use agotó los intentos de conexión incluso después de reiniciar su sesión (`service_info` timeout). No se presentan capturas ni se declara aprobación visual responsive.

## Pruebas dirigidas

- La selección abarca 38 casos distintos: 12 del portal existente, 6 de selección diaria, 6 de integración nueva, 4 de recorrido/hero, 5 de tarjetas de reunión, 3 de aprobaciones y 2 de actualización en vivo.
- Corrida inicial: 34 aprobados de 37. Dos casos existentes agotaron los 30 segundos bajo carga; el siguiente cleanup encontró un deadlock mientras continuaba el caso anterior.
- Repetición con `--testTimeout 90000 --hookTimeout 90000`, sin modificar la configuración global: 9 aprobados (los tres casos afectados y los seis de integración, incluido el caso nuevo de servicio sin Edición). Los 38 casos distintos cuentan con una ejecución aprobada. No se corrió la suite completa del repositorio.
- `npm --prefix frontend run build`: aprobado; Vite conserva el aviso de chunks mayores de 500 kB. `git diff --check`: sin errores.
- Backend: `npm run build` aprobado. Después de los últimos ajustes del adaptador se compiló de nuevo su entrada y todas sus dependencias con una configuración temporal que hereda `tsconfig.json`; también aprobó y actualizó el artefacto emitido. Se verificó que incluye el filtro de fases públicas y la lectura de avances anteriores sin recepción registrada.

Los cambios permanecen locales, sin commit ni despliegue.
