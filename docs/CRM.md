# CRM privado de scouting

Activado en diciembre de 2026 en https://scouty-crm.onrender.com, con servicio y disco propios, acceso privado e histórico importado. La demo usa exclusivamente datos ficticios. El histórico real permanece fuera de Git y del directorio público.

## Acceso y recorrido

- Scouty público conserva el editor individual de nuestros jugadores HUNDRA, su PDF y su IA sin contraseña.
- Las tarjetas de HUNDRA captación y United femenino enlazan al CRM privado con `VITE_CRM_URL`. Sin esa URL muestran que el acceso está en preparación. Los borradores antiguos no se eliminan ni se transmiten automáticamente.
- Antonio crea los usuarios y contraseñas iniciales. Ve ambas marcas, todo el CRM, el equipo y las comisiones. Cada colaborador ve la agenda compartida y solo sus seleccionados, informes y comisiones.
- El ojeador elige los partidos del fin de semana. Sus equipos pendientes se reservan para evitar visitas repetidas. La elección no genera comisión.
- Registra resultado, nombre o dorsal, equipo, contacto del jugador/familia y una valoración breve por seleccionado. Puede pegar notas juntas y generar/corregir resúmenes con IA, o escribirlos manualmente.
- Revisa y envía el informe. Una transacción registra el partido visto, sus equipos observados y los seleccionados, y permite contar la comisión. Repetir el envío no duplica registros ni importes. El informe publicado se conserva como evidencia y puede descargarse en PDF con los logos originales.
- Sin contacto, la selección se guarda en `pending_contact`, «Pendiente de conseguir contacto». Queda fuera del seguimiento activo y de las tasas de conversión; el partido sí cuenta. Solo Antonio añade el contacto y cambia estados. Guardar contacto en esa etapa la pasa a «Contactado».
- El CRM central y el individual consultan las mismas filas. Los borradores se guardan automáticamente tras una pausa de escritura, conservando las ediciones realizadas durante un guardado en curso. La vista se refresca cada 25 segundos cuando está visible y no hay un formulario abierto. En una ficha de colaborador hay un botón de actualización; no se reemplazan ediciones en curso.

El CRM usa Kanban con nueve etapas, en este orden: pendiente de conseguir contacto, contactado, contesta, reunido, contrato enviado, frío, templado, caliente y firmado. Antonio puede arrastrar tarjetas o cambiar el estado desde su ficha. Entrar en firmado exige registrar la fecha real; salir requiere rectificación. Las notas internas son exclusivas de Antonio: se eliminan de las respuestas de los colaboradores y no se envían a la IA ni al PDF. Los perfiles nuevos con contacto entran en Contactado.

## Equipos y agenda

Identidad exacta: para RFFM se usa **marca + categoría + temporada + ID federativo del equipo**. También se conserva el alias por nombre completo para respetar reservas manuales anteriores. Se normalizan mayúsculas y espacios; no se fusionan coincidencias parciales ni se deducen alias. Juvenil y sénior del mismo club cuentan como equipos distintos, conforme a la aclaración del usuario. La liga no crea un equipo diferente.

- Verde: ninguno visto.
- Naranja: uno visto; solo se puede observar y seleccionar jugadores del otro.
- Rojo: ambos vistos; no se puede elegir de nuevo.
- Una reserva activa impide que otro partido vuelva a reservar el mismo equipo. Liberar una elección libera sus equipos; la cancelación por Antonio hace lo mismo.
- Solo el envío de un informe completo convierte reservas en observaciones. Una rectificación de asistencia exige motivo, queda auditada, libera esa observación y cambia el cálculo mensual.

La agenda se sincroniza con la fuente oficial: RFFM, fútbol 11, todas las divisiones y grupos cadete/juvenil masculino salvo División de Honor y Nacional juvenil; United femenino juvenil y sénior en Primera, Preferente y Autonómica. Excluir equipos concretos HUNDRA consultando RFHF, sin confundir categorías ni equipos A/B. El catálogo se descubre en la página pública de resultados, cada competición enumera sus grupos mediante el filtro oficial y se consulta su calendario. Se cargan los próximos 14 días y se vuelven a comprobar los encuentros ya registrados, incluidos los trasladados fuera de esa ventana. No se adivinan IDs ni fechas.

La tarea se ejecuta en el servicio CRM existente, al iniciar si procede y cada seis horas. Antonio puede solicitar una actualización desde Agenda; permite adelantarla cada 15 minutos, respetando siempre las pausas exigidas por la fuente. No requiere cron externo ni otro servicio de pago. Solo una sincronización puede ejecutarse a la vez. Ante 403/429 se respeta Retry-After (al menos una hora); ante errores se mantienen los últimos datos válidos. La UI muestra progreso, última actualización y fallos parciales. Los datos con más de 36 horas sin verificar impiden nuevas reservas y envío de informes hasta actualizar.

Las exclusiones se consultan en el registro público RFHF y su registro verificado compacto de la misma revisión y temporada. Solo se guardan IDs de equipos, sin nombres ni fichas de jugadores de la cartera. Se respetan bajas y cambios pendientes, sin reutilizar el equipo anterior ni unir nombres parecidos. Las participaciones adicionales verificadas en RFHF también excluyen esos equipos. Si ambos rivales están excluidos, el encuentro no es seleccionable; si solo lo está uno, se puede observar únicamente al rival disponible. La UI identifica qué equipos están excluidos.

Si cambia un encuentro sin reservas ni informes, se actualiza por ID, sin duplicarlo. Si ya hay reserva o borrador, un cambio de horario/campo queda pendiente de Antonio; al confirmarlo se comprueba el máximo mensual y los borradores conservan notas pero exigen revisión nueva. Nunca se trasladan selecciones a otros equipos ni se reescriben informes enviados o sus comisiones. Un encuentro ausente solo se marca no disponible tras recibir correctamente su calendario completo; un fallo de red no equivale a cancelación.

La localidad se consulta en la ficha oficial del campo y se cruza exactamente con la lista de municipios. No se deduce del club ni de su nombre; los desconocidos quedan sin asignar. La caché dura siete días; se limitan a 60 las consultas de campos por pasada, completando la cobertura gradualmente. No se borra una localidad válida por un error temporal. El enriquecimiento de localidad no modifica evidencias de partidos ya vistos.

Tablas añadidas en la migración aditiva: `rffm_matches`, `agenda_exclusions`, `agenda_state`. No se altera ni reimporta el histórico. Búsqueda por equipo/campo/municipio, filtros de fechas y paginación de 30 encuentros evitan un listado inmanejable.

## Comisiones

Una base conjunta por colaborador, ambas marcas: **25 € por partido con informe enviado**, máximo **12 partidos elegidos o vistos por mes**, hasta 300 €. Se usa el mes de la fecha del partido en el calendario local de Madrid, no la fecha de envío. No se admiten partidos futuros como vistos.

Firmas: HUNDRA 100 €, United 150 €, en el mes de la fecha real de firma. Solo Antonio registra firmas; se exige colaborador y contacto. Un cambio ordinario de etapa no borra una comisión de firma. Las rectificaciones requieren motivo y conservan el evento anulado y su auditoría. Los importes son cálculos, no justificantes de pago.

## Histórico United

Fuente confirmada por Antonio: la hoja histórica de United femenino confirmada por Antonio. Reconciliación y recuentos en el directorio privado de importación. Archivo privado: `tmp/crm-import/united-fem-source.json` (ignorado por Git, modo 600).

Cada registro conserva fila, cabeceras, celdas y comentarios originales. Estado interpretado de columnas explícitas y adaptado a las nueve etapas actuales; «AÑO QUE VIENE» se agrupa en Frío conservando el original íntegro; no se usan la columna MES ni la columna I sin cabecera como fecha de firma. No se inventan equipo, categoría, municipio, fecha de observación ni ojeador. Las firmas históricas sin fecha no crean eventos de comisión. El histórico ya trabajado conserva sus estados originales; la etapa de contacto pendiente se aplica a nuevas selecciones de partido.

**Separación por procedencia:** «CRM nuevo» contiene exclusivamente las selecciones generadas desde los informes de partido. «Histórico» es un Kanban separado de consulta, disponible para Antonio. Las fichas históricas no permiten cambios, arrastres, firmas, asignaciones ni rectificaciones; el servidor también rechaza estas operaciones. Se usa `source_key`, no la fecha de importación, para determinar el origen. Inicio y seguimiento diario muestran solo registros nuevos.

Las métricas acumuladas incluyen ambos orígenes por defecto. El selector «Origen de los datos» permite consultar CRM nuevo, Histórico o ambos. Filtrar por mes de observación sigue excluyendo históricos sin fecha. Esta separación no borra filas, no reinicia métricas ni crea comisiones retroactivas.

La importación es idempotente por fuente y fila. Si una fila ya importada cambia, se detiene toda la repetición para revisión, sin sobrescribir el seguimiento de Antonio. No se fusionan personas por nombres similares ni idénticos. Solo el propietario puede importar, desde CLI o `POST /api/import/united` con sesión, origen y CSRF.

## Seguridad y persistencia

Servicio Node separado del API público: `npm run crm:start`. SQLite con WAL, claves foráneas y transacciones inmediatas, en **disco persistente**. Nunca dentro de `dist/` ni en Git. Contraseñas con scrypt N=65536, r=8, p=2, sal aleatoria; sesiones opacas con hash en BD, cookie HttpOnly/Secure/SameSite=Lax, 12 h máximas y 30 min de inactividad. CSRF, origen estricto, rate limit de acceso y revocación al desactivar/restablecer cuentas. Filtros de propiedad aplicados en servidor a cada consulta, antes de devolver datos.

`CRM_AI_TOKEN` es un secreto nuevo compartido entre el CRM y `scouty-ai`. El API público solo admite HUNDRA individual sin ese secreto. La captación, incluso formatos antiguos, exige el secreto servidor a servidor. No trasladar la clave de OpenAI al navegador ni al CRM. El campo estructurado de contacto se omite de OpenAI; los contactos pegados en notas sí llegarían al proveedor, por eso la UI pide evitarlos.

No crear usuarios reales de prueba, contraseñas por defecto ni datos demo en producción. La cuenta inicial se crea **personalmente por Antonio** en una terminal interactiva:

```sh
npm run crm:owner
```

Pide usuario, nombre y contraseña dos veces con entrada oculta. Rechaza un segundo administrador y contraseñas como argumentos. No poner contraseñas en chat, comandos, historial o archivos de configuración.

## Operación y despliegue

Servicio existente `scouty-crm`, Frankfurt, una instancia de 0.5 CPU / 512 MB, Node 24 y disco de 1 GB en `/var/data`. Coste autorizado: 7 USD/mes de cómputo + 0,25 USD/GB/mes, antes de impuestos y extras de consumo. Auto deploy desactivado; desplegar manualmente después de las comprobaciones y de integrar el cambio revisado.

- Build: `npm ci --include=dev && npm run build`.
- Inicio: `CRM_ORIGIN=${CRM_ORIGIN:-$RENDER_EXTERNAL_URL} npm run crm:start`.
- `NODE_ENV=production`, `CRM_DATA_DIR=/var/data`, `CRM_ORIGIN` con el origen HTTPS real; health `/health`.
- Preservar el disco, las cuentas, los secretos y los originales del histórico. Verificar integridad, recuentos y contenido antes/después; nunca reimportar para desplegar un cambio visual.
- Antes de publicar: `npm test` y `npm run build`, pruebas HTTP de permisos y comprobación visual local con datos ficticios. El despliegue del CRM no requiere redesplegar la IA si esta no cambia.
- Cargar únicamente calendarios y registros reales verificados. Las pruebas con colaboradores y sus contraseñas pertenecen a un entorno separado. Las pruebas de OpenAI real usan datos ficticios y consumen la API solo cuando se necesitan.

## Copias y cartografía

```sh
npm run crm:backup
npm run crm:import -- /ruta/privada/united-fem-source.json
```

La copia usa `VACUUM INTO` y comprueba integridad al abrirla. Se guarda en el directorio privado `backups` del CRM, nunca se sirve por HTTP. Programar y verificar copias externas antes de operación estable; un disco persistente y una copia en el mismo disco no cubren la pérdida completa del servicio. No usar una restauración de snapshot de disco como sustituto de una copia consistente de SQLite.

Cartografía pública empaquetada: Ayuntamiento de Madrid, MunicipiosCAM (capa 4), Madrid mediante los 21 distritos agrupados (capa 3). CC BY 4.0, simplificada, consulta 08/12/2026; dos zonas comunales se conservan sin selector de municipio. Fuente y transformación en `public/madrid-municipios.json`. La UI atribuye la fuente. No se envían leads a geocodificadores ni proveedores de mapas. Los datos sin ubicación quedan fuera del mapa; periodos usan fecha de observación y excluyen históricos sin ella.
