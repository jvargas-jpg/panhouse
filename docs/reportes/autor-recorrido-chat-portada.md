# Portal del Autor: recorrido ampliado, conversaciones y libro con portada

## Uso

- **Ampliar**, junto al avance del inicio, abre un mapa sencillo de puntos conectados y nombres cortos. Se usa el mismo mapa en el detalle del proyecto, sustituyendo las tarjetas con listas de texto. La explicación, el responsable y el avance de cada punto aparecen al señalarlo con el mouse, enfocarlo con el teclado o tocarlo. Los puntos verdes corresponden a tareas completadas. Se conservan las mismas fuentes del recorrido operativo, sin avanzar por tiempo transcurrido.
- Después de **Edición**, el mapa se bifurca en **Corrección** y **Portada**, que vuelven a unirse en **Calidad**. Calidad, Validadores y Soporte editorial se muestran como una sola etapa. La diagramación del interior se distingue de la creación de cubierta; los archivos iniciales se agrupan en un punto. Se respetan los procesos incluidos en cada servicio, sin añadir una Edición inexistente.
- **Comunicarme con el especialista**, junto al especialista asignado, abre su conversación. La burbuja inferior derecha acompaña al Autor y al Especialista en todas las rutas autenticadas. Un solo contacto abre directamente el chat; con varios se ofrece una lista.
- El contador de la burbuja suma los **mensajes sin leer**; cada contacto tiene su contador. Los proyectos anteriores conservan la conversación. Otro libro con el mismo especialista usa el mismo historial. Los contactos provienen de la autoría/coautoría y las asignaciones actuales o históricas del proyecto.
- La presencia verde requiere un pulso reciente de una pestaña visible y una sesión vigente. Las pestañas se identifican por separado. Al cerrar sesión se deja de aparecer conectado, aunque quede un pulso reciente.
- El chat admite texto, imágenes, audio, grabación de voz y vídeo. Conserva el borrador al minimizar y al navegar; leer descuenta hasta el último mensaje mostrado. No registra notificaciones en el buzón ni envía correos.
- El libro del inicio y de la biblioteca muestran un diseño con el título mientras no haya imagen de portada. Conservan la animación al apuntar, enfocar o tocar y respetan la preferencia de movimiento reducido.
- En **Dirección creativa / Diseño → Portada del libro en el portal del Autor**, el Especialista asignado puede subir la cara frontal de una portada aprobada. La imagen conserva sus proporciones. El formato de referencia es vertical, aproximadamente 468 × 641 px; no se usa la imagen de ejemplo del chat como portada de ningún proyecto.
- Se aceptan aprobaciones del concepto, la cubierta extendida y el ciclo anterior de portada. La imagen queda asociada a la aprobación correspondiente. Se conserva una imagen anterior aún aprobada hasta subir la nueva. Si se retira su aprobación, esa imagen deja de publicarse.

## Archivos y persistencia

Migración aditiva `0114_chat_and_book_covers`: conversaciones, mensajes, adjuntos, presencia por pestaña y versiones de imagen de portada. Aplicada en la base local.

Los archivos se transfieren como binario directamente a disco privado, con memoria acotada, comprobación de firma y límite aplicado durante la transferencia. La base guarda los metadatos; el API autenticado comprueba el acceso antes de servir los archivos. Se soportan rangos HTTP para audio y vídeo. No se exponen rutas del disco ni se sirven archivos desde `public`.

| Archivo | Límite individual |
| --- | --- |
| Imagen / portada | 20 MB |
| Audio | 50 MB |
| Vídeo | 200 MB |
| Adjuntos por mensaje | 5, hasta 400 MB en total |
| Grabación desde el chat | 5 minutos |

`PANHOUSE_MEDIA_DIR` permite configurar una carpeta privada persistente. El valor predeterminado es `.data/private-media`, excluido de Git. **El respaldo debe incluir PostgreSQL y esa carpeta**. En un despliegue con proxy, este debe permitir cuerpos de al menos 200 MB y tiempos suficientes para la transferencia. Los adjuntos enviados no expiran; las subidas pendientes sin enviar durante más de 24 horas se retiran cuando esa persona vuelve a subir archivos. Los pulsos antiguos se depuran al actualizar la presencia.

Respaldo previo a la migración local: `C:\Users\Jhose\.codex\backups\panhouse\before-chat-20261124.dump`.

## Validación

- 14 casos únicos de mensajería/portadas aprobados entre la ejecución completa y la repetición dirigida: la última ejecución completa aprobó 11 y detectó 3 fallos por asumir que una fecha SQL era un objeto Date. Se normalizó la fecha recibida como texto y los 3 casos afectados pasaron en la repetición.
- 24 pruebas aprobadas de recorrido, portada en ambas representaciones del libro, botón Ampliar y selección de reuniones.
- Verificación mediante el proxy real de Vite: Autor y Especialista obtienen HTTP 200 y la misma conversación para AFBB96. No se enviaron mensajes reales de prueba. Se mantiene el recorrido con 2 de 31 pasos registrados y una sola reunión accesible.
- Compilaciones de backend y frontend correctas. Comprobación TypeScript adicional y emisión del helper final correctas después de corregir la fecha. `git diff --check` correcto. En total, 38 casos únicos de esta entrega aprobados.
- Revisión visual pendiente: la herramienta de control del navegador agotó el tiempo al conectar con `service_info`. No se afirma una inspección visual de la interfaz ni una prueba real de micrófono/cámara.

### Ajuste del mapa sencillo

12 pruebas frontend aprobadas: topología de bifurcación/unión, agrupación de Calidad y sus nombres equivalentes, separación del interior y la portada, conservación de todos los pasos y sus estados, y representación sin textos de detalle hasta interactuar. El control nativo pudo observar el inicio del Autor, pero bloqueó la navegación al no poder verificar la URL de Chrome. La revisión visual del nuevo mapa permanece pendiente.
