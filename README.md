# Scouty

Una aplicación en español para que los colaboradores de **HUNDRA** y **United Sports Agency** conviertan sus observaciones de un partido en un informe PDF. Diseñada para móvil, tableta y ordenador.

## Uso

**Nuestros jugadores HUNDRA sigue siendo un informe individual**, con los mismos campos obligatorios, notas, revisión, mapa y PDF.

**Captación HUNDRA y captación United son informes globales del partido**, con una ficha breve para cada seleccionado:

1. Completa una sola vez el partido y el resultado. Liga, categoría, fecha y campo son opcionales.
2. Añade a los seleccionados: basta nombre **o** dorsal y equipo. Se admiten entre 1 y 20 personas, incluidas las 7–8 habituales. Posición, participación, minutos, estadísticas y nota son opcionales; United añade estudios y nivel opcionales. Un campo vacío significa desconocido, no cero.
3. Pega todas las notas juntas, identificando cada persona por nombre o dorsal **y equipo**. La IA separa la lectura global y las observaciones individuales, sin mezclar a quienes llevan el mismo dorsal en equipos rivales. Una nota ambigua se conserva como duda en el contexto global.
4. Revisa y edita la lectura global, el único resumen de nivel de cada persona y la conclusión global. Los resúmenes se muestran abiertos, sin apartados por aspectos. Puedes saltar a cada persona desde el índice y usar «Corregir redacción con IA» para corregir también tus añadidos, comparando la propuesta antes de aplicarla.
5. Confirma la revisión y descarga **un único PDF** con portada, partido, índice enlazado, resúmenes de nivel y conclusión global. Mantiene el logo y los colores de cada marca, sin fotos.

En captación la IA redacta un único resumen breve del nivel observado por persona, normalmente de uno o dos párrafos, sin separar táctica, técnica, físico ni otros aspectos. Integra solo lo que las notas permiten valorar y no asigna automáticamente niveles alto/medio/bajo ni notas numéricas. El PDF agrupa varios resúmenes en cada página cuando caben. Los informes anteriores reúnen sus textos en ese campo sin perder ediciones, datos ni mapas.

En captación, el ojeador escribe en primera persona y describe en tercera persona a cada seleccionado, para la revisión interna del conjunto. En el seguimiento individual HUNDRA se mantiene el trato directo de tú al jugador.

La redacción usa GPT-6.2 Astra con razonamiento y terminología de ojeador cuando la evidencia la respalda. Conserva negaciones, cambios durante el partido y dudas; distingue decisiones de ejecuciones y no completa las notas con acciones, motivos o cualidades inventadas. La mejora no elimina la revisión humana. El modelo y los costes se detallan en [docs/IA.md](docs/IA.md).

«Usar mis notas sin IA» conserva el texto literal. En captación lo coloca en la lectura global, sin repartirlo arbitrariamente entre los perfiles: estos se pueden completar a mano. Los apartados vacíos se omiten en el PDF; si un seleccionado no tiene notas atribuibles, aparece como observación pendiente, sin valoración negativa.

El mapa de presencia sigue siendo opcional y manual, con 12 zonas y tres niveles de intensidad. En captación cada persona tiene el suyo en «Datos opcionales y mapa individual». La portería rival está siempre a la derecha y una zona sin marcar significa que no hay datos. No representa GPS, distancias, porcentajes ni tiempo medido; no se envía al servidor ni a OpenAI.

## CRM privado de captación

La ampliación de captación y United femenino incluye agenda compartida con reserva y semáforo de equipos ya vistos, informes breves por partido, CRM con permisos por ojeador y estados exclusivos de Antonio, importación histórica, comisiones mensuales y métricas por municipio, categoría y liga. Solo nuestros jugadores HUNDRA conserva el acceso público. La captación exige usuario y contraseña.

El CRM está activo en https://scouty-crm.onrender.com con servicio y disco propios. El CRM nuevo y el histórico de consulta están separados; las métricas permiten ver cada origen o el acumulado. No se publica histórico ni datos privados en Pages. Las instrucciones, reglas, pruebas y operación están en [docs/CRM.md](docs/CRM.md).

## Borradores y compatibilidad

El seguimiento individual conserva su borrador en `scouty-drafts-v1`. La captación global usa `scouty-match-drafts-v1`, con un borrador independiente para cada marca. La primera vez incorpora la antigua ficha individual de captación como primer seleccionado, conservando datos, notas, texto editado y mapa. La copia individual anterior sigue en su clave original. Al confirmar «Borrar este borrador» en captación se eliminan el borrador global y esa copia individual del mismo tipo. No se convierte el seguimiento de nuestros jugadores en un informe global.

Modificar las notas, la selección o la ficha de captación exige regenerar el informe para incorporar esos cambios. Las ediciones del texto y los mapas requieren revisar de nuevo antes de descargar. Una generación o corrección fallida conserva el texto existente. La corrección solo se aplica al aceptarla; cerrar o conservar deja el texto intacto.

## Desarrollo

Requisitos: Node.js 22 o posterior y npm.

```sh
npm ci
npm run dev
```

```sh
npm test
npm run build
npm run preview
```

El PDF se genera en el dispositivo con jsPDF, sin subirlo a un servidor. Usa Bebas Neue para los titulares y tipografía estándar para el cuerpo, con soporte de español y texto occidental; normaliza la puntuación tipográfica y omite caracteres no compatibles, como emojis. La descarga habitual no necesita ventana de impresión. Bebas Neue se distribuye bajo SIL Open Font License 1.1, incluida en `public/fonts/OFL.txt`.

En los informes individuales HUNDRA, el generador queda cargado al abrir la aplicación: no requiere descargar módulos al pulsar el botón del PDF. Después de prepararlo aparecen enlaces para descargarlo de nuevo o abrirlo en el visor del navegador. Si se edita el informe, esos enlaces se retiran y hay que revisar y preparar la versión actualizada. También está disponible **Guardar mediante impresión**: abre el menú de impresión para elegir **Guardar como PDF**, con el texto revisado completo y el mapa. Esta alternativa no depende del generador de descarga ni envía el informe a un servidor. Si la preparación falla, aparece una referencia del error, sin incluir datos ni notas del jugador.

Los informes siguen la estética del CV aportado como referencia: fondo oscuro, nombre destacado con parte del texto delineada, datos en tarjetas y análisis en dos columnas, sin fotografía. HUNDRA utiliza acentos celestes; United combina fondo azul marino y acentos rojos. Los logos originales conservan sus colores y se presentan sobre una placa blanca. La plantilla no copia datos biográficos, contactos, trayectoria, temporadas ni imágenes del CV de referencia. Las cabeceras con logo y los pies se repiten en las páginas necesarias; no se recorta la redacción para forzar una sola página. `src/brand-assets.js` conserva los PNG originales y `src/brands.js` define las paletas.

## Datos y privacidad

- El repositorio contiene exclusivamente código y ejemplos ficticios de pruebas. No deben añadirse informes ni datos personales a Git.
- El editor público conserva sus borradores en `localStorage`, en ese navegador y dispositivo. El nuevo CRM privado usa cuentas, sesiones y almacenamiento persistente separado; no guarda sus datos en `localStorage`.
- Los borradores locales no están cifrados. En dispositivos compartidos, usa «Borrar este borrador» al terminar. Si el almacenamiento no está disponible, la interfaz lo indica y el trabajo permanece solo en memoria mientras la página esté abierta.
- Sin utilizar la IA, los datos de los informes no salen del navegador. Al generar con IA, la ficha y las notas pasan por el servidor de Scouty. En seguimiento individual se omiten los identificadores de la ficha al llamar a OpenAI; en captación global se envían nombre o dorsal, equipo y datos deportivos necesarios para atribuir correctamente las notas. Los estudios, mapas, fecha y campo no se envían a OpenAI como campos estructurados. Los datos personales escritos en las notas sí se envían. La aplicación carga tipografías de Google Fonts, con alternativas del sistema.
- No hay analítica ni seguimiento. Descargar un PDF no lo envía automáticamente a nadie.

## Conexión con IA

Consulta [docs/IA.md](docs/IA.md) para configurar el servidor y la conexión de GitHub Pages. `.env.example` contiene únicamente la URL pública; `server/.env.example` documenta las variables del servidor. Nunca incluyas claves reales en variables `VITE_`, en el navegador o en el repositorio.

## Publicación

El workflow comprueba la lógica, construye la aplicación y publica `dist/` con GitHub Pages. En **Settings → Pages → Build and deployment → Source**, selecciona **GitHub Actions**. Después ejecuta el workflow o sube un cambio a `main`.

La URL esperada para este repositorio es `https://antonio8aranda98-lang.github.io/scouty/` una vez el despliegue termine correctamente. El repositorio público permite consultar el código; los borradores locales no se publican.

## Alcance de esta primera versión

Incluye seguimiento individual HUNDRA, captación global de ambas marcas, formularios, validaciones, una única caja de notas, revisión editable por perfil, borradores locales, PDF con varias páginas y servidor de redacción con OpenAI. El servicio requiere configurar secretos antes de usarse. No se han añadido fichajes, pagos, promesas de becas ni decisiones automatizadas.

Código © Antonio Aranda. No se concede una licencia de reutilización por el mero hecho de que el repositorio sea público. HUNDRA y United Sports Agency conservan sus marcas.


La agenda privada permite a Antonio asignar partidos a sus ojeadores y planificar por día, franja de inicio y varios municipios (mediante clics o un recuadro en el mapa). Los colaboradores consultan sus asignaciones y registran informes; pueden incorporar leads externos sin vincularlos a un partido. En United, las consultas individuales a fichas públicas RFFM permiten guardar recuentos agregados por año de nacimiento, con indicación de datos sin comprobar. Consulta la guía de [CRM](docs/CRM.md).
