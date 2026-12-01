# Scouty

Una aplicación en español para que los colaboradores de **HUNDRA** y **United Sports Agency** conviertan sus observaciones de un partido en un informe PDF. Diseñada para móvil, tableta y ordenador.

## Uso

1. Elige seguimiento HUNDRA, captación HUNDRA o captación United.
2. Completa los datos obligatorios. Las estadísticas admiten cero; la nota va de 0 a 10.
3. Pega todas las notas juntas en «Notas del partido». No hace falta ordenarlas ni clasificarlas.
4. Si quieres añadir un mapa, abre «Mapa de presencia» y toca las zonas observadas. Cada toque pasa por baja, media, alta y sin marcar. La portería rival está siempre a la derecha.
5. Pulsa «Crear informe con IA», revisa la redacción y confirma que la has revisado.
6. Descarga el PDF para compartirlo por el canal autorizado.

OpenAI lee las notas en conjunto y las organiza en visión general, táctica, técnica, físico, actitud, puntos fuertes, mejoras y conclusión final. El colaborador habla en primera persona del singular y se dirige de tú al jugador o jugadora. La redacción distingue lo observado de las valoraciones y conserva las incertidumbres; el colaborador debe revisarla. «Usar mis notas sin IA» crea un borrador literal sin atribuirle una redacción automática. La generación es pública y no pide códigos de acceso; la clave de OpenAI permanece exclusivamente en el servidor. Los borradores antiguos con notas por apartados se reúnen en una sola caja sin perder contenido.

La redacción utiliza GPT-6.2 Astra con razonamiento y criterio de ojeador: interpreta abreviaturas en contexto, conserva negaciones y cambios durante el partido y distingue decisiones de ejecuciones. Emplea vocabulario técnico cuando las observaciones lo justifican, sin completar las notas con acciones, motivos o cualidades inventadas. La mejora no elimina la necesidad de revisión humana. El modelo y los costes se detallan en [docs/IA.md](docs/IA.md).

El apartado «Conclusión final» aparece al final de la revisión y del PDF, a todo el ancho. La IA redacta un cierre breve con la voz del colaborador, dirigido al jugador y basado en las notas. Puede editarse o escribirse manualmente en los informes ya guardados. Si queda vacío, se omite en el PDF; los borradores anteriores se conservan sin exigir una nueva generación.

Durante la revisión puedes retocar cualquier apartado y pulsar «Corregir redacción con IA». Se corrige el texto actual, incluidos los añadidos manuales. La propuesta se compara con tu versión y solo se guarda al elegir «Aplicar corrección»; «Conservar mi texto» o cerrar la ventana deja el informe intacto. Después se puede seguir editando y confirmar la revisión antes de descargar. Esta corrección no vuelve a las notas originales ni cambia la ficha o el mapa.

## Tipos y campos obligatorios

| Tipo | Datos |
| --- | --- |
| Seguimiento HUNDRA | Nombre y apellidos, partido visto, resultado del partido, titular/suplente, minutos disputados, goles, asistencias, paradas, nota media |
| Captación HUNDRA | Los anteriores, más dorsal, equipo, liga y categoría |
| Captación United | Los de captación HUNDRA, más estudios y nivel alto/medio/bajo |

La interfaz recoge 9, 13 y 15 campos respectivamente. «Nombre y apellidos» ocupa un solo campo.

El mapa de presencia es opcional y manual, con 12 zonas y tres niveles de intensidad. Se guarda por separado en cada borrador y solo aparece en la revisión y el PDF cuando hay alguna zona marcada. «Limpiar mapa» conserva el texto y los datos del informe. No representa posiciones GPS, distancias, porcentajes ni tiempo medido; una zona sin marcar no implica ausencia. El mapa no se envía al servidor ni a OpenAI y no modifica la redacción. Cambiarlo requiere volver a revisar el PDF, pero no volver a generar con IA.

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

El PDF se genera en el dispositivo con jsPDF, sin subirlo a un servidor. Usa Bebas Neue para los titulares y tipografía estándar para el cuerpo, con soporte de español y texto occidental; normaliza la puntuación tipográfica y omite caracteres no compatibles, como emojis. No necesita ventana de impresión. Bebas Neue se distribuye bajo SIL Open Font License 1.1, incluida en `public/fonts/OFL.txt`.

Los informes siguen la estética del CV aportado como referencia: fondo oscuro, nombre destacado con parte del texto delineada, datos en tarjetas y análisis en dos columnas, sin fotografía. HUNDRA utiliza acentos celestes; United combina fondo azul marino y acentos rojos. Los logos originales conservan sus colores y se presentan sobre una placa blanca. La plantilla no copia datos biográficos, contactos, trayectoria, temporadas ni imágenes del CV de referencia. Las cabeceras con logo y los pies se repiten en las páginas necesarias; no se recorta la redacción para forzar una sola página. `src/brand-assets.js` conserva los PNG originales y `src/brands.js` define las paletas.

## Datos y privacidad

- El repositorio contiene exclusivamente código y ejemplos ficticios de pruebas. No deben añadirse informes ni datos personales a Git.
- Cada tipo tiene un borrador independiente en `localStorage`, en ese navegador y dispositivo. No hay cuenta, sincronización, base de datos ni copia de seguridad remota.
- Los borradores locales no están cifrados. En dispositivos compartidos, usa «Borrar este borrador» al terminar. Si el almacenamiento no está disponible, la interfaz lo indica y el trabajo permanece solo en memoria mientras la página esté abierta.
- Sin utilizar la IA, los datos de los informes no salen del navegador. Al generar con IA, la ficha y las notas pasan por el servidor de Scouty; este omite los identificadores de la ficha al llamar a OpenAI. Los datos personales escritos en las notas sí se envían. La aplicación carga tipografías de Google Fonts, con alternativas del sistema.
- No hay analítica ni seguimiento. Descargar un PDF no lo envía automáticamente a nadie.

## Conexión con IA

Consulta [docs/IA.md](docs/IA.md) para configurar el servidor y la conexión de GitHub Pages. `.env.example` contiene únicamente la URL pública; `server/.env.example` documenta las variables del servidor. Nunca incluyas claves reales en variables `VITE_`, en el navegador o en el repositorio.

## Publicación

El workflow comprueba la lógica, construye la aplicación y publica `dist/` con GitHub Pages. En **Settings → Pages → Build and deployment → Source**, selecciona **GitHub Actions**. Después ejecuta el workflow o sube un cambio a `main`.

La URL esperada para este repositorio es `https://antonio8aranda98-lang.github.io/scouty/` una vez el despliegue termine correctamente. El repositorio público permite consultar el código; los borradores locales no se publican.

## Alcance de esta primera versión

Incluye formularios, validaciones, una única caja de notas, revisión editable por apartados, borradores locales, PDF con varias páginas y servidor de redacción con OpenAI. El servicio requiere configurar secretos antes de usarse. No se han añadido fichajes, pagos, promesas de becas ni decisiones automatizadas.

Código © Antonio Aranda. No se concede una licencia de reutilización por el mero hecho de que el repositorio sea público. HUNDRA y United Sports Agency conservan sus marcas.
