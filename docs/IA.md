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

La web espera hasta 120 segundos a que despierte un servidor gratuito, y hasta 120 segundos adicionales para la redacción. En captación global la redacción espera hasta 240 segundos y el servidor cancela a los 220; en seguimiento individual los límites siguen siendo 120 y 110 segundos respectivamente. No se reintenta automáticamente una generación para evitar gasto duplicado.

## Datos y revisión

En seguimiento individual, la ficha y las notas llegan por HTTPS al servidor de Scouty. Este valida los campos y omite campos desconocidos. A OpenAI envía las notas y, si existen, categoría, titular/suplente, minutos, goles, asistencias, paradas, nota y nivel. **Omite de la ficha nombre, equipo, liga, partido, resultado y estudios.** Los datos personales escritos dentro de las notas sí se envían.

Para seguimiento individual se usa Responses API con `store:false`, esquema JSON estricto y GPT-6.2 Astra por defecto. La generación emplea razonamiento `medium` y un máximo de 8.000 tokens; la corrección del texto editado emplea `low` y 16.000. Estos presupuestos incluyen razonamiento interno y texto final, no son una longitud objetivo del informe. No se usan herramientas externas, archivos, búsquedas ni conversaciones persistentes. `store:false` no significa retención cero: se aplican los [controles de datos de OpenAI](https://developers.openai.com/api/docs/guides/your-data).

La configuración anterior usaba GPT-6.1 Terra sin razonamiento. El nuevo modelo prioriza la calidad y tiene una tarifa por token superior: consulta las tarifas actuales de [Astra](https://developers.openai.com/api/docs/models/gpt-6.2-astra) y [Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra). El razonamiento también se factura como salida. No hay un coste fijo por informe; depende de las notas, del texto y del razonamiento consumido. No se sustituye automáticamente por un modelo inferior si falla.

El servidor no guarda informes ni registra notas, claves o respuestas. Los borradores y PDF permanecen en el dispositivo. Las instrucciones piden basarse en las observaciones; esto reduce las invenciones, pero el colaborador debe revisar siempre el resultado antes de descargarlo.

`server/scouting-instructions.js` define el criterio de ojeador: conservar negaciones, sujeto, fase de juego, momento y grado de certeza; separar decisión y ejecución; no convertir escasa participación en desinterés ni una acción aislada en una cualidad permanente. Los tecnicismos solo se emplean cuando la acción descrita los respalda. Las ambigüedades relevantes se expresan como límites de observación y las contradicciones no se resuelven inventando hechos. No se deducen lesiones, carácter, causas físicas ni proyecciones sin evidencia.

En seguimiento individual, la entrada principal es una única caja con todas las notas mezcladas. El servidor pide al modelo leerlas en conjunto, redactar una síntesis con sentido y distribuir el análisis en los ocho apartados. El colaborador es quien habla: toda la redacción usa primera persona del singular para observaciones y recomendaciones, y segunda persona del singular para dirigirse al jugador o jugadora. Evita atribuciones como «el colaborador detalla», «según las notas» y descripciones del destinatario en tercera persona. La conclusión final cierra el análisis en un párrafo breve con la valoración global y, cuando consta en las notas, una prioridad de trabajo. No debe inventar potencial futuro ni repetir la introducción. La síntesis no debe repetir la ficha estadística y las secciones sin evidencia quedan vacías. El diseño visual se aplica con una plantilla común inspirada en el CV de referencia, sin fotos ni copia de sus datos personales. El modelo redacta el texto; no genera imágenes ni modifica el diseño del PDF.

## Captación global (versión 2)

Solo `scouting` y `united` utilizan este formato; `hundra` conserva el informe individual y el contrato versión 1. La versión 1 de los clientes anteriores sigue admitiéndose.

La ficha del partido requiere partido y resultado. Liga, categoría, fecha y campo son opcionales. Se admiten de 1 a 20 seleccionados con ID estable y una ficha breve: nombre o dorsal y equipo. El resto de campos individuales es opcional, incluidos estudios y nivel en United. Los valores vacíos son desconocidos, nunca cero. Se rechazan IDs repetidos, un mismo dorsal o nombre duplicado en un equipo y estadísticas opcionales inválidas. El mismo dorsal en dos equipos rivales es válido.

Entrada: `{version:2,profileFormat:"summary",type:"scouting|united",data:{match,result,league,category,date,venue},players:[{id,data:{name,number,team,position,...}}],notes:{general:"Todas las notas juntas"}}`.

Salida: `{report:{general:"Lectura global",players:[{id,summary:"Resumen de su nivel observado"}],conclusion:"Conclusión global"}}`.

Cada persona tiene un único resumen breve de nivel, sin apartados por dimensiones. Se integran las observaciones relevantes en uno o dos párrafos, normalmente 60-110 palabras con evidencia suficiente. No se asigna automáticamente Alto/Medio/Bajo ni una nota: solo se conserva la valoración aportada por el colaborador. La respuesta debe contener exactamente una entrada por ID seleccionado. El servidor rechaza perfiles desconocidos, duplicados u omitidos y normaliza el orden a la lista original. El modelo atribuye acciones por nombre, dorsal y equipo, deja vacíos los perfiles sin observaciones atribuibles y conserva las dudas relevantes en la lectura global. No reparte observaciones colectivas entre todas las personas. El ojeador mantiene la primera persona al valorar y describe a los seleccionados en tercera persona; este informe global es para revisión interna, no una carta dirigida a una sola persona.

A OpenAI se envían notas, liga/categoría y los campos individuales necesarios: nombre, dorsal, equipo, posición y datos deportivos indicados. Se omiten estudios, mapas, fecha, campo, partido y resultado como campos estructurados. La identidad mínima es necesaria para distinguir las observaciones de personas distintas. Los datos personales incluidos en las notas sí se envían. La interfaz lo explica antes de generar.

La generación global usa el mismo modelo con razonamiento `medium` y hasta 16.000 tokens; la corrección global usa `low` y hasta 32.000, incluyendo razonamiento y texto. La lectura y conclusión globales admiten 15.000 caracteres cada una. Los resúmenes y el conjunto del texto admiten como máximo 120.000 caracteres para conservar también los textos migrados extensos; el cuerpo HTTP sigue limitado a 200 KB. Un informe global cuenta como una solicitud de la cuota compartida, aunque su coste depende de la extensión y el número de perfiles. No se hacen llamadas separadas por cada seleccionado.

Para corregir se envía `{version:2,profileFormat:"summary",type,operation:"proofread",report}`: solo el informe editado, sin ficha ni notas originales. Se comparan antes/después la lectura global, el resumen de cada persona y la conclusión global. Se rechazan altas, bajas, cambios de ID, altas o vaciados de resúmenes y cambios de cifras dentro de cada texto. No se sustituyen los textos hasta que el usuario acepta la propuesta.

Los clientes de captación anteriores que no envían `profileFormat:"summary"` conservan temporalmente el contrato de ocho apartados. La web actual transforma los informes anteriores a `{id,summary}`, uniendo los textos por párrafos sin títulos añadidos y sin modificar los originales de entrada. Solo se solicita el formato breve al generar de nuevo; la corrección mantiene íntegramente el resumen actual. El seguimiento HUNDRA mantiene la versión 1 sin cambios.

## Corrección durante la revisión

«Corregir redacción con IA» envía `{ "version": 1, "type": "hundra|scouting|united", "operation": "proofread", "report": { ... } }` al mismo endpoint. Solo el texto actual del informe y el tipo llegan a OpenAI; no se envían la ficha, el mapa ni las notas originales. En seguimiento individual el límite es de 15.000 caracteres por apartado y 40.000 en total; en captación global se aplican los límites de la sección anterior. Las instrucciones piden corregir ortografía y redacción conservando el significado, cada apartado, las negaciones y las cifras. Se rechazan respuestas que añadan o vacíen apartados o cambien las cifras de un apartado. La revisión humana permite comparar y decidir: la propuesta no sustituye el texto hasta que se aplica. Ante un error o al cancelar, el informe editado se conserva. Comparte las cuotas de generación y los tiempos de espera.

## Acceso de captación desde el CRM privado

La nueva configuración conserva el seguimiento individual HUNDRA público. Toda solicitud de captación (`scouting` o `united`, incluidas versiones antiguas) exige `Authorization: Bearer <CRM_AI_TOKEN>` servidor a servidor. El CRM solo usa ese secreto después de validar la sesión, el propietario del informe, el origen y CSRF. Nunca se envía al navegador. Sin él la captación falla cerrada; no afecta a nuestros jugadores HUNDRA. Ver [CRM.md](CRM.md) para coordinar servicio, disco, URL, cuenta inicial e histórico antes de activar la ampliación.

## Cuotas y coste

- Generación de nuestros jugadores HUNDRA sin autenticación, con CORS limitado al origen configurado para navegadores. Captación requiere el secreto del CRM. CORS no sustituye la autenticación.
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

`npm test` cubre acceso público, CORS, manipulación de campos, minimización de datos, formato de salida, fallos, cuotas y timeout con un proveedor simulado, sin consumo de saldo. También cubre ficha global breve, duplicados por equipo, IDs y perfiles exactos, corrección por persona, migración de borradores, escape de HTML y PDF con ocho seleccionados e índice enlazado. La prueba real final debe usar datos ficticios y verificar redacción, revisión y descarga PDF.
