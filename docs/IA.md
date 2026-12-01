# Redacción con OpenAI

La web de GitHub Pages llama al servidor Node.js de `server/`. El navegador nunca recibe la clave OpenAI. La conexión requiere configurar los secretos del servidor y la URL pública en la compilación de la web.

## Servidor en Render

Crea un Web Service desde este repositorio y la rama `main`. Usa Node.js 22 o posterior, build `npm ci` y start `npm start`. La fuente de configuración es **Environment** de Render; no hay un Blueprint que sobrescriba las variables.

| Variable | Valor |
| --- | --- |
| `OPENAI_API_KEY` | Clave del proyecto Scouty, introducida directamente en Render |
| `OPENAI_MODEL` | `gpt-6.2-astra` |
| `ALLOWED_ORIGINS` | `https://antonio8aranda98-lang.github.io`, sin ruta |

El acceso a la IA es público por decisión del propietario: no hay cuentas, códigos ni cabecera de autorización. `ACCESS_CODES` ya no se utiliza; una variable antigua con ese nombre no tiene efecto. La clave OpenAI sigue siendo privada y solo se configura en el servidor.

`GET /health` devuelve `ok` y `aiReady`. El segundo indica que existen las variables necesarias, pero no demuestra que la clave sea válida o tenga saldo. Eso se verifica con una generación real de prueba. Si faltan secretos, la generación devuelve 503.

## Conexión de la web

Configura `VITE_AI_ENDPOINT=https://URL-DEL-SERVIDOR/reports` al compilar. La URL es pública. Nunca pongas secretos en variables `VITE_`.

La web espera hasta 120 segundos a que despierte un servidor gratuito, y hasta 120 segundos adicionales para la redacción. El servidor cancela la llamada a OpenAI a los 110 segundos. No se reintenta automáticamente una generación para evitar gasto duplicado.

## Datos y revisión

La ficha y las notas llegan por HTTPS al servidor de Scouty. Este valida los campos y omite campos desconocidos. A OpenAI envía las notas y, si existen, categoría, titular/suplente, minutos, goles, asistencias, paradas, nota y nivel. **Omite de la ficha nombre, equipo, liga, partido, resultado y estudios.** Los datos personales escritos dentro de las notas sí se envían.

Se usa Responses API con `store:false`, esquema JSON estricto y GPT-6.2 Astra por defecto. La generación emplea razonamiento `medium` y un máximo de 8.000 tokens; la corrección del texto editado emplea `low` y 16.000. Estos presupuestos incluyen razonamiento interno y texto final, no son una longitud objetivo del informe. No se usan herramientas externas, archivos, búsquedas ni conversaciones persistentes. `store:false` no significa retención cero: se aplican los [controles de datos de OpenAI](https://developers.openai.com/api/docs/guides/your-data).

La configuración anterior usaba GPT-6.1 Terra sin razonamiento. El nuevo modelo prioriza la calidad y tiene una tarifa por token superior: consulta las tarifas actuales de [Astra](https://developers.openai.com/api/docs/models/gpt-6.2-astra) y [Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra). El razonamiento también se factura como salida. No hay un coste fijo por informe; depende de las notas, del texto y del razonamiento consumido. No se sustituye automáticamente por un modelo inferior si falla.

El servidor no guarda informes ni registra notas, claves o respuestas. Los borradores y PDF permanecen en el dispositivo. Las instrucciones piden basarse en las observaciones; esto reduce las invenciones, pero el colaborador debe revisar siempre el resultado antes de descargarlo.

`server/scouting-instructions.js` define el criterio de ojeador: conservar negaciones, sujeto, fase de juego, momento y grado de certeza; separar decisión y ejecución; no convertir escasa participación en desinterés ni una acción aislada en una cualidad permanente. Los tecnicismos solo se emplean cuando la acción descrita los respalda. Las ambigüedades relevantes se expresan como límites de observación y las contradicciones no se resuelven inventando hechos. No se deducen lesiones, carácter, causas físicas ni proyecciones sin evidencia.

La entrada principal es una única caja con todas las notas mezcladas. El servidor pide al modelo leerlas en conjunto, redactar una síntesis con sentido y distribuir el análisis en los ocho apartados. El colaborador es quien habla: toda la redacción usa primera persona del singular para observaciones y recomendaciones, y segunda persona del singular para dirigirse al jugador o jugadora. Evita atribuciones como «el colaborador detalla», «según las notas» y descripciones del destinatario en tercera persona. La conclusión final cierra el análisis en un párrafo breve con la valoración global y, cuando consta en las notas, una prioridad de trabajo. No debe inventar potencial futuro ni repetir la introducción. La síntesis no debe repetir la ficha estadística y las secciones sin evidencia quedan vacías. El diseño visual se aplica con una plantilla común inspirada en el CV de referencia, sin fotos ni copia de sus datos personales. El modelo redacta el texto; no genera imágenes ni modifica el diseño del PDF.

## Corrección durante la revisión

«Corregir redacción con IA» envía `{ "version": 1, "type": "hundra|scouting|united", "operation": "proofread", "report": { ... } }` al mismo endpoint. Solo el texto actual del informe y el tipo llegan a OpenAI; no se envían la ficha, el mapa ni las notas originales. El límite es de 15.000 caracteres por apartado y 40.000 en total. Las instrucciones piden corregir ortografía y redacción conservando el significado, cada apartado, las negaciones y las cifras. Se rechazan respuestas que añadan o vacíen apartados o cambien las cifras de un apartado. La revisión humana permite comparar y decidir: la propuesta no sustituye el texto hasta que se aplica. Ante un error o al cancelar, el informe editado se conserva. Comparte las cuotas de generación y los tiempos de espera.

## Cuotas y coste

- Generación pública sin autenticación, con CORS limitado al origen configurado para navegadores. CORS no impide llamadas directas desde otros clientes.
- Hasta 40.000 caracteres en la caja única y 200 KB por petición HTTP; validación de servidor para los tres formularios. Por compatibilidad, los clientes antiguos pueden enviar apartados de hasta 12.000 caracteres con un total máximo de 40.000.
- Hasta 10 intentos por hora, 100 al día y 2 generaciones simultáneas, compartidos por todos los visitantes del servicio. Los fallos del proveedor también consumen cuota.
- **Los contadores están en memoria y se reinician al reiniciar o redesplegar el proceso. No son un tope mensual de gasto.** El día se calcula en UTC. Una cuota persistente requiere almacenamiento duradero.
- No se implementan compras ni recargas. El propietario controla facturación, saldo y límites en OpenAI; debe comprobar qué límites detienen peticiones y cuáles solo generan alertas.
- El plan gratuito de Render se suspende por inactividad y tiene cuotas de recursos compartidas; consulta sus [limitaciones](https://render.com/docs/free).

## Contrato y pruebas

`POST /reports` con `Content-Type: application/json`, sin cabecera de autorización.

Entrada: `{ "version": 1, "type": "hundra|scouting|united", "data": { ... }, "notes": { ... } }`. Los campos se definen en `src/model.js`.

Salida: `{ "report": { "general": "", "tactics": "", "technique": "", "physical": "", "attitude": "", "strengths": "", "improvements": "", "conclusion": "" } }`. Todos los valores son texto y al menos uno contiene observaciones. Un apartado sin evidencia queda vacío.

Errores: 400 datos, 403 origen, 413 tamaño, 415 formato, 422 rechazo, 429 cuota/concurrencia, 502 proveedor/formato, 503 configuración o límite del proveedor, 504 timeout. Las notas se conservan y no se exponen detalles privados del proveedor.

`npm test` cubre acceso público, CORS, manipulación de campos, minimización de datos, formato de salida, fallos, cuotas y timeout con un proveedor simulado, sin consumo de saldo. La prueba real final debe usar datos ficticios y verificar redacción, revisión y descarga PDF.
