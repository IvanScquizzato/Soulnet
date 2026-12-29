# Soulnet — Tecnología

> Parte de la documentación de diseño de Soulnet. El índice, los principios y las reglas para trabajar están en `CLAUDE.md`, en la raíz del repo.

## Tecnología
- **Arquitectura:** un monolito con cliente pesado. El cliente (React + Vite, el editor y la feed) hace el render y la edición; el servidor guarda, valida y sirve los datos.
- **Backend:** NestJS con TypeScript.
- **Base de datos:** PostgreSQL, con **Prisma** como ORM.
- **Procesos programados** (recalcular los puntos de los posts y armar la feed sin cuenta): `@nestjs/schedule`, dentro del monolito (ver "Feed y recomendación").
- **Cuentas e inicio de sesión:** dentro del monolito, con Better Auth y sesiones en PostgreSQL con una cookie `httpOnly` (ver "Cuentas e inicio de sesión").
- **Validación compartida:** el servidor usa el mismo código del modelo que el cliente (`src/model/`: `clean()`, `cleanRuns()`, `cleanGallery()`) y valida todo estilo, texto y galería antes de guardarlo (principio 2). Nunca confía en lo que manda el cliente. Ese código no puede depender del navegador.
- **Organización del repo:** monorepo con workspaces. `apps/web` es el cliente (React + Vite), `apps/api` el servidor (NestJS + Prisma) y `packages/model` el modelo compartido (`@soulnet/model`: `clean()`, formas, listas cerradas…), que importan los dos. `packages/model` no depende del navegador ni de React. Sigue siendo un monolito: el backend es una sola aplicación desplegada.
- **Archivos subidos** (imágenes, videos y fuentes): almacenamiento de objetos compatible con S3. En desarrollo, **MinIO** (corre local con Docker). El código usa solo la API de S3, así que pasar a producción es cambiar la configuración. El cliente sube directo al almacenamiento con una URL firmada que le da el servidor (los archivos no pasan por NestJS); la base guarda solo el id y los metadatos de cada `Archivo`. Para verlos, la API manda URLs firmadas junto con los datos que los usan (ver "Archivos: URLs firmadas que viajan con los datos").
- **Pendiente de decidir:** el proveedor de almacenamiento en producción (S3, Cloudflare R2 u otro compatible con S3).

### Versiones de estilo: se mandan una sola vez
Una versión de estilo no cambia nunca (ver "Estilos con versiones" en "Modelo de dominio"), así que el cliente la guarda y el servidor no se la vuelve a mandar. Todo pasa en el mismo pedido que trae los posts: el cliente avisa qué versiones ya tiene y la respuesta trae completas solo las que le faltan. No hay un segundo pedido para los estilos.
- **Clave corta:** cada versión tiene, además de su `id`, una clave numérica única y autoincremental (`StyleVersion.key`) que viaja como texto en base 36, en minúsculas (`"2f"`). Es la que usan el encabezado, las respuestas y el caché del cliente. Las versiones que ya existen la reciben en la migración.
- **Lo que se cachea** de una versión es solo lo que no cambia nunca: `key`, `id`, `styleId`, `number`, `type` (post o perfil), `name`, `data`, `images` (el mapa `a1 → id de archivo` de las imágenes de decoración; sus URLs vencen, así que viajan aparte: ver "Archivos: URLs firmadas que viajan con los datos") y `plan`, el plan de render de la app mobile (ver "Servidor: plan de render"), cuando ya está calculado. Lo que sí cambia no se cachea ni viaja con los posts: el nombre del estilo, el autor original y el autor de la versión (su nombre visible y su avatar pueden cambiar), cuántos posts usan la versión, cuántos tienen guardado el estilo y si la versión es pública. La hoja de Estilo lo pide al abrirse.
- **Pedido:** todo pedido que devuelve posts lleva el encabezado `X-Known-Versions` con las claves que el cliente tiene en su caché, separadas por comas, de la usada más recientemente a la más vieja, hasta 200. Sin caché, no se manda. El servidor ignora (sin error) las claves mal formadas y las que pasen de 200. CORS tiene que permitir el encabezado.
- **Respuesta:** vale para `GET /posts/:id`, `POST /posts`, `GET /posts/:id/replies`, `GET /feed`, `GET /feed/following`, las listas de posts, respuestas y me gusta del perfil y las de la búsqueda (`GET /search/posts`, `GET /search/users` y `GET /search/styles`). También `GET /users/:username`, que lleva `profileVersion: "<clave>"` (o `null`): la versión de perfil puesta, que viaja en `versions` como la de cualquier post.
  - Cada post lleva `styleVersion: "<clave>"` en lugar de la versión entera. También su cita (`quote`) y, en las respuestas del perfil, el post al que responde (`replyTo`). Un post borrado no lleva versión.
  - La respuesta suma `versions`: un mapa `clave → versión` con cada versión que usan esos posts (con sus citas y sus posts respondidos) y que no está en `X-Known-Versions`, **una sola vez** aunque la usen varios posts. Si no falta ninguna, `versions` es `{}`.
  - Las listas responden `{ items, next, versions }`; un solo post (`GET /posts/:id`, `POST /posts`), `{ post, versions }`.
- **Servidor:** trae los posts sin `data` (solo la clave de cada versión, también la de la cita y la del post respondido), junta las claves, resta las conocidas y trae las que faltan, con `data` e `images`, en **una sola consulta**.
- **Cliente:**
  - Guarda cada versión que llega, con `data` ya pasado por `clean()` (principio 2), en memoria y en IndexedDB (así lo comparten las pestañas y sobrevive al cerrar la aplicación). Guarda hasta 200; al pasarse, borra la usada hace más tiempo. Cada vez que dibuja un post marca su versión como usada.
  - Para dibujar un post busca su versión primero en `versions` de la respuesta y después en el caché.
  - Si no la encuentra (caso raro: se borró del caché mientras el pedido estaba en camino), la pide con `GET /versions/:key` y dibuja el post cuando llega.
- **`GET /versions/:key`:** devuelve la parte cacheable de una versión, con el mapa `files` de sus imágenes. Solo la sirve si quien pide puede verla (las públicas, y las privadas a su autor; las mismas reglas que "Ver versiones"); si no existe o no la puede ver, 404, igual en los dos casos (las claves son correlativas y no tienen que dejar adivinar versiones privadas). Las públicas van con `Cache-Control: public, max-age=31536000, immutable`; las privadas, con `Cache-Control: private`.
- **Más adelante:** si la lista del encabezado crece demasiado, reemplazarla por un filtro de Bloom (unos 150 bytes sin importar cuántas versiones haya; a veces falta una versión y se pide aparte con `GET /versions/:key`).

### Archivos: URLs firmadas que viajan con los datos
Los archivos (imágenes de decoración, fotos y videos de la galería, avatares y fuentes subidas) están en un bucket **privado**: para bajar uno hace falta una URL firmada. La API manda esas URLs junto con los datos que las usan, así el cliente baja cada archivo con un solo pedido, directo al almacenamiento, y no lo vuelve a bajar si ya lo tiene.
- **Las respuestas nombran los archivos por su id, nunca por su URL:** `images` de una versión (`a1 → id de archivo`), cada elemento de la galería (`file`), el avatar de un usuario (`avatar`) y el archivo de una fuente (`file`). Así, lo que el cliente cachea para siempre (las versiones) no guarda nada que venza.
- **Mapa `files`:** toda respuesta que nombra archivos suma `files: { id → { url, expiresAt } }`, con cada archivo **una sola vez** aunque aparezca en varios posts. Incluye también los archivos de las versiones que el cliente ya tiene: esas versiones no viajan en `versions`, pero las URLs de sus imágenes sí, porque vencen. Vale para todo endpoint que devuelve posts, versiones, usuarios o fuentes.
- **Firmas por franja:** la API firma con la hora de comienzo de la franja actual de 12 h (franjas que empiezan a las 0 y a las 12 UTC; con `signingDate` del AWS SDK) y una validez de 24 h. Así, durante una franja la URL de cada archivo es siempre la misma (el caché del navegador la reconoce), y toda URL que recibe el cliente vale por lo menos 12 h más. `expiresAt` es el vencimiento real: comienzo de la franja + 24 h.
- **Quién recibe una URL:** la API firma solo los archivos que quien pide puede ver:
  - avatares y fuentes: cualquiera;
  - fotos y videos de la galería: si su post no está borrado. Los de un post borrado dejan de verse para todos, también para su autor, igual que el resto del post;
  - imágenes de decoración: si su versión es pública, o si es privada y quien pide es su autor (las mismas reglas que "Ver versiones");
  - archivos que no terminaron de subirse (`pending`): nunca.
  Si un archivo se puede ver por más de una vía (por ejemplo, está en dos posts y uno se borró), alcanza con una.
- **Renovar:** `POST /files/urls` con `{ "ids": [...] }` (hasta 100) responde el mismo mapa `files`, solo con los que quien pide puede ver. Los demás no aparecen, sin error y sin distinguir si no existen o si no los puede ver. El cliente:
  - antes de usar una URL que vence en menos de 1 h, la renueva, juntando en un solo pedido todas las que están por vencer;
  - si una carga falla igual (por ejemplo, porque el teléfono estuvo suspendido), pide la URL nueva y reintenta una vez; si vuelve a fallar, se ve como un archivo que falta (recuadro gris).
- **Al subir**, cada objeto se guarda con `Cache-Control: private, max-age=31536000, immutable` (un archivo nunca cambia: cada uno tiene su propia clave), firmado en la URL de subida.
- **Service worker** (`apps/web/public/sw.js`): guarda en Cache Storage las imágenes y las fuentes del almacenamiento con una clave **sin la firma** (origen + ruta, por ejemplo `…/images/<id>`), así no las vuelve a bajar aunque cambie la firma.
  - Si tiene el archivo, responde desde su caché sin usar la red. Si no, lo pide con la URL firmada en modo `cors` y lo guarda **solo si la respuesta es correcta** (`ok`): nunca guarda un error. Si la firma venció, devuelve el error tal cual; la renovación la hace la página.
  - Guarda hasta 150 MB; al pasarse, borra lo guardado hace más tiempo.
  - Los videos no pasan por él (el navegador los pide de a pedazos): usan el caché normal del navegador, que los reconoce mientras la URL no cambie, es decir, dentro de la franja.
  - El bucket tiene CORS configurado para el origen de la aplicación; sin eso, las respuestas son opacas y no se puede saber si son un error.
  - Si cambia la forma de guardar, se cambia el nombre del caché (`soulnet-archivos-v1` → `-v2`) y el anterior se borra al activarse el nuevo.
  - La primera vez que se abre la aplicación todavía no atiende pedidos: los archivos de esa carga van por la red, como siempre.
- **`GET /files/:id`** (la redirección a una URL firmada) se quita: ya no hace falta.
- Se evaluó servir los archivos públicos desde una CDN, que es más simple, y se descartó: las fotos de un post borrado seguirían accesibles para siempre y las imágenes de las versiones privadas, para cualquiera que tuviera el enlace.

### Observabilidad
Para saber qué hace cada pedido, cuánto tarda y en qué paso. Se usa **OpenTelemetry** (OTel), el estándar abierto de trazas, métricas y logs: el código no depende de ninguna herramienta y los datos salen por OTLP hacia la que se configure. Una **traza** es el recorrido completo de un pedido; está hecha de **spans**, pasos con nombre, duración y atributos, unos dentro de otros.
- **Arranque:** `apps/api/src/instrumentation.ts` configura el SDK de Node (`@opentelemetry/sdk-node`) y se carga **antes** que NestJS, con `node --import` (el servidor es ESM: si se carga después, no instrumenta nada). El servicio se llama `soulnet-api` (`service.name`) y lleva `deployment.environment` según el entorno. Se configura con las variables estándar `OTEL_*` (`OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_TRACES_SAMPLER`, `OTEL_TRACES_SAMPLER_ARG`…), que lista `apps/api/.env.example`. Sin `OTEL_EXPORTER_OTLP_ENDPOINT` no se exporta nada: la API funciona igual (los tests no lo necesitan).
- **Trazas automáticas:** `@opentelemetry/auto-instrumentations-node` (un span por pedido HTTP y por handler de NestJS, y los pedidos al almacenamiento S3) y `@prisma/instrumentation` (un span por consulta; en Prisma 7 no hace falta `previewFeatures`). Se apagan las instrumentaciones que solo meten ruido (`fs`, `dns`, `net`).
- **Spans propios** (`soulnet.<módulo>.<paso>`), para los pasos que importan al producto:
  - **Feed:** `soulnet.feed.lote`, con `soulnet.feed.candidatos` (atributos: cuántos trajo cada fuente y la ventana en días), `soulnet.feed.espera_hilo`, `soulnet.feed.calculo` y `soulnet.feed.guardar`. Atributos del lote: si se reutilizó, cuántos candidatos hubo, cuántos posts quedaron y cuántos de esos son repetidos (de la última feed, que completan el lote).
  - **Proceso programado:** `soulnet.programado.puntos`, `soulnet.programado.instantanea` y `soulnet.programado.limpieza`, cada uno como traza propia.
  - **Cuentas:** `soulnet.auth.email` (enviar un código). El resto de Better Auth son pedidos HTTP y consultas, que ya salen solos.
  - **Búsqueda:** `soulnet.search.posts`, `soulnet.search.users`, `soulnet.search.styles` y `soulnet.search.suggest` (atributos: cuántos filtros, si hay texto, el orden y cuántos resultados; nunca el texto buscado). Ver "Implementación" en "Búsqueda".
  - **Archivos:** `soulnet.files.firmar` (atributo: cuántas URLs se firmaron).
- **Worker threads:** los hilos no inicializan OTel. El hilo de cálculo devuelve, junto con el resultado, cuándo empezó a trabajar (`performance.timeOrigin + performance.now()`) y cuánto tardaron el puntaje y el reordenamiento; el hilo principal crea con esos tiempos `soulnet.feed.espera_hilo` y `soulnet.feed.calculo` (con el desglose como atributos), dentro de la traza del pedido.
- **Métricas:**
  - `http.server.request.duration` (automática), por ruta con su plantilla (`/posts/:id`, nunca el id) y código de respuesta.
  - `soulnet.feed.lote.duracion`: histograma por paso (candidatos, espera del hilo, cálculo, guardar).
  - `soulnet.feed.lotes`: contador, con el atributo `reutilizado`.
  - `soulnet.feed.cola`: cuántos cálculos esperan un hilo.
  - La demora del event loop (instrumentación del runtime de Node).
  - `soulnet.programado.duracion`, por tarea.
  - Los atributos de las métricas solo pueden tener pocos valores posibles (nada de ids de usuarios o posts), porque cada combinación es una serie que se guarda aparte.
- **Logs:** estructurados en JSON con `pino` (`nestjs-pino`). Cada línea lleva `trace_id` y `span_id`, así de un error se salta a su traza. No se loguea cada pedido (para eso están las trazas): solo avisos y errores, con su contexto. Los logs también salen por OTLP.
- **Datos personales:** ni los atributos de los spans ni los logs llevan emails, textos de posts, nombres de archivos, códigos ni tokens. Los usuarios y los posts aparecen solo por su id, y solo en spans y logs (no en métricas).
- **Muestreo:** en desarrollo se guardan todas las trazas. En producción, el 10% (*ajustable*; `parentbased_traceidratio`). Las métricas no se muestrean: medianas y p95 salen siempre de todos los pedidos. Si hace falta guardar todas las trazas lentas o con error, se agrega un OpenTelemetry Collector con muestreo por cola (*tail sampling*).
- **Desarrollo:** `docker-compose.yml` suma `grafana/otel-lgtm` (una sola imagen con el colector de OTel, Prometheus, Tempo, Loki y Grafana, pensada para desarrollo). Recibe OTLP en los puertos 4317 y 4318; Grafana se publica en `http://localhost:3001` (el 3000 es de la API). El `.env` de desarrollo apunta `OTEL_EXPORTER_OTLP_ENDPOINT` a `http://localhost:4318`.
- **Dashboards:** se guardan como JSON en `infra/grafana/dashboards/`, y `docker-compose.yml` los monta en `otel-lgtm` junto con su archivo de provisioning, así Grafana los carga solos al arrancar. Para cambiar uno se edita en Grafana, se exporta y se reemplaza su JSON en el repo (lo que se cambia solo en Grafana se pierde). Así se versionan con el código y se pueden importar tal cual en otra instancia de Grafana. Para empezar, dos:
  - **API:** pedidos por segundo por ruta, mediana y p95 de la duración por ruta, porcentaje de respuestas con error (4xx y 5xx por separado) y demora del event loop.
  - **Feed:** mediana y p95 de cada paso del lote (candidatos, espera del hilo, cálculo, guardar), lotes por minuto (nuevos y reutilizados), cola de los worker threads, duración de cada tarea del proceso programado y las trazas más lentas de `GET /feed`.
- **Microservicios, si llegan:** cada servicio usa el mismo `instrumentation.ts` con su propio `service.name`. El contexto de la traza viaja en el encabezado HTTP estándar `traceparent`, que la instrumentación automática agrega y lee sola; en un broker o en un outbox, cada mensaje guarda su `traceparent`. Así una traza cruza servicios sin cambiar lo instrumentado.
- **Por ahora, todo local:** los datos van solo a `otel-lgtm`. Grafana Cloud se dejó de lado por ahora, para no correr el riesgo de que empiece a cobrar.
- **Pendiente de decidir:** a dónde van los datos en producción (cualquier herramienta compatible con OTLP) y las alertas.

### App mobile (en evaluación)
Además de la web, va a haber una app mobile para iOS y Android, para que las animaciones vayan fluidas también en posts con muchos elementos.
- **Tecnología candidata:** React Native con Expo, `@shopify/react-native-skia` para dibujar los posts y Reanimated para las animaciones (en worklets, en el hilo de UI). Motivos:
  - un solo renderer para las dos plataformas. Dos apps nativas (Swift y Kotlin) serían dos renderers más, que tendrían que verse igual al de la web (principio 4), y cada clave nueva del modelo se haría tres veces;
  - importa `@soulnet/model` tal cual (`clean()` y el resto), porque no depende del navegador;
  - Skia dibuja directo en la GPU y cubre lo que pide el render de referencia: polígonos, máscaras, desenfoque, degradados radiales y texto como máscara. Lo caro (las transiciones con desenfoque y las máscaras) cuesta lo mismo en cualquier tecnología; si es lento, se resuelve dibujando menos, no cambiando de lenguaje.
  - Flutter queda como alternativa si la prueba sale mal (pierde el modelo compartido en TypeScript).
- **Cuándo:** primero las pruebas de rendimiento (abajo). La app completa se empieza cuando el modelo de estilo esté cerrado: mientras cambie, cada cambio se hace dos veces.
- **Lo que va a cambiar cuando se haga la app:** las sesiones van con token en lugar de la cookie `httpOnly` (Better Auth tiene soporte para Expo); el caché de versiones (IndexedDB) y el del service worker pasan a un caché en disco de la app, con la misma lógica (clave sin la firma); la medición de las letras de los campos de texto se hace con la API de texto de Skia.
- **Cómo dibuja:** con el render por atlas, más lo de "Pintar menos y armar sin tirones", "Menos trabajo en el hilo de UI" y "Recortes con máscara y capas antes del cuadro" (abajo). La sexta prueba no llegó a 60 fps en Toda extrema, y lo que falta choca con lo que Skia deja hacer en una llamada de dibujo. Por eso el cuadro de la feed pasa a dibujarlo un renderer propio, con Vulkan en Android y Metal en iOS; React Native sigue para la app y Skia, para dibujar las cajas del atlas al armar (ver "Renderer propio para el cuadro"). Se valida con la séptima prueba. A la frecuencia de la pantalla: 120 Hz donde se pueda (ver "Cliente: 120 Hz").
- **El renderer propio:** adoptado el 24 de diciembre de 2026, después de la decimocuarta prueba. Cómo se llegó: la séptima prueba no aprobó: el renderer propio tarda en la GPU más del doble que Skia. La prueba rápida mostró que lo que pesa es el costo de cada fragmento, no la cantidad. En lugar de volver a Skia (el costo de su CPU no tiene un arreglo a la vista) y de limitar los elementos por post (el último recurso), se sigue con el renderer propio: menos fragmentos y fragmentos más baratos, que mide la octava prueba (ver "GPU del renderer propio: menos fragmentos y fragmentos más baratos" y "Octava prueba de rendimiento"). La octava prueba no aprobó por poco: con las tres partes que bajan la GPU (`vcardc`, `vsmall` y `vlaymesh`), Toda extrema va a 57,2 fps a 60 Hz, con la media de la GPU dentro del presupuesto y los picos no. Lo que queda (la cantidad de fragmentos, la pasada de capas y los picos), y algunos arreglos que salieron de revisar el atlas, lo mide la novena prueba (ver "Después de la octava prueba: arreglos y menos fragmentos" y "Novena prueba de rendimiento"). La novena prueba no aprobó por poco (Toda extrema a 57,7 fps, dibujando casi siempre a 0,9 de la resolución). En Toda extrema, el 90 % de los cuadros perdidos cae mientras el Fondo se transforma, y las figuras que se transforman son las únicas desenfocadas que no van a baja resolución: Trace lo confirmó en un lugar de la feed, y la décima prueba mide el arreglo (ver "Lo que se transforma en el Fondo, a baja resolución" y "Décima prueba de rendimiento"). Si aprueba, se corren los barridos y se adopta el renderer propio. La décima prueba no aprobó, por los posts vacíos: con `vlowm` y `vscr`, los cuadros perdidos quedan por debajo del 1 % en Toda extrema y Mezclada, pero Toda extrema tiene 4 posts vacíos con el tope del atlas de 48 MB, y ninguno con 256 MB (ver "Décima prueba de rendimiento"). Los posts vacíos vienen del armado, que reserva lo completo de toda la ventana y suelta lo que necesita: la undécima prueba mide el armado revisado, con un tope de 160 MB (ver "El armado del atlas, revisado" y "Undécima prueba de rendimiento"). La undécima prueba tampoco aprobó: el cuadro ya cumple a 60 Hz, pero el armado desperdicia lugar y suelta posts que se están viendo. Se rehace con mosaicos fijos y una prioridad por distancia a la pantalla, que mide la duodécima prueba (ver "El atlas en mosaicos" y "Duodécima prueba de rendimiento"). La duodécima prueba no aprobó, pero dejó un solo problema en el armado: con los mosaicos ningún post desaparece y al deslizar entran completos, y quedan posts vacíos en los lanzamientos, porque el borrador no llega a tiempo. Para eso se diseñaron los lotes, el orden por hora de llegada y la placa, que mide la decimotercera prueba junto con las capas más baratas y las cuentas en 16 bits (ver "Los lanzamientos: que el borrador llegue a tiempo", "Capas más baratas", "Cuentas en 16 bits" y "Decimotercera prueba de rendimiento"). La decimotercera prueba no aprobó: queda un solo problema a 60 Hz, los lanzamientos de Varios, porque preparar cada post ocupa demasiado al hilo de JS. La decimocuarta prueba aprobó a 60 Hz, con la preparación guardada, adelantada y en C++ (ver "Preparar antes, y una sola vez" y "Decimocuarta prueba de rendimiento"). **Con eso se adoptó el renderer propio,** con 160 MB de atlas. La decimoquinta prueba midió los 120 Hz: Mezclada y los Ejemplos cumplen, y Toda extrema no, porque renovar los posts a menos de 120 no baja la GPU (ver "Los posts a su propio ritmo" y "Decimoquinta prueba de rendimiento"). La decimosexta prueba midió pintar menos en los posts: quedan recortar el Fondo debajo de la tarjeta (`vfondoc`) y las mallas con menos lados (`vmesh3`, a 250), y juntas bajan 0,22 ms como mucho, así que Toda extrema sigue lejos de 120 Hz (ver "Pintar menos en los posts: mallas justas, lo tapado y el desvanecido" y "Decimosexta prueba de rendimiento"). La decimoséptima prueba midió el tiempo de más que aparece al deslizar (sale sobre todo de la ventana de la lista y de la barra de navegación de Android, que se redibujan), la transformación del Fondo por pasos (`vpasos` y `vquieto`, adoptadas) y 90 Hz (las feeds pesadas no cumplen); falta decidir con qué se sigue (ver "El tiempo de más al deslizar y la transformación por pasos" y "Decimoséptima prueba de rendimiento"). No empezar la app antes. Pendiente de decidir: qué queda de "Pintar menos y armar sin tirones" con lo que recomienda la tercera prueba: subir al atlas sin escribir en una página que la GPU todavía lee, el presupuesto de subida por tiempo y con un mínimo, rehacer la resolución dinámica, 120 Hz solo en feeds livianas por ahora, dejar para después lo quieto junto, y con él lo que se mueve igual (lo desenfocado a baja resolución vuelve en "Renderer propio para el cuadro", y el recorte con shader, en "Recortes con máscara y capas antes del cuadro"), y un límite por post como presupuesto de costo (ver "Recomendación (tercera prueba)" en `docs/spike-mobile-skia.md`).

#### Primera prueba de rendimiento (hecha: no aprobó)
- **Resultado** (5 de diciembre de 2026, Moto g84; detalle en `docs/spike-mobile-skia.md`): no aprueba. Los posts de ejemplo van fluidos (59,4 fps en B), pero Mezclada llega a 35 fps (B) y Toda extrema a 2 fps (A; en B la app se queda sin memoria). La web en Chrome del mismo celular tampoco llega (43 y 5 fps). Lo caro es volver a dibujar cada elemento animado en cada cuadro, sobre todo su desenfoque; el hilo de UI está saturado. La recomendación de la prueba era limitar las animaciones por post; en su lugar se diseñó el render por atlas (abajo), y el límite queda como última medida.

Lo que se pidió. Objetivo: saber si React Native + Skia + Reanimated dibuja la feed de forma fluida en un Android de gama media, también con posts muy exigentes, y a partir de cuántos elementos y animaciones deja de serlo. Es código descartable: va en una rama aparte (`spike/mobile-skia`) y no se mergea.
- **Alcance:**
  - `apps/mobile` (Expo, build de desarrollo, no Expo Go) dentro del monorepo, importando `@soulnet/model` tal cual. Si algo de `packages/model` no corre en React Native, se anota; no se cambia.
  - Una sola pantalla: una feed (FlashList). Sin navegación, cuentas, API ni editor.
  - Se dibuja con Skia lo que dice `docs/modelo-de-estilo.md`, siguiendo el "Render de referencia": figuras con las 8 formas y su transición, texturas, campos de texto con estilos de texto y `textFx`, elementos dentro de otros (recorte con forma y con máscara de letras), Fondo, Alrededor (detrás y delante), marco y las animaciones por tiempo, por scroll y ambas. La galería, solo con fotos.
- **Datos** (todos pasan por `clean()`; los generados usan una semilla fija, para que cada corrida sea igual):
  1. Ejemplos: los posts del prototipo (Lucía, Martina, Rami, Sofía, Ámbar y Tomás), exportados a JSON.
  2. Pesado: 40 elementos de todas las formas, con transición, 3 niveles de elementos dentro de otros, texto con máscara de letras y 4 animaciones por elemento.
  3. Extremo: 100 elementos, todos con transición y 4 animaciones, mezclando los 9 efectos y los 3 modos. Incluye 3 niveles de elementos dentro de otros con grupos y herencia; 6 campos de texto con máscara de letras, con texturas e imágenes adentro; textos con glow, outline y 3d; 10 elementos en Alrededor delante del post, animados por scroll; 10 elementos animados en Fondo; y un marco con sombra glow e inclinación.
  4. Barrido: el post Extremo con 20, 40, 80, 160 y 320 elementos, todos animados.
- **Feeds:** Mezclada (30 posts con los ejemplos y los pesados repetidos), Toda extrema (30 posts Extremo seguidos), Varios a la vez (posts Extremo de texto corto, 3 o 4 en pantalla al mismo tiempo) y una por cada cantidad del barrido.
- **Dos variantes,** elegibles con un interruptor en la pantalla: A, todo se dibuja en cada cuadro; B, lo que no tiene animaciones se dibuja una vez (SkPicture o imagen) y solo se vuelve a dibujar lo que se mueve.
- **Medición** (siempre con build release):
  - Scroll automático y repetible: 60 segundos a velocidad fija, más 10 lanzamientos rápidos, en cada feed y en cada variante.
  - Fps del hilo de UI y del de JS, porcentaje de cuadros perdidos, peor cuadro (ms), memoria máxima y cuánto tarda en aparecer un post al entrar en pantalla.
  - En el barrido: a partir de cuántos elementos baja de 60 fps, en cada variante, y si lo que se satura es el hilo de JS, el de UI o la GPU.
  - Referencia: la feed Mezclada y la Toda extrema en el renderer web, en Chrome del mismo celular, con el perfilado remoto de Chrome DevTools.
  - Celulares: un Android de gama media real (no el emulador; se anota el modelo) y, si hay, un iPhone de hace unos años.
- **Aprueba** si, en el Android de gama media y en al menos una de las dos variantes, la feed Mezclada y la Toda extrema van a 60 fps sostenidos con menos del 5 % de cuadros perdidos. Varios a la vez se anota aunque no llegue.
- **Fidelidad:** captura de cada post de ejemplo y del Extremo en Skia y en la web, una al lado de la otra, y la lista de diferencias y de partes del modelo que costaron o no se pudieron dibujar igual (por ejemplo, la medición de las letras, el glow, el 3d, los bordes double).
- **Entregable:** `docs/spike-mobile-skia.md`, con los números en tablas por feed y variante, un gráfico de fps según la cantidad de elementos, las capturas y las diferencias, qué efectos o combinaciones son los más caros, si conviene un límite de elementos o de animaciones por post (y cuál), y una recomendación: seguir con React Native + Skia, cambiar algo del modelo o evaluar otra tecnología, con el motivo. Si hace falta un límite, se decide en `docs/modelo-de-estilo.md` y `clean()`.

#### Render por atlas (diseño; validado en parte por la segunda prueba)
Reemplaza a las dos variantes de la primera prueba. La prueba mostró que lo caro es volver a dibujar cada elemento animado en cada cuadro (su forma, sus recortes, sus letras y sobre todo su desenfoque). Pero las animaciones del modelo solo corren, giran, escalan, cambian la opacidad o el tono de la caja de un elemento: **lo de adentro de un elemento no cambia nunca.** Entonces cada elemento se dibuja **una sola vez**, como imagen en un atlas, y en cada cuadro solo se calcula dónde va y de qué color. Es fiel a la web, que aplica las animaciones como `transform` de la caja (el desenfoque gira y escala con ella).
- **El atlas lo arma el cliente**, no el servidor: depende del ancho y el alto del post en píxeles (el alto, de cómo se cortan las líneas con las fuentes del dispositivo), de la pantalla (Fondo) y de la densidad. El servidor tendría que dibujar cada post para cada pantalla, y mandarlo pesaría mucho más que el estilo.
- **Qué guarda:**
  - Una caja por elemento, recortada a lo que ocupa, con su desenfoque, su textura, sus letras, su sombra y lo de adentro que se mueve junto con él.
  - **La forma sin color** (un canal: cuánto cubre cada píxel) para todo lo de un color: figuras, texturas, textos sin efectos y cada capa de un texto con efectos (las letras, el glow, el contorno y el 3d van por separado, cada uno de un color). El color va por vértice (abajo). Así, formas iguales (misma forma, proporción y desenfoque relativo a su tamaño) comparten imagen aunque tengan otro color o distinta animación.
  - **A color** (RGBA) solo las imágenes y lo que no se puede separar en capas de un color.
  - **Las figuras sólidas sin desenfoque no ocupan lugar:** se dibujan como triángulos (o apuntan a un texel blanco). Para que sus bordes no se vean dentados al girar, un borde transparente de 1 texel o antialiasing de la GPU (MSAA).
  - **Lo desenfocado, en grilla gruesa:** un punto cada 2,5 desvíos del desenfoque, como en "Render del Fondo" (`docs/editor.md`). No tiene detalle más fino, así que se ve igual agrandado.
  - **Resolución:** la de la pantalla. Lo que crece con `pulse` o `stretch` se guarda a 1,3× solo en pantallas de densidad menor que 2 (en las demás no se nota, igual que en la web).
  - Entre caja y caja, 2 px vacíos, para que al leer la textura no se mezclen con las vecinas.
- **Empaquetado:** MaxRects (cada caja, de la más grande a la más chica, en el hueco libre donde le queda más justo, por el lado más corto), pudiendo girar cajas 90° (solo cambia qué esquina va con qué vértice). (*Lo reemplazan los mosaicos de 256, sin girar: ver "El atlas en mosaicos".*) Medido con tres posts Extremo: 85 a 88 % ocupado (con filas ordenadas por alto, 75 a 79 %). Las cajas de un canal y las de color van en páginas separadas (son formatos de textura distintos).
- **Páginas compartidas y tope de memoria:**
  - El atlas son páginas de 2048 × 2048, compartidas entre posts. Las cajas de cada post entran en la página abierta; una página llena no se vuelve a escribir (en Skia, dibujar en una superficie cuya imagen está en uso copia la textura entera) y se libera entera cuando todos sus posts quedaron lejos. Así no quedan huecos sueltos. (Era por Skia. Con el renderer propio, el espacio se administra por mosaicos: ver "El atlas en mosaicos".)
  - El atlas tiene un **tope fijo de memoria** (*con el renderer propio, 160 MB en el Moto g84, reservados al empezar y repartidos por clase, ver "El atlas en mosaicos"*). Si el post siguiente no entra, se liberan primero los posts más lejos de la posición actual, en las dos direcciones; si aun así no entra (un post enorme), sus cajas se guardan a menos resolución, empezando por las desenfocadas. La feed nunca se queda sin memoria: en el peor caso un post se ve menos nítido.
  - **Cuándo se arma:** 2 o 3 posts antes de que entren en pantalla (en las dos direcciones). Nunca un post entero de golpe en el hilo de UI (en la primera prueba, cada imagen hecha ahí trababa el scroll 100 a 200 ms): se dibuja en la CPU en otro hilo y se sube a la GPU de a partes, o en la GPU del hilo de UI con un presupuesto por cuadro (por ejemplo, 2 ms).
  - **Caché en disco:** las versiones no cambian nunca, así que las cajas se guardan con la clave versión + ancho + alto del post + densidad. Las del Fondo dependen solo de la pantalla y sirven para todos los posts con esa versión.
- **En cada cuadro**, por elemento:
  - `animOut()` (abajo), con el tiempo `t` y el avance `p` de su post, da corrimiento (`dx`, `dy`, en fracciones de su caja), giro, escala (`sx`, `sy`), opacidad y tono. Es una cuenta sin estado: no depende del cuadro anterior; cuesta un seno y un coseno por animación.
  - **Las 4 esquinas** de su caja, desde el centro: escala, después giro y después corrimiento (el mismo orden que el `transform` de la web), compuesto con la transformación de su contenedor (hasta 3 niveles), con la inclinación del marco y con la posición del post en pantalla.
  - **El color, por vértice:** el color base; con `rainbow`, girado con la misma matriz que `hue-rotate()` de CSS (calculado en la CPU, sin tocar el shader); el alfa es la opacidad (`blink`) × la del contenedor × el enfoque del post (el desvanecido lejos del centro), y el color va premultiplicado. Lo que no tiene animación de color calcula su color una sola vez.
  - En el worklet no se crean objetos en cada cuadro: todo se escribe en arreglos ya reservados (`Float32Array`).
  - **Todo lo que está en pantalla se dibuja con una llamada por página del atlas** (`drawVertices`), en lugar de una o varias por elemento.
- **Excepciones** (se dibujan aparte; cuestan por grupo, no por elemento):
  - Lo de adentro que se mueve distinto que su contenedor: un grupo recortado con la forma (o las letras) del contenedor. Si se mueve junto con él, va en la misma imagen.
  - Un contenedor con `blink` que tiene adentro algo que se mueve distinto: una capa propia, así la opacidad se aplica al grupo ya armado, como en la web (multiplicada por vértice se vería el contenedor a través de lo de adentro).
  - `rainbow` en un contenedor tiñe solo al contenedor, no a lo de adentro: su imagen va separada de la de lo de adentro.
  - `rainbow` en algo de varios colores (una imagen, un texto que no se pudo separar): una llamada con un filtro de color.
- **La transformación del Fondo, en vivo:**
  - Solo los elementos del Fondo, y solo mientras el centro de la pantalla pasa de un post al siguiente. El resto del tiempo, el Fondo son cajas del atlas como todo lo demás.
  - La forma depende solo del scroll (las animaciones se aplican aparte, por vértice): si no se desliza, no se recalcula nada.
  - Elementos no compatibles: las dos cajas del atlas, con opacidad 1 − t y t. Los que solo cambian de lugar o de color: la caja, movida y teñida. Una figura sin desenfoque que cambia de forma: el polígono de 64 puntos interpolado, como triángulos. Texturas e imágenes que cambian de forma: recortadas con ese polígono. Un texto que cambia de tamaño: se arma a ese tamaño. Lo de adentro, recortado con el polígono nítido del contenedor.
  - **Una figura desenfocada que cambia de forma o tamaño** es lo único caro: el polígono interpolado se dibuja en una superficie chica, del tamaño de la grilla gruesa, se desenfoca ahí con Skia y se escribe en un lugar reservado del atlas, así entra en la misma llamada. Con t = 1 queda exactamente igual al Fondo del post siguiente, y se pasa a sus cajas sin salto.
  - **Si la segunda prueba muestra que hace falta:** pasos intermedios precalculados por pareja (el orden de los posts se conoce), en el atlas, solo con la forma. Tantos pasos que, entre dos seguidos, ningún punto del borde se mueva más que un desvío del desenfoque (así la mezcla no se distingue de la forma real). Al mostrar, se mezclan los dos más cercanos a t **en el shader**, leyendo las dos imágenes (superponer dos capas semitransparentes deja la figura al 75 % entre paso y paso). Si un lanzamiento rápido llega antes de que estén listos, se calcula en vivo.
- **Fórmulas compartidas:** la cuenta de las animaciones (`animOut()`) y la de la transformación del Fondo (avance, parejas e interpolación: `morph()`) pasan de `apps/web` a `packages/model`, sin depender del navegador ("reducir movimiento" entra como dato). La web y la app usan las mismas, para que se vean igual (principio 4).
- **Límite de elementos o animaciones por post: por ahora no hay.** Es la última medida: se decide solo si la segunda prueba no llega a 60 fps con el modelo actual. Con este render, lo que limita pasa a ser cuántas veces se pinta cada píxel (muchos elementos grandes encimados) y la memoria del atlas, no la cantidad de animaciones.
- **Peso estimado** (calculado con los posts generados de la prueba, en el Moto g84; se confirma con la segunda prueba): un post Extremo, entre 18 y 21 MB de cajas y entre 20 y 24 MB empaquetado (lo que más pesa son las imágenes, los textos con efectos y las texturas; sus 65 figuras desenfocadas, medio MB). Guardando los textos en capas de un color y sin 1,3× en pantallas densas, unos 17 MB. Los posts de ejemplo, entre 0,5 y 7 MB.
- **Más adelante, si hace falta:** generar en el shader los patrones de las texturas en lugar de guardarlos (en Skia, una llamada aparte por textura); WebGPU en lugar de Skia, que permite calcular las animaciones en el shader de vértices, mezclar dos texturas en una misma llamada y escribir solo una parte de una textura.

#### Segunda prueba de rendimiento (hecha: incompleta): render por atlas
- **Resultado** (6 de diciembre de 2026, Moto g84; detalle en `docs/spike-mobile-skia.md`): incompleta. Casi al final apareció un error de la app de prueba: cada cuadro se grababa y se dibujaba dos veces, y todas las corridas lo tienen (también las de la primera prueba). Aun así, C va más rápido que A, que B y que la web en todas las feeds pesadas (Mezclada: 51 fps contra 18, 35 y 43; Toda extrema: 17 a 21 fps contra 2,5, sin memoria y 5), con la app por debajo de 600 MB. Los Ejemplos, a 59,9 fps. Corregido el error, Mezclada pasa a 55,2 fps con la batería al 13 %. Lo que limita ahora es la GPU: cuántos píxeles pinta en cada cuadro. Un post Extremo tarda 3,7 s en armarse y, al escribirse en la GPU, hace perder uno o dos cuadros. Lo que sigue está en "Pintar menos y armar sin tirones", "Medición y diagnóstico" y "Tercera prueba de rendimiento".

Lo que se pidió. Objetivo: saber si el render por atlas llega a 60 fps en el mismo Android de gama media con el modelo actual, sin límite por post, y elegir el tope de memoria del atlas.
- **Alcance:** en la misma rama (`spike/mobile-skia`), una variante **C** con el render por atlas, elegible con el mismo interruptor que A y B. Incluye todo lo de "Render por atlas" salvo los pasos intermedios del Fondo, las texturas generadas en el shader y WebGPU. `animOut()` y `morph()` se pueden copiar a la app en la rama (pasarlas a `packages/model` se hace con la app, no en la prueba).
- **Datos, feeds y medición:** los mismos que en la primera prueba (posts generados con la misma semilla, Mezclada, Toda extrema, Varios a la vez y el barrido de 5 a 320, build release, toques inyectados, 60 s de arrastres y 10 lanzamientos), en el mismo celular. Se repiten A y B en la misma serie, para comparar.
- **Además se mide:**
  - Memoria del atlas: MB por post (de cajas y empaquetado), porcentaje ocupado de las páginas y total de la app.
  - Cuánto tarda en armarse el atlas de un post (mediana y p95) y cuánto tarda en aparecer.
  - La transformación del Fondo: tiempo por cuadro y cuadros perdidos mientras se pasa de un post a otro.
  - Con topes de 32, 48 y 64 MB: si algún post tuvo que bajar de resolución y si se nota.
  - Si se satura el hilo de UI, el de JS o la GPU.
- **Hasta dónde llega:** buscar cuántos elementos aguanta la variante C antes de colapsar. El modelo no tiene tope de elementos (`layers` es una lista sin límite), así que se sigue hasta que falle.
  - **Barrido extendido:** el post Extremo con 5, 10, 20, 40, 80, 160, 320, 640, 1280 y 2560 elementos, todos animados, y se sigue duplicando hasta que colapse.
  - **Dos límites:** el último que va a 60 fps con menos del 5 % de cuadros perdidos, y el primero que colapsa. Colapsa si la app se cierra (sin memoria u otra falla), deja de responder, va a menos de 30 fps o un post tarda más de 10 s en aparecer.
  - **Precisión:** entre el último que cumple y el primero que no, se buscan valores intermedios dividiendo el intervalo a la mitad (por ejemplo, entre 640 y 1280: 960, después 800 o 1120…), hasta que los dos queden a menos de un 10 % de distancia. Lo mismo para el límite de colapso.
  - **Tamaño de los elementos:** con el atlas se espera que lo que limite sea cuántas veces se pinta cada píxel, no la cantidad de elementos. El barrido se repite con elementos chicos (los del Extremo) y grandes (la mitad del post o más, encimados), y se anotan los dos límites de cada uno.
  - **Varios en pantalla:** los mismos límites con 3 o 4 posts en pantalla a la vez (como en Varios a la vez).
  - **Qué lo hace caer:** en cada límite, si lo que se satura es el hilo de UI, el de JS, la GPU o la memoria del atlas (con el tope elegido: si tuvo que bajar resolución antes de perder cuadros).
  - Un gráfico de fps y de memoria según la cantidad de elementos, para chicos y grandes, junto al de la primera prueba.
- **Fidelidad:** capturas de la variante C y de la web, una al lado de la otra, como en la primera prueba.
- **Aprueba** con el mismo criterio que la primera: en el Android de gama media, la feed Mezclada y la Toda extrema a 60 fps sostenidos con menos del 5 % de cuadros perdidos. Varios a la vez se anota aunque no llegue.
- **Entregable:** una sección nueva en `docs/spike-mobile-skia.md` con los números, las capturas, los límites encontrados (cuántos elementos aguanta a 60 fps y cuántos antes de colapsar, con elementos chicos y grandes, y qué lo hace caer) y una recomendación: el tope de memoria, si hacen falta los pasos intermedios del Fondo, si hace falta un límite por post (y cuál) y si se sigue con React Native + Skia.

#### Pintar menos y armar sin tirones (diseño; se valida con la tercera prueba)
Se suma al render por atlas, no lo reemplaza. La segunda prueba mostró dos problemas que el atlas solo no resuelve:
- **La GPU pinta demasiados píxeles encimados.** Grabar el cuadro ya cuesta poco: Mezclada, armando los vértices sin dibujarlos, va a 55,5 fps, y dibujando todo, a 46,2. Pero dibujada a 1/16 de los píxeles, con el mismo trabajo de la CPU, llega a 58,7. Mezclada pinta unas 19 pantallas enteras por cuadro y Toda extrema unas 60. Estimación gruesa con la serie principal: el Moto g84 pinta unas 2000 pantallas por segundo. Para 60 fps, Toda extrema tiene que pintar la mitad de lo que pinta hoy; para 120, la cuarta parte, y Mezclada un poco menos que hoy. Adónde van esos píxeles:
  - **El Fondo** cuesta tanto como todos los posts juntos (sin el Fondo, 57 fps; sin los posts, 55). Son figuras grandes y desenfocadas que se pintan a la resolución de la pantalla, aunque no tienen ningún detalle fino.
  - **Cada caja desenfocada** lleva 4 desvíos de margen casi transparente, que la GPU pinta igual.
  - **La transformación del Fondo** desenfoca de 12 a 16 figuras en cada cuadro.
- **Armar un post pesado tarda y traba.** Un post Extremo tarda 3,7 s en armarse, aunque el trabajo del hilo de JS es de 0,8 a 1 s: el armado avanza en tramos de 8 ms y, por lo que muestran los números, va al ritmo de los cuadros, así que cuanto más pesada la feed, más tarda (*a confirmar en el código de la prueba*). Al terminar, sus cajas se escriben en la GPU de una sola vez, en el hilo de UI: 20 a 25 ms (45 ms en el p95), uno o dos cuadros perdidos. En Varios a la vez, un post llegó a esperar 6 s vacío.

**Objetivo:** que la feed vaya a la frecuencia de la pantalla (120 fps en las de 120 Hz) y nunca por debajo de 60 fps en un celular de gama media, sin límite de elementos por post. El límite sigue siendo la última medida.

##### Cliente: pintar menos
1. **Lo desenfocado, a baja resolución.** Lo desenfocado no tiene detalle más fino que su desvío, así que se dibuja en una superficie de menos resolución y se agranda en un solo paso, con filtrado bilineal. Es la misma idea que la grilla gruesa del atlas, pero aplicada a lo que se pinta y no solo a lo que se guarda.
   - **El Fondo:** sus figuras desenfocadas se dibujan en una superficie de ¼ del ancho y ¼ del alto de la pantalla (1/16 de los píxeles), que se agranda una vez. Lo nítido del Fondo (textos, figuras sin desenfoque, texturas e imágenes) se dibuja a resolución completa, respetando el orden: cada tramo seguido de figuras desenfocadas va en su propia superficie. La transformación del Fondo en vivo también se dibuja en esa superficie.
   - **Los posts:** lo mismo para cada tramo seguido de figuras desenfocadas de un color, sin nada nítido en el medio.
   - **Escala:** ¼ de la pantalla. Un tramo con un desenfoque chico usa la que pida su desvío más chico, con al menos la densidad de la grilla gruesa ("Lo desenfocado, en grilla gruesa", en "Render por atlas").
2. **Pintar solo donde hay algo.**
   - **Mallas ajustadas:** cada caja se dibuja con un polígono convexo de 8 a 16 vértices que rodea lo que no es transparente (alfa mayor que 1/255), en lugar de su rectángulo. Ahorra las esquinas de las figuras redondas, los márgenes del desenfoque y los lugares vacíos de los textos (que se guardan en una caja por línea).
   - **Sin lo invisible:** no se dibuja lo que tiene opacidad final menor que 1/255 (`blink` en su punto más bajo, posts desvanecidos lejos del centro) ni lo que queda fuera de la pantalla.
   - **Sin lo tapado:** no se pinta lo que queda debajo de una zona opaca. Para empezar, el Fondo debajo de un marco opaco, recortado con el rectángulo del marco (con su inclinación y sin las esquinas redondeadas). Más adelante, si hace falta, cualquier elemento debajo de las zonas opacas de lo que tiene encima. *(26 de diciembre: en el renderer propio esto no está corriendo; lo retoma "Pintar menos en los posts: mallas justas, lo tapado y el desvanecido".)*
3. **Lo quieto, junto.** Los elementos quietos que van seguidos en el orden de dibujo, con el mismo contenedor (o sin contenedor), se guardan como una sola caja a color: se pinta una capa de píxeles en lugar de varias. Se juntan solo si el área de la caja junta es menor que la suma de las sueltas, es decir, si se superponen: juntar lo que no se toca no ahorra nada (en el renderer propio, todo ya va en una tanda). Lo que se mueve distinto no se junta: cada elemento gira, escala y corre sobre su propia caja, y su opacidad se aplica a él solo, así que juntos se verían distinto.
   - **Adoptado el 26 de diciembre de 2026** (pedido del usuario): `merge`, activado por defecto en la app de prueba, también en la preparación en C++. Los números y las cajas de C++ dan lo mismo que en JavaScript. No se juntan las figuras desenfocadas sin nada adentro, que van a baja resolución.
   - **Sin límite de memoria:** la tercera prueba solo juntaba si la caja a color no ocupaba más de 1,25 veces lo que ocupaban las sueltas (el atlas era de 48 MB), y con eso no se juntaba nada en las feeds de prueba. Sin esa regla, los mosaicos ocupan un 18 % más en los Ejemplos y un 9 % más en Mezclada.
   - **Cuánto junta:** 8 de 59 elementos en los Ejemplos, 30 de 552 en Mezclada y ninguno en Toda extrema, Varios y `capas`. A 120 Hz no cambia nada medible: la GPU pasa de 5,22 a 5,15 ms en los Ejemplos y de 5,46 a 5,49 en Mezclada (3 corridas de 15 s), dentro de lo que varía entre corridas.
   - **La imagen:** en el post del todo enfocado cambian solo los bordes. En un post desvanecido, la caja junta se aclara como una sola pieza, como hace la web con el post entero, y ya no se ve el elemento de abajo a través del de arriba.
   - **Lo que se mueve igual, también junto** (*adoptado el 26 de diciembre de 2026, a pedido del usuario; va con `merge`, también en la preparación en C++*). Con la misma regla (seguidos en el orden de dibujo, con el mismo contenedor y superpuestos), los elementos que se mueven exactamente igual se guardan en una sola caja a color, que se anima con las animaciones que comparten. Se mueven igual si tienen la misma lista de animaciones propias (mismos efectos, modos, intensidades, duraciones y ciclos, en cualquier orden; lo heredado es igual porque el contenedor es el mismo) y, según el efecto:
     - **Corrimientos** (`float`, `sway` y `orbit`): siempre. Los dos corren lo mismo, porque se miden en la misma referencia.
     - **Giros y escalas** (`rock`, `spin`, `pulse` y `stretch`): solo si tienen el mismo centro, porque cada elemento gira y se escala alrededor del suyo. La caja junta gira y se escala alrededor de ese centro.
     - **`rainbow`: nunca.** Se probó y la verificación mostró diferencias: donde algo semitransparente tapa a otro elemento, girar el tono de la mezcla no da lo mismo que mezclar los tonos ya girados, porque los colores saturados se recortan (hasta 54 niveles).
     - **`blink`: nunca.** Juntar solo ahorra donde los elementos se superponen, y ahí la opacidad aplicada a la caja junta tapa al de abajo, que en los elementos sueltos se ve a través del de arriba.
   - **No se juntan:** lo que tiene adentro algo que se mueve distinto, lo que va en una capa y los elementos del Fondo, que al pasar al post siguiente se transforman uno por uno.
   - **La imagen no cambia**, salvo el desvanecido de los posts lejos del centro, que se aplica a la caja junta, como en lo quieto junto.
   - **Cuándo sirve:** elementos copiados con la misma animación y encimados. En las feeds de siempre no hay ninguno. Se midió con una feed hecha para eso (`juntos`: 18 posts con copias de los 5 tipos de elemento, sueltas, dentro de un contenedor que se mueve y Alrededor): junta 288 de 630 elementos en 48 cajas, la GPU baja de 3,52 a 3,09 ms a 120 Hz (12 %; 3 corridas de 15 s) y el atlas ocupa un 8 % menos.
   - **La verificación:** en esa feed, los colores y las formas del post enfocado no cambian y los bordes sí, porque una figura sólida suelta se dibuja con triángulos y junta sale del atlas. En 14 de los 16 lugares con tandas juntas, entre el 0,76 % y el 1,53 % de los píxeles difiere en más de 8 niveles; en el peor, 2,82 %, con posts desvanecidos. Pasa del 0,5 % del criterio de los bordes, que se pensó para feeds con menos bordes encimados.
   - **Lo que se descartó** (14 de diciembre de 2026):
     - **Juntar elementos que giran alrededor de centros distintos pasándolos a coordenadas polares**, donde el giro es un corrimiento. El giro pasaría de las 4 esquinas de la caja (en el shader de vértices) a cada píxel (una raíz y un arcotangente), justo donde está el costo, y la imagen sale peor (una costura, y resolución despareja entre el centro y el borde).
     - **Zonas precalculadas:** los cuadros de un grupo de elementos encimados que se mueven distinto, guardados en el atlas y elegidos por el tiempo o por el scroll. Sirven solo si todo el grupo depende de una sola variable (solo del tiempo, con un bucle corto, o solo del scroll). Se simularon con el generador de las pruebas (`apps/mobile/tools/zonas`): en Toda extrema no hay ninguna zona (casi todos los elementos dependen del tiempo y del scroll a la vez, con duraciones que no vuelven a coincidir), y en los Ejemplos ahorran hasta un 4 % del área pintada por post, con grupos desenfocados del Fondo que pesan unos 0,1 MB. Quedan para más adelante, solo para esos grupos.
4. **Menos capas en vivo.** El recorte de lo de adentro con la forma o las letras de su contenedor se hace con un shader que lee la máscara del contenedor en el atlas (`SkRuntimeEffect` con dos imágenes y la transformación del contenedor como uniforme), en lugar de una capa (`saveLayer`). La capa queda solo para `blink` en un contenedor con hijos que se mueven. *A probar en la tercera prueba.*
5. **Resolución dinámica.** La app mide cuánto tarda la GPU en cada cuadro (con `EXT_disjoint_timer_query` de OpenGL ES; si no está, con el tiempo entre cuadros mostrados). Si se pasa del presupuesto (16,6 ms a 60 Hz; 8,3 ms a 120 Hz) varios cuadros seguidos, baja la calidad un paso, en este orden, y la vuelve a subir de a un paso cuando sobra tiempo:
   1. lo desenfocado, de ¼ a ⅛ (no se nota);
   2. el lienzo entero, de a 10 %, hasta 0,7 de la resolución de la pantalla;
   3. a 120 Hz, pasar a 60 Hz (ver "Cliente: 120 Hz").

   No cambia el modelo ni limita nada: un post muy costoso se ve un poco menos nítido mientras está en pantalla.

##### Cliente: 120 Hz
- La app pide la frecuencia más alta de la pantalla. En Android, con `Surface.setFrameRate` (o `preferredDisplayModeId` de la ventana), desde un módulo nativo chico. En iOS, con `CADisableMinimumFrameDurationOnPhone` en `Info.plist` y el rango de frecuencias del `CADisplayLink`. Sin pedirlo, Android eligió 60 Hz en las dos pruebas.
- Las animaciones ya son una cuenta sin estado (`animOut()` con `t` y `p`), así que se ven igual a cualquier frecuencia.
- Si no sostiene 120 Hz (más del 5 % de cuadros perdidos en los últimos 2 s, con la resolución dinámica ya en su último paso), pasa a 60 Hz y vuelve a probar 120 Hz después de 10 s con tiempo de sobra. 60 fps parejos se ven mejor que 120 con saltos.
- Si el sistema limita la frecuencia (por ejemplo, con el ahorro de batería), se respeta.

##### Cliente: armar sin tirones
1. **El armado no depende de los cuadros.** Se arma en 2 o 3 hilos de fondo (runtimes de worklets propios, fuera de los hilos de JS y de UI), dibujando en la CPU. Cada caja se dibuja sin depender de las otras, así que se reparten entre los hilos. Al hilo de UI llegan solo las cajas listas. En la primera prueba, lo que fallaba era pasar texturas de la GPU entre hilos; esto pasa memoria de la CPU.
2. **Escribir en la GPU de a partes:** con un presupuesto de 2 ms por cuadro a 60 Hz y 1 ms a 120 Hz, de a una caja o, si una caja es grande, de a tiras. Un post se termina de subir en varios cuadros, sin perder ninguno. Si se puede, sin copia: en Android, las cajas se dibujan en un `AHardwareBuffer` que la GPU lee directo (React Native Skia ya lo usa para video y cámara). *A probar con páginas compartidas: quizás cada post necesite sus propias páginas.*
3. **Nunca un post vacío: primero un borrador.** Cada post se arma primero a ¼ de resolución (1/16 de los píxeles para dibujar y subir), y después cada caja se reemplaza por la de resolución completa a medida que está lista, de la más grande a la más chica. Lo desenfocado ya queda en su resolución final con el borrador (ver "Lo desenfocado, a baja resolución"). Como es el mismo contenido, solo se nota que se vuelve más nítido.
4. **Orden y anticipación.**
   - La ventana de armado se cuenta en MB y en tiempo de armado (con el costo de cada versión, ver "Costo de un post"), no en posts: un post pesado se empieza a armar antes, y no obliga a reducir a sus vecinos.
   - En un lanzamiento, la app calcula dónde va a frenar el scroll y arma primero ese post y sus vecinos. Los que va a pasar de largo se arman solo como borrador o no se arman. Lo que se estaba armando y ya no hace falta se cancela.
5. **Menos trabajo.**
   - Formas iguales comparten imagen (estaba en "Render por atlas"; la segunda prueba no lo hizo).
   - La caché en disco (versión + ancho y alto del post + densidad) se hace, y guarda también los borradores.
   - Las máscaras desenfocadas vienen del servidor (ver "Servidor: plan de render").

##### Servidor: plan de render
El servidor no puede subir los fps: el costo está en los píxeles que pinta la GPU del celular en cada cuadro. Lo que sí hace es dejarle al cliente los datos para pintar menos, sacarle trabajo al armado y saber cuánto cuesta cada post. Como una versión de estilo no cambia nunca, se calcula una sola vez por versión.
- **Qué es:** por cada versión, un **plan de render**. Tiene:
  - **La lista de elementos ya resuelta:** herencia de los grupos aplicada, contenedores y orden de dibujo, y por cada elemento: si está quieto, si necesita capa o recorte con shader (ver "Excepciones" en "Render por atlas" y "Menos capas en vivo"), si puede ir a baja resolución y su clave de forma.
  - **Los tramos:** los de elementos quietos que se juntan en una caja ("Lo quieto, junto"), los de elementos que se mueven igual (en el mismo punto) y los desenfocados que van en una superficie de baja resolución.
  - **Claves de forma:** forma, proporción y desenfoque relativo a su tamaño. Los elementos con la misma clave comparten imagen, también entre versiones distintas.
  - **Máscaras desenfocadas ya dibujadas.** Como el tamaño y la transición son proporcionales, la máscara de una figura desenfocada (un canal, en grilla gruesa) no depende del celular, salvo por su proporción. Se dibujan con la misma Skia que la app (CanvasKit en Node), así son idénticas, y se guardan como archivos (PNG de un canal) en el almacenamiento, con el mismo manejo que las imágenes de decoración: se nombran por id, sus URLs viajan en `files` y las ve quien puede ver la versión. Las del Fondo dependen de la proporción de la pantalla: se dibujan para unas pocas proporciones típicas (*pendiente: cuáles*), y para las demás las dibuja el cliente.
  - **Mallas ajustadas** de cada máscara (el polígono, en fracciones de su caja) y **zonas opacas** de cada elemento y del marco (rectángulos, en fracciones), para "Pintar solo donde hay algo". Los textos no: dependen de las fuentes y del ancho del dispositivo.
  - **El costo** de la versión (ver "Costo de un post").
- **Cómo viaja:** el plan es parte de lo que no cambia de una versión, así que viaja con ella en `versions` y se guarda en el mismo caché (ver "Versiones de estilo: se mandan una sola vez"). Lleva el número de su formato (`plan.v`).
- **Cuándo se calcula:** al guardar la versión, en un worker thread (como el cálculo de la feed), sin demorar la respuesta. Las versiones que ya existen, con una tarea programada. Si una versión viaja antes de que su plan esté listo, va sin plan; el cliente la guarda igual y pide el plan con `GET /versions/:key/plan` la próxima vez que la dibuja (mismas reglas de acceso que `GET /versions/:key`).
- **Si cambia el renderer:** sube `plan.v` y una tarea programada recalcula los planes. El cliente usa un plan solo si conoce su número; si no, pide el nuevo.
- **Todo lo del plan se puede calcular en el cliente.** El servidor lo adelanta y lo hace una sola vez para todos. Sin plan, el cliente lo calcula él (y en la tercera prueba se calcula en la app).
- **Lo que no se precalcula:** el atlas completo (depende del ancho y el alto del post en píxeles, de la densidad y de las fuentes del dispositivo, y pesaría más que el estilo: ver "Render por atlas") ni la medición del texto.

##### Costo de un post
El plan lleva el costo de la versión, con números que no dependen del celular:
- **Área pintada:** la suma del área de las cajas (con su desenfoque y con las mallas ajustadas), relativa al área del post. La del Fondo va aparte, relativa a la pantalla. Es lo que limitaba los fps en la segunda prueba.
- **Capas en vivo:** cuántas capas o recortes con shader necesita en cada cuadro.
- **Trabajo por cuadro:** cuántas cajas hay que recalcular en cada cuadro (las animadas por tiempo; las animadas por scroll, solo al deslizar) y cuántas tandas de dibujo necesita (ver "Menos trabajo en el hilo de UI"). Es lo que limitaba en la tercera prueba.
- **Peso del atlas:** bytes por píxel del post.
- **Armado:** cuántos píxeles hay que dibujar en la CPU. El cliente lo pasa a milisegundos con lo que mide en su celular.

Se usa para:
- **La ventana de armado** (ver "Orden y anticipación").
- **La feed:** no poner seguidos dos posts muy costosos, como ya se evita repetir autor o estilo. Así no se juntan 3 o 4 posts pesados en pantalla (el caso de Varios a la vez), sin limitar ningún post. *Pendiente: el umbral, con la tercera prueba; después se agrega la regla a "Feed y recomendación".*
- **El editor:** muestra el costo del post como información, sin bloquear ni marcarlo como error. *Pendiente: cómo se muestra (va en `docs/editor.md`).*
- **La resolución dinámica:** con un post muy costoso en pantalla, puede empezar un paso más abajo, en lugar de esperar a perder cuadros.

- **Pendiente de decidir (de esta sección):** las proporciones típicas de pantalla para las máscaras del Fondo; el umbral de la feed; cómo se muestra el costo en el editor. Quedan también dos pendientes de la segunda prueba: si el desvanecido de los posts lejos del centro va por vértice o por capa (por capa se ve como en la web y costó 1,7 fps), y corregir "un punto cada 2,5 desvíos" de la grilla gruesa: el código de la web y el de la prueba usan 2,5 puntos por desvío.

#### Medición y diagnóstico
Para que, si algo sigue yendo mal, se sepa con precisión qué lo frena. Vale para todas las pruebas y para la app. Las opciones de desarrollador se nombran en inglés; en el celular pueden aparecer traducidas.

**Condiciones de cada corrida:**
- Batería por encima del 80 % y **sin cable**: los toques se inyectan por depuración inalámbrica (`adb pair` / `adb connect`). Cargar mientras se mide calienta el celular, y el USB de la PC no alcanza (en la segunda prueba el celular se apagó dos veces).
- Antes de cada corrida, esperar a que la temperatura vuelva a la de reposo.
- Se anotan la batería, la temperatura y el estado térmico (`adb shell dumpsys thermalservice`), la frecuencia de la pantalla y la máxima de la GPU durante la corrida.
- Para comparar, la misma serie y un cambio por vez.
- **Desde la decimoquinta prueba:** desenchufado, con más del 50 % de batería y las otras apps cerradas. En la decimocuarta, con el cargador y otras apps se perdía hasta el 11,1 % de los cuadros en Varios, y sin ellos, el 1,2 %. Las pruebas de la quinta a la decimotercera se midieron con el cargador, y sus cuadros perdidos pueden estar inflados.

**Herramientas:**

| Herramienta | Dónde | Para qué |
|---|---|---|
| Opciones de desarrollador: *Show refresh rate* (mostrar la frecuencia de actualización) | celular | Confirmar si la pantalla está a 60 o a 120 Hz. |
| Opciones de desarrollador: *System Tracing* (en "Depuración") | celular | Grabar una traza (Perfetto) desde el celular, con un botón en los ajustes rápidos, sin cable. Sirve para grabar un tirón que aparece usando la app normalmente. |
| Perfetto (`ui.perfetto.dev`) | PC (navegador) | Ver la traza: qué hace cada hilo (UI, JS, los de armado, RenderThread) en cada cuadro, frecuencias de la CPU y de la GPU, los cuadros que se mostraron tarde (FrameTimeline) y la memoria. |
| Android Performance Analyzer (APA, de Google; reemplaza a Android GPU Inspector) | PC, por `adb` | Contadores de la GPU Adreno (ocupación, fragmentos, ancho de banda de texturas), tiempo de cada cuadro y consumo. Confirma si la GPU está saturada de píxeles. |
| Snapdragon Profiler (Qualcomm) | PC, por `adb` | En vivo: ocupación, frecuencia y temperatura de la GPU y de la CPU. Captura de un cuadro: cada llamada de dibujo de OpenGL ES y cuánto cuesta. Necesita un build *profileable*. |
| Android Studio Profiler | PC | Memoria (nativa y gráfica) y consumo a lo largo del tiempo; muestreo de la CPU con pilas nativas (simpleperf), para saber qué función de Skia o de Hermes ocupa el hilo de UI. |
| React Native DevTools (perfilador de Hermes) | PC | Qué ocupa el hilo de JS. |
| `adb shell dumpsys SurfaceFlinger --latency <capa>` | PC | Cuándo se mostró de verdad cada cuadro de la app, sin depender de los contadores de la app. |
| `adb shell dumpsys meminfo` / `dumpsys gfxinfo` | PC | Memoria de la app. `gfxinfo` mide solo las vistas de React Native, no el lienzo de Skia. |
| Flashlight (BAM) | PC | Puntaje y fps, CPU y RAM por hilo, sin cambiar la app. Para comparar versiones rápido o en CI. |
| Xcode Instruments (Metal System Trace, Time Profiler, Animation Hitches) | Mac | Lo mismo en iOS, cuando haya un iPhone. |

*Debug GPU overdraw* y *Profile HWUI rendering*, de las opciones de desarrollador, no sirven acá: Skia dibuja con su propio contexto y no los ve.

**En la app (builds de desarrollo y de prueba):**
- **Marcas en la traza** (`ATrace`, desde un módulo nativo chico, también en los worklets) en cada paso: grabar el cuadro, cada superficie de baja resolución, cada página del atlas, subir cajas, armar cada caja (con el hilo), cancelar un armado. Así cada cuadro perdido se puede explicar en Perfetto.
- **Panel de diagnóstico** sobre la feed: fps mostrados, ms de grabación y de GPU del último segundo (mediana y peor), paso de la resolución dinámica, 60 o 120 Hz, área pintada en pantallas, llamadas de dibujo, capas y vértices por cuadro, MB del atlas, cajas pendientes de subir y posts pendientes de armar.
- **Interruptores de diagnóstico**, los de la segunda prueba más los nuevos: sin el Fondo, sin los posts, sin dibujar los vértices, todo a 1/16 de los píxeles, y cada mejora de "Pintar menos y armar sin tirones" y de "Menos trabajo en el hilo de UI" por separado.

**Cómo saber qué limita:**
1. **¿Se pierden cuadros de verdad?** Comparar lo que muestra la pantalla (SurfaceFlinger o FrameTimeline) con lo que cuenta la app.
2. **¿La GPU o la CPU?** Si la GPU está cerca del 100 % (APA o Snapdragon Profiler) y con 1/16 de los píxeles vuelve a la frecuencia de la pantalla, es área pintada. Si la GPU está ocupada pero 1/16 no alcanza, son llamadas, vértices o capas: mirar el cuadro capturado en Snapdragon Profiler. Si la GPU tiene tiempo libre y el hilo de UI tarda más que el presupuesto en sus marcas, es la grabación del cuadro: mirar el muestreo con pilas nativas.
3. **¿La temperatura?** Si las frecuencias de la CPU o de la GPU bajan durante la corrida, el problema es térmico, no del código.
4. **Un tirón suelto:** buscar en la traza qué pasó en ese cuadro (una subida al atlas, la recolección de basura de Hermes, trabajo de armado en el hilo de UI).
5. **Un post vacío o tardío:** tiempos de armado de ese post (borrador y completo) y la cola de los hilos de armado.

#### Tercera prueba de rendimiento (hecha: no aprobó)
- **Resultado** (6 y 7 de diciembre de 2026, Moto g84; detalle en `docs/spike-mobile-skia.md`): no aprueba. Mezclada a 60 Hz queda justo por debajo (57,6 a 57,9 fps con menos del 5 % de cuadros perdidos y siempre con borrador); Toda extrema llega a 38 fps; a 120 Hz, solo los Ejemplos (118 fps, sin mejoras), y Mezclada se queda en unos 80. Lo que más ayudó no estaba en el diseño: escribir en una página del atlas que la GPU todavía lee frena el hilo de UI hasta 30 ms, y con el armado en hilos y el borrador eso hacía que todas las mejoras juntas fueran peor que ninguna. Subiendo cada caja como una imagen nueva y copiándola a la página con un dibujo, los barridos pasan de 11 a 36–40 elementos chicos a 60 fps (la app de la segunda prueba, sin el error: 24). De las demás, solo las mallas bajan la GPU de forma clara; la resolución dinámica, hecha con una superficie intermedia, empeora todo. Con la GPU ya dentro de 60 Hz en Toda extrema, lo que limita ahora es el hilo de UI: grabar y reproducir el cuadro, y a 120 Hz también la espera del swap y las vistas de Android. A 120 Hz, con 1 ms por cuadro para subir, el atlas de las feeds pesadas no llega nunca: el presupuesto de subida tiene que ser por tiempo. 193 de las 274 corridas fueron con el cargador conectado. Lo que sigue está en "Menos trabajo en el hilo de UI" y "Cuarta prueba de rendimiento".

Lo que se pidió. Objetivo: completar la segunda prueba sin el error de la medición, y medir cuánto mejora cada parte de "Pintar menos y armar sin tirones", por separado y todas juntas, a 60 y a 120 Hz.
- **Alcance:** en la misma rama (`spike/mobile-skia`), sobre la variante C, cada mejora con su propio interruptor. El plan de render se calcula en la app (es lo mismo que haría el servidor); no hace falta implementarlo en el servidor para la prueba. Incluye las marcas en la traza, el panel y los interruptores de "Medición y diagnóstico".
- **Primero, repetir la segunda prueba sin el error** (`tools/suite6.sh`), en las condiciones de "Medición y diagnóstico", y medir la última versión de "Posts reducidos". Si Mezclada y Toda extrema ya aprueban a 60 fps, se sigue igual: falta 120 Hz.
- **Después, cada mejora por separado, en este orden** (con Mezclada, Toda extrema y Varios a la vez, a 60 y a 120 Hz):
  1. lo desenfocado a baja resolución;
  2. mallas ajustadas, sin lo invisible y sin lo tapado;
  3. lo quieto, junto;
  4. menos capas en vivo;
  5. armado en hilos de fondo, escritura en la GPU de a partes y borrador;
  6. todas juntas;
  7. todas juntas más la resolución dinámica (al final, porque tapa lo que hacen las demás).
- **Se mide**, además de lo de las otras pruebas:
  - área pintada por cuadro (en pantallas), ocupación y frecuencia de la GPU, y el tiempo de cada paso del cuadro, con las marcas;
  - cuadros perdidos mientras se sube un post al atlas;
  - armado de un post (borrador y completo, mediana y p95) y cuántas veces un post entra en pantalla sin su borrador;
  - a 120 Hz, si se sostiene o cuántas veces pasa a 60 Hz;
  - con la resolución dinámica, cuánto tiempo pasa en cada paso.
- **Barrido:** el de la segunda prueba (elementos chicos, grandes y varios en pantalla), con todas las mejoras, para los nuevos límites de 60 y 120 fps y de colapso.
- **Aprueba** si, en el Moto g84:
  - a 60 Hz, Mezclada y Toda extrema van a 60 fps sostenidos con menos del 5 % de cuadros perdidos (el criterio de las otras pruebas);
  - a 120 Hz, los Ejemplos y Mezclada van a 120 fps con menos del 5 % de cuadros perdidos;
  - en Mezclada, ningún post entra en pantalla sin su borrador.

  Toda extrema a 120 Hz y Varios a la vez se anotan aunque no lleguen.
- **Fidelidad:** capturas de cada mejora contra la web. Lo desenfocado a baja resolución, las mallas y lo quieto junto no tienen que cambiar nada visible; la resolución dinámica, solo en sus pasos más bajos.
- **Entregable:** una sección nueva en `docs/spike-mobile-skia.md` con los números de la repetición, de cada mejora suelta y de todas juntas, los nuevos límites, y una recomendación: qué mejoras quedan, el umbral de costo para la feed, si hace falta algún límite por post (y cuál) y si se sigue con React Native + Skia.

#### Menos trabajo en el hilo de UI (diseño; se valida con la cuarta prueba)
Se suma a lo anterior. La tercera prueba mostró que, con la GPU ya dentro del presupuesto, lo que limita es el hilo de UI de Android. React Native Skia graba cada cuadro en un worklet, lo reproduce y espera el swap en ese mismo hilo, que además dibuja las vistas de Android:
- En Mezclada a 120 Hz, el hilo de UI usa unos 12 ms por cuadro, con 8,3 disponibles: grabar 3,9, reproducir 3,4, esperar en `eglSwapBuffers` 2,5, las vistas de Android 1,6 y el resto 0,6. La GPU usa 6 a 7 ms.
- En Toda extrema a 60 Hz, la GPU usa 15 ms, pero grabar y reproducir suman 21 a 22.
- Grabar y reproducir crecen con los elementos animados: con 36 elementos chicos, 5 y 5,3 ms; con 146, 15 y 12 ms.

**Objetivo:** el mismo que "Pintar menos y armar sin tirones", sin límite por post.

##### Los vértices, en código nativo y solo lo que cambia
- La cuenta de cada cuadro (`animOut()`, las 4 esquinas compuestas con las del contenedor, la inclinación del marco y la posición del post, y el color por vértice) pasa del worklet a C++, en un módulo nativo (JSI). Ya no hay un worklet por cuadro.
- El hilo de JS le pasa al módulo el **programa** de cada post una sola vez, cuando lo arma: sus cajas (página, lugar en el atlas y malla), sus animaciones, contenedores, colores y excepciones, en arreglos tipados. Sale del mismo armado que hoy (`atlas.js`) y del plan de render. En cada cuadro, el módulo solo recibe el tiempo y dónde está cada post en pantalla.
- **Solo se recalcula lo que cambia:**
  - lo quieto dentro de su post: sus vértices, relativos al post, se calculan una vez; al deslizar solo se les suma el corrimiento del post;
  - lo animado solo por scroll: solo cuando cambia el scroll;
  - lo animado por tiempo: en cada cuadro;
  - el color: solo si tiene animación de color o cambia el enfoque de su post;
  - los posts fuera de la pantalla: nada.
- Los vértices se escriben en buffers reservados una vez por post, sin crear objetos en cada cuadro, y el objeto de vértices de Skia se arma directo desde ellos, sin pasar por JS.
- **La misma cuenta en dos lenguajes:** `animOut()` y `morph()` siguen teniendo su fuente en `packages/model` (principio 4). La versión en C++ es una copia que se prueba contra ellas (ver "Cómo trabajar en este repo" en `CLAUDE.md`): si cambia la cuenta, cambia en las dos.

##### Menos llamadas de dibujo
Hoy una tanda de `drawVertices` se corta cada vez que la caja siguiente está en otra página o en otro formato (un canal o color), porque una llamada lee una sola imagen y el orden de dibujo se respeta. Las excepciones cortan también.
- **Varias páginas en una llamada:** un shader propio (`SkRuntimeEffect`) que recibe hasta 4 páginas del atlas y elige cuál leer según la coordenada de textura (u de 0 a 1 es la primera página, de 1 a 2 la segunda, y así). También distingue las páginas de un canal (el color sale del vértice) de las de color (la imagen por el alfa del vértice). *A probar: si React Native Skia acepta ese shader en `drawVertices` y cuánto le cuesta a la GPU elegir la página en cada píxel.*
- **Reordenar lo que no se toca:** el orden de dibujo solo importa entre cajas que se superponen en pantalla. Una caja se suma a una tanda anterior que lee su página si no se superpone con nada de lo que se dibuja entre medio (con el rectángulo de su malla en pantalla). La pantalla se ve igual.
- **Las excepciones** (recortes, capas, filtros de color y la transformación del Fondo en vivo) siguen cortando la tanda. El recorte con shader ayuda a que sean pocas.
- **Se cuentan:** las llamadas, las capas y los vértices de cada cuadro van al panel de diagnóstico y a la traza (la tercera prueba no los midió).

##### Dibujar en un hilo propio
- El lienzo de la feed deja de dibujar en el hilo de UI. Tiene su propia superficie (en Android, una `SurfaceView` con su propio contexto de OpenGL; en iOS, una capa de Metal) y un **hilo de render** que dibuja con Skia (la de C++, la misma que trae React Native Skia) al ritmo de la pantalla (`Choreographer` o `CADisplayLink`, en ese hilo).
- Ese hilo hace todo el cuadro: calcula los vértices (arriba), dibuja directo, sin grabar y reproducir, y espera el swap sin frenar a nadie. El hilo de UI queda para las vistas de Android y los toques.
- Las páginas del atlas viven en el contexto de ese hilo, así que la subida al atlas también se hace ahí. Los hilos de armado le pasan memoria de la CPU, como hoy.
- Pide 120 Hz para su propia superficie (ver "Cliente: 120 Hz").
- **El riesgo: que lo dibujado y las vistas se desfasen.** El scroll y el pie de cada post son vistas de Android, del hilo de UI. Si el hilo de render dibuja con la posición del scroll del cuadro anterior, el post y su pie se separan un cuadro al deslizar. Primero se prueba leyendo la última posición del scroll al empezar cada cuadro. Si se nota, una de dos: el scroll lo maneja el hilo de render y las vistas se ubican con el mismo valor, o el pie del post se dibuja también con Skia. *A probar en la cuarta prueba.*
- Hace falta un módulo nativo propio, para Android y para iOS: React Native Skia dibuja su `<Canvas>` en el hilo de UI (*a confirmar si la versión que se use permite otra cosa*).

**Qué cambia en lo demás:** la app sigue siendo React Native, y la feed se sigue dibujando con Skia; cambia que el lienzo de la feed pasa a ser un módulo nativo, no el `<Canvas>` de React Native Skia con un worklet. El costo de un post suma el trabajo por cuadro (ver "Costo de un post").

#### Cuarta prueba de rendimiento (hecha: no aprobó)
- **Resultado** (10 y 11 de diciembre de 2026, Moto g84; detalle en `docs/spike-mobile-skia.md`): no aprueba. A 60 Hz, Mezclada sí (59,8 fps y 0,3 % de cuadros perdidos con `inc`), pero Toda extrema llega a 48,6 fps (19 %). A 120 Hz no llega ninguna: los Ejemplos van a 110 fps y Mezclada a 102. La mejor variante es `inc` (los vértices en C++, solo lo que cambia); las demás partes no suman o empeoran. Los barridos mejoran mucho: a 60 fps entran 62–68 elementos chicos (antes 36–40) y 40–44 grandes (antes 19). Lo que sigue está en "Quinta prueba: lo que no son tandas".

Lo que se pidió. Objetivo: medir cuánto baja el trabajo del hilo de UI cada parte de "Menos trabajo en el hilo de UI", por separado y todas juntas, a 60 y a 120 Hz.
- **Alcance:** en la misma rama (`spike/mobile-skia`), sobre la mejor combinación de la tercera prueba: la variante C con el armado en hilos, la subida sin frenar, el borrador, las mallas y 4 ms por cuadro para subir. Cada parte nueva con su propio interruptor.
- **Cada parte, en este orden** (con Mezclada, Toda extrema y Varios a la vez, a 60 y a 120 Hz):
  1. los vértices en C++, primero todos en cada cuadro y después solo lo que cambia (para medir cada cosa);
  2. varias páginas en una llamada;
  3. reordenar lo que no se toca;
  4. dibujar en un hilo propio (con 1, que lo necesita);
  5. todas juntas.
- **Se mide**, además de lo de la tercera prueba:
  - el tiempo de cada paso del cuadro, con las marcas, en el hilo de UI y en el de render: calcular los vértices, dibujar y esperar el swap;
  - llamadas, capas y vértices por cuadro, y cuántos vértices se recalculan;
  - el desfase entre lo dibujado y las vistas al deslizar: una vista de prueba pegada a cada post, y cuántos cuadros se separan, con una grabación de la pantalla a alta velocidad o con la traza;
  - que la cuenta en C++ dé lo mismo que `animOut()` con los posts de la prueba.
- **Condiciones:** las de "Medición y diagnóstico", esta vez sin cable y con la batería por encima del 80 % (en la tercera prueba, 193 de las 274 corridas fueron con el cargador). Se suma lo que quedó sin medir: la última versión de "Posts reducidos" y la ocupación y la frecuencia de la GPU, con un build *profileable*.
- **Barrido:** el de las otras pruebas (elementos chicos, grandes y varios en pantalla), con todas las partes, para los nuevos límites de 60 y 120 fps y de colapso.
- **Aprueba** con el criterio de la tercera prueba (a 60 Hz, Mezclada y Toda extrema; a 120 Hz, los Ejemplos y Mezclada; en Mezclada, ningún post sin su borrador) y, además, sin desfase visible entre lo dibujado y las vistas al deslizar.
- **Fidelidad:** capturas con todas las partes contra la web. No tiene que cambiar nada visible.
- **Entregable:** una sección nueva en `docs/spike-mobile-skia.md` con los números de cada parte y de todas juntas, los nuevos límites, qué limita después, y una recomendación: qué partes quedan, si hace falta un límite por post (y cuál) y si se sigue con React Native + Skia.

#### Prueba rápida: qué consume (antes de la cuarta prueba)
Objetivo: saber, con unos 30 minutos de medición, qué se lleva el tiempo de cada cuadro con las partes de "Menos trabajo en el hilo de UI", antes de correr la cuarta prueba completa (unas 4 horas, con los barridos). No aprueba ni desaprueba nada: da un veredicto y dice qué conviene hacer o medir después.
- **Alcance:** en la misma rama (`spike/mobile-skia`), con la app de la cuarta prueba. Una fase nueva del corredor (`node tools/t3/run3.mjs p4q`) corre todo en orden y guarda en `results/t4q`. Las condiciones de la cuarta prueba (sin cable y con la batería por encima del 80 %); entra en una sola carga (unas 15 corridas, un 5 % de batería).
- **Antes de medir** (cambios chicos en la app y en las herramientas):
  1. **El tiempo de la GPU en el camino de C++**, con y sin el hilo propio: consultas `GL_TIME_ELAPSED_EXT` alrededor del dibujo de cada cuadro (como en la tercera prueba), con mediana y p95 en el resultado de cada corrida. Hoy no se mide.
  2. **`tiny` (1/16 de los píxeles) también en el camino de C++.** Hoy existe solo en el del worklet.
  3. **El resumen de la traza, para todos los hilos** (`tools/t3/atrace.py`): las secciones `sn.*` de cualquier hilo (hoy, solo las del hilo de UI), el tiempo en CPU de cada hilo de la app (UI, `sn.render`, los de armado, RenderThread y Hermes), en qué núcleos corrió cada uno (grandes o chicos) y a qué frecuencia, y las pausas de la recolección de basura de Hermes.
  4. Que la fase grabe sola las dos trazas del paso 3, de 10 s cada una, con `sched`, `freq`, `gfx`, `view`, las marcas de la app y FrameTimeline.
- **Pasos** (30 s por corrida, como siempre):
  0. **Verificación** (`p4check`): la cuenta en C++ da lo mismo que `animOut()` y reordenar no cambia la imagen. Si falla, se para: los números no valdrían.
  1. **¿Cuánto bajó cada cosa?** `base4` (la mejor combinación de la tercera prueba), `inc` (los vértices en C++, solo lo que cambia) y `all4` (todas las partes), en Toda extrema a 60 Hz y en Mezclada a 120 Hz, los dos casos más lejos del criterio. 6 corridas.
  2. **¿Qué parte del cuadro?** Toda extrema a 60 Hz con `all4`, sacando una cosa por vez: `tiny`, sin el Fondo (`nofondo`), sin los posts (`noposts`), las animaciones por tiempo quietas (`frozen`: con `inc`, no se recalcula nada que dependa del tiempo) y sin la transformación del Fondo (`nomorph`). 5 corridas. La que vuelve a la frecuencia de la pantalla señala lo que consume.
  3. **Trazas:** Toda extrema a 60 Hz y Mezclada a 120 Hz, con `all4`.
- **Se mide** en cada corrida: fps y cuadros perdidos **de la pantalla** (SurfaceFlinger: con el hilo propio, lo que cuenta la app puede no ser lo que se ve); el tiempo de cada paso (`sn.vertices+tandas`, `sn.dibujar`, `sn.subir` y `sn.swap`) en el hilo donde corre; la GPU por cuadro; llamadas, capas y vértices por cuadro; memoria y temperatura.
- **Cómo leerlo** (el presupuesto es 16,7 ms por cuadro a 60 Hz y 8,3 ms a 120 Hz):

  | Si… | Lo que consume es… | Qué sigue |
  |---|---|---|
  | La pantalla y la app no dan lo mismo | (un error de la medición) | Usar lo de la pantalla. |
  | La GPU pasa del presupuesto y con `tiny` vuelve a la frecuencia | El área pintada | Retomar lo desenfocado a baja resolución (sobre todo el Fondo) y las mallas. |
  | La GPU pasa del presupuesto y `tiny` no alcanza | Llamadas, vértices o capas en la GPU | Mirar `sn.llamadas` y `sn.capas`; capturar un cuadro con Snapdragon Profiler. |
  | La GPU tiene tiempo libre y `sn.vertices+tandas` pasa del presupuesto | La cuenta de los vértices, en la CPU | Si `frozen` lo arregla, son las animaciones. Muestrear con simpleperf qué función. |
  | La GPU tiene tiempo libre y `sn.dibujar` es lo más largo | El trabajo de Skia en la CPU por cada llamada | Menos llamadas (más cajas por llamada). |
  | `sn.swap` es largo con la GPU libre | La espera de buffers del compositor, no trabajo | Ver en FrameTimeline si los cuadros llegan tarde; si no, no es el problema. |
  | Los hilos del cuadro (`sn.render` o el de UI) corren en núcleos chicos o a baja frecuencia | Cómo reparte el sistema los núcleos, no el código | Pedir núcleos grandes con ADPF (`PerformanceHintManager`) y revisar prioridades. |
  | Los hilos de armado ocupan los núcleos grandes cuando se pierden cuadros | El armado, que compite con el cuadro | Bajarles la prioridad o dejarlos en los núcleos chicos. |
  | Con el hilo propio, el de UI sigue pasando del presupuesto | Las vistas de Android o el JS (la lista, los eventos del scroll) | Mirar sus secciones en la traza. |
  | Sin los posts o sin el Fondo vuelve a la frecuencia | Los posts o el Fondo (con `nomorph`: la transformación del Fondo) | Atacar esa parte primero. |
  | Las frecuencias bajan durante la corrida | La temperatura | Repetir en frío; no es del código. |
  | Hay pausas de Hermes en los cuadros perdidos | Memoria que se pide en JS en cada cuadro | Buscar qué se crea por cuadro. |
- **Lo que no hace:** barridos, Varios a la vez, los Ejemplos y el desfase entre lo dibujado y las vistas. Eso queda para la cuarta prueba.
- **Entregable:** una sección corta en `docs/spike-mobile-skia.md` ("Prueba rápida"), con una tabla por paso, el veredicto (qué consume más y los números que lo muestran) y qué conviene después: cambiar algo antes de la cuarta prueba o correrla como está.

#### Quinta prueba: lo que no son tandas (hecha)
- **Resultado** (11 y 12 de diciembre de 2026, Moto g84; detalle en `docs/spike-mobile-skia.md`): las llamadas que no son tandas sí son lo grande. Con todas apagadas, Toda extrema y Varios llegan a 59,9 fps sin el hilo propio (antes, 47,2 y 45,3). Lo que más cuesta son los recortes con forma, en la CPU: las tandas que se dibujan con un recorte con antialias puesto (sin ellos, +8,5 fps y de 4 a 8 ms menos de CPU por cuadro). Después vienen las capas, en la GPU: dibujan en otra superficie 41 veces por cuadro, y sin ellas la GPU baja 4,2 ms. Las máscaras, el tono y el desenfoque en vivo casi no cambian nada. Lo que sigue está en "Recortes con máscara y capas antes del cuadro" y "Sexta prueba de rendimiento".

Objetivo: saber cuánto cuesta, en la CPU y en la GPU, cada llamada a Skia que no es una tanda de `drawVertices`, antes de elegir qué optimizar. No aprueba ni desaprueba nada.
- **Por qué:** desglosadas por cuadro, las trazas de la prueba rápida (Toda extrema a 60 Hz, con el hilo propio) muestran que el hilo de render pasa unos 19 ms trabajando y 8 esperando (6,4 ms un búfer libre y 1,4 ms a la GPU). De ese trabajo, el cálculo de los vértices sería unos 2,3 ms (lo que mide `inc` sin el hilo propio). El resto es Skia y el driver: anotar las tandas (5,9 ms), mandar a la GPU (2,6 ms), subir al atlas (1,4 ms) y unos 6,6 ms de llamadas que no son tandas, estimados por resta y sin medir:
  - capas (`saveLayer`);
  - recortes con forma (`clipPath` y `clipRRect` con antialias), en los posts y en el Fondo;
  - recortes con las letras (`clipShader` y la máscara `DstIn`);
  - cajas con cambio de tono (una llamada con un filtro de color);
  - el desenfoque en vivo de la transformación del Fondo.

  Las capas y la página en vivo, además, dibujan en otra superficie en medio del cuadro. En una GPU por mosaicos como la Adreno, eso obliga a guardar en memoria lo pintado hasta ahí y volver a cargarlo, un costo que cae en la GPU y que hoy se suma al tiempo del cuadro sin separarse.
- **Alcance:** en la misma rama (`spike/mobile-skia`), con la app de la cuarta prueba, sobre `inc` (la mejor variante), sin y con el hilo propio. Una fase nueva del corredor (`node tools/t3/run3.mjs p5`) corre todo en orden y guarda en `results/t5`, con las tablas en `resumen-5.md`.
- **Antes de medir** (cambios chicos en la app y en las herramientas):
  1. **Cada tipo de llamada, contado y cronometrado** (`SpikeFeed.h`): capas, recortes, máscaras, tono, desenfoque en vivo, baja resolución, recortes del Fondo y mandar las otras páginas. Por cuadro: cuántas veces y cuántos ms, sin las tandas que se dibujan adentro; cada uno con su marca en la traza (`sn.capa`, `sn.recorte`…). También se cuentan las veces que se dibuja en otra superficie en medio del cuadro. Sin el hilo propio el cuadro se graba en un SkPicture y se ejecuta después, así que los ms por tipo solo valen con el hilo propio (salvo el desenfoque en vivo, que dibuja en el momento).
  2. **Un interruptor por tipo** (`dbg`): `nolayers` (lo de adentro sin capa, pierde la opacidad del contenedor), `noclip` (sin recortes con forma), `nomask` (sin recortes con las letras), `nohue` (sin el filtro de tono: la caja va en su tanda) y `nosoft` (sin desenfoque en vivo: se aproxima con las cajas del atlas). Apagado, ninguno corta la tanda. La imagen queda mal: son solo para medir.
  3. **`tools/t3/estados.py`:** para cada hilo de la app y cada sección de la traza, cuánto tiempo pasa trabajando, listo (sin núcleo), durmiendo o bloqueado, y quién lo despierta (un hilo binder: el aviso de un búfer libre; un kworker: la señal de la GPU).
  - Las marcas propias de Skia (sus pasadas de render) no se pueden ver: la Skia precompilada de React Native Skia viene sin ellas.
- **Pasos** (30 s por corrida, a 60 Hz):
  0. **Verificación** (la cuenta en C++ y el reordenamiento, porque se tocó `SpikeFeed.h`). Si falla, se para.
  1. **Qué hay en cada cuadro:** Toda extrema, Varios y Mezclada, sin y con el hilo propio. 6 corridas.
  2. **Apagando uno por vez y todos juntos:** Toda extrema y Varios, sin y con el hilo propio. 24 corridas.
  3. **Dos trazas** de Toda extrema, con y sin el hilo propio. La de sin el hilo propio dice además si `renderToCanvas` está trabajando o esperando a la GPU, que hoy solo se sabe con el hilo propio.
- **Condiciones:** las de "Medición y diagnóstico", salvo la batería: a pedido del usuario, corre con cualquier carga y con el cargador conectado; solo espera si la batería baja del 12 % sin cargar. Con el cargador, la espera a la temperatura de reposo es de 2 minutos como mucho. La batería y el cable de cada corrida quedan en el resumen. Unas 33 corridas, de 2 a 3 horas.
- **Cómo leerlo:**

  | Si… | Entonces… |
  |---|---|
  | Un tipo suma muchos ms por cuadro con el hilo propio | Lo cuesta la CPU: es el primero a cambiar. |
  | Apagarlo baja la GPU bastante más que sus ms de CPU | Lo que cuesta es la otra superficie o la máscara, en la GPU. |
  | Apagarlo no cambia los fps ni la GPU | No es el problema: queda como está. |
  | Todos apagados casi no cambia los fps | Las llamadas que no son tandas no son lo grande: seguir por las tandas (`SkMesh` con un shader propio, o dibujar el atlas con OpenGL propio). |
- **Arreglos posibles** según el resultado (no se hacen en esta prueba): capas, opacidad por vértice cuando lo de adentro no se superpone, o el contenedor con lo de adentro en el atlas mientras está quieto; recortes, el recorte con shader (`shader`, de la tercera prueba, que en esas feeds no cambió nada porque había pocos contenedores); desenfoque en vivo, pasos intermedios ya desenfocados en el atlas; tono, en el color de los vértices o en el shader, sin salir de la tanda.
- **Entregable:** una sección en `docs/spike-mobile-skia.md` ("Quinta prueba"), con qué hay en cada cuadro, cuánto cambia apagar cada tipo y qué conviene cambiar primero.

#### Recortes con máscara y capas antes del cuadro (diseño; se valida con la sexta prueba)
Se suma a lo anterior. La quinta prueba mostró que, con `inc`, lo que le falta a Toda extrema y a Varios para llegar a 60 fps son dos tipos de excepciones:
- **Los recortes con forma cuestan en la CPU.** Con un recorte geométrico con antialias puesto, cada tanda de adentro le cuesta trabajo a Skia. Sin ellos, la CPU del cuadro baja de 4 a 8 ms, aunque la llamada de recorte en sí lleva 0,2–0,3 ms.
- **Las capas cuestan en la GPU.** Cada una dibuja en otra superficie en medio del cuadro, y en una GPU por mosaicos como la Adreno eso obliga a guardar en memoria lo pintado hasta ahí y volver a cargarlo. Sin ellas, la GPU baja 4,2 ms y el p95 pasa de 25,8 a 14,5 ms.

Hacen falta los dos cambios: con uno solo, la otra mitad sigue por encima del presupuesto. Hoy son cuatro operaciones del programa de un post (`atlas.js`):
- `CLIP_RRECT`: la tarjeta del post recorta todo lo que tiene dentro. Es un rectángulo redondeado, girado con la inclinación del marco.
- `CLIP_PATH`: un contenedor recorta con su forma lo de adentro que se mueve distinto que él.
- `LAYER_PLAIN` y `MASK`: un campo de texto recorta lo de adentro con sus letras, con una capa y la máscara de las letras encima (`DstIn`). Unas 13 de las 36 capas por cuadro de Toda extrema son de estas.
- `LAYER`: un contenedor con `blink` que tiene adentro algo que se mueve distinto, con una capa para aplicar su opacidad al grupo armado (ver "Excepciones" en "Render por atlas").

##### Recortes con la máscara del atlas
- **Todos los recortes de lo de adentro, con la máscara** (opción `mclip`). La forma o las letras del contenedor ya están dibujadas en el atlas como una caja de un canal. Se usan como recorte con `clipShader`, como hace hoy `MCLIP_BEGIN` (la opción `shader` de la tercera prueba). Para Skia, el recorte pasa a ser leer una textura más en la GPU: no queda una figura que resolver en la CPU para cada tanda.
  - **Sin las condiciones de la tercera prueba:** vale también con capa (`blink`), dentro de otra capa y cuando lo de adentro a su vez recorta. Los recortes anidados se intersectan: lo hace la pila de recortes de Skia.
  - **Las letras dejan de usar capa:** `LAYER_PLAIN` y `MASK` se reemplazan por el recorte con la máscara de las letras.
  - **Los bordes** salen de la máscara a la densidad de la caja del contenedor, la misma con la que se dibuja el contenedor, así que el recorte coincide con él. Contra el recorte geométrico puede cambiar el antialias del borde (ver la verificación de la sexta prueba).
  - **Memoria:** una caja de un canal más por cada contenedor que recorta (las de las letras ya existen).
  - Si algún caso no se puede hacer así, queda como hoy y se cuenta, con el motivo.
- **La tarjeta del post, con un shader** (opción `cardsh`). Girado con la inclinación del marco, el rectángulo redondeado deja de estar alineado con la pantalla, y es probable que Skia lo resuelva como una figura cualquiera. En su lugar va `clipShader` con un `SkRuntimeEffect` en C++, sin pasar por el SkSL de React Native Skia. El shader calcula la cobertura del rectángulo redondeado en las coordenadas del post: la distancia al borde, con un antialias de 1 px que llega como uniforme (1 dividido por los px por unidad). No usa memoria del atlas. Se mide aparte, para saber cuánto pesaba.
- **Los recortes del Fondo** (`recorteFondo`) quedan como están: en estas feeds casi no hay.
- **Lo que no cambia:** una llamada de dibujo tiene un solo recorte, así que la tanda se sigue cortando al empezar y al terminar cada uno. Lo que se espera bajar es el trabajo de Skia en cada tanda, no la cantidad de llamadas.
- **Si las tandas recortadas siguen caras:** lo siguiente es el recorte dentro de la tanda. Cada vértice lleva una segunda coordenada de textura en la máscara y el shader multiplica por ella, sin cambiar de recorte. Hace falta `SkMesh`, porque `drawVertices` tiene una sola coordenada de textura. *Queda para después de la sexta prueba.*

##### Capas: opacidad por vértice o armadas antes del cuadro
Con los recortes con máscara, las capas quedan solo para `blink` en un contenedor con algo adentro que se mueve distinto. Se resuelven de dos maneras (opción `prelayer`):
- **Opacidad por vértice, cuando nada se superpone.** Si ninguna pieza de adentro pisa a otra, multiplicar la opacidad del contenedor en el color de cada caja da lo mismo que aplicarla al grupo armado.
  - **Solo vale para los grupos**, que no se ven. Un contenedor con cuerpo (figura, textura, imagen o texto) nunca cumple: lo de adentro siempre queda encima de su cuerpo.
  - **En cada cuadro** se comparan los rectángulos en pantalla de las cajas del grupo, los mismos que usa `reord`. Si ningún par se toca, no hay capa y la opacidad va por vértice.
  - **Si no**, se usa lo siguiente: cuando se tocan, cuando son más de 64 cajas o cuando hay adentro otra capa, un filtro de tono o un desenfoque en vivo.
  - Pasar de una manera a la otra entre cuadros no se nota: las dos dan la misma imagen.
- **Las demás, armadas antes del cuadro.** Lo de una capa no depende de lo que tiene debajo (empieza transparente), así que se puede dibujar antes. Al empezar cada cuadro, todas las capas que van a hacer falta se dibujan en una **página de capas**: RGBA de 2048 × 2048, reservada una vez y reusada en cada cuadro. Van en una sola pasada, junto con la página en vivo del desenfoque. Después, en el cuadro, cada capa es una caja más de esa página, con la opacidad del contenedor por vértice. Así el cuadro dibuja en una sola superficie aparte, antes de empezar, en lugar de una por capa en medio.
  - **Da la misma imagen que la capa de hoy.** El rectángulo de la capa en pantalla (el de `saveLayer`), redondeado hacia afuera a píxeles enteros, se dibuja en la página con la matriz de la pantalla corrida un número entero de píxeles. Después se pinta en el mismo lugar de la pantalla, sin escalar y con muestreo `nearest`. La diferencia es de 1 nivel como mucho, por redondeo, o de 2 con capas anidadas, porque se suman los redondeos de la opacidad por vértice. Se acepta: no se nota, y llevar la opacidad al pincel costaría una llamada de dibujo más por capa.
  - **Lo de adentro** se dibuja como hoy dentro de la capa, con los recortes con máscara. Una capa dentro de otra se arma primero, y la de afuera la usa como caja.
  - **Lugar en la página:** por filas, de la capa más alta a la más baja, con 2 px entre capas. Las que no entran se dibujan con `saveLayer`, como hoy, y se cuentan.
  - **Sin subidas:** la página la escribe la GPU en el mismo cuadro, antes de leerla. No hay subida desde la CPU ni el problema de escribir en una página que la GPU todavía lee (ver la tercera prueba).
  - Funciona igual sin el hilo propio y con él.
- **Lo que se descartó:** guardar en el atlas el contenedor con lo de adentro mientras está quieto. En la feed casi nunca serviría: al deslizar, lo animado por scroll cambia en cada cuadro, y lo animado por tiempo no se queda quieto nunca.

##### Se cuenta
Además de lo de la quinta prueba, en el resultado de cada corrida, en el panel y en la traza:
- **Recortes, por tipo:** la tarjeta (geométrica o con shader), la forma de un contenedor (geométrica o con máscara), las letras (con capa o con máscara) y el Fondo. También los que quedaron como antes, con el motivo.
- **Lo que cuestan las tandas según el recorte que tienen puesto:** los ms de `sn.dibujar` por cuadro, separados por tipo de recorte y sin recorte. Valen con el hilo propio; sin él, miden lo que tarda grabar.
- **Capas, por cómo terminaron:** por vértice, armadas antes del cuadro o con `saveLayer`, y por qué (no entró en la página, u otro motivo). También el área usada de la página de capas y los ms de la pasada de antes del cuadro.
- **Otras superficies por cuadro**, como en la quinta prueba. La pasada de antes del cuadro cuenta como una.

#### Sexta prueba de rendimiento (hecha: no aprobó)
- **Resultado** (12 y 13 de diciembre de 2026, Moto g84; detalle en `docs/spike-mobile-skia.md`): no aprueba. Con los tres cambios juntos, Toda extrema llega a 46,6 fps sin el hilo propio (22,3 % de cuadros perdidos) y Varios a 48,7; Mezclada y los Ejemplos siguen en 59,8. La verificación de la imagen aprueba. `prelayer` es lo que más rinde: la GPU baja 5,3 ms en Toda extrema (el p95, de 26,2 a 12,4 ms) y da +8 fps. `mclip` da +8,1 fps y baja la CPU 2,9 ms. `cardsh` sube la GPU de 5,2 a 6,4 ms en todas las corridas. Ahora limita la GPU: el hilo de UI pasa unos 7,5 ms por cuadro esperándola. `mclip` y `prelayer` juntas, sin `cardsh`, no se midieron. Lo que sigue está en "Renderer propio para el cuadro" y "Séptima prueba de rendimiento".

Lo que se pidió. Objetivo: saber si los recortes con máscara y las capas antes del cuadro llevan Toda extrema y Varios a 60 fps, y cuánto aporta cada cambio.
- **Alcance:** en la misma rama (`spike/mobile-skia`), con la app de la quinta prueba, sobre `inc`, sin y con el hilo propio. Cada cambio va con su opción (`mclip`, `cardsh` y `prelayer`); los interruptores de la quinta prueba (`dbg`) se mantienen. Una fase nueva del corredor (`node tools/t3/run3.mjs p6`) corre todo en orden y guarda en `results/t6`, con las tablas en `resumen-6.md`.
- **Pasos** (30 s por corrida, a 60 Hz):
  0. **Verificación.** La cuenta en C++ y el reordenamiento, como siempre, y además que la imagen no cambie: la misma pantalla (mismos tiempo y scroll) con y sin cada opción. Se hace en Mezclada, Toda extrema y Varios, en tres lugares de cada una, sin y con el hilo propio, como la prueba del reordenamiento.
     - Con `prelayer` y `mclip` juntos, que es como se va a usar, ningún píxel difiere en más de 1 nivel, salvo en las capas anidadas, donde se aceptan 2: la opacidad por vértice se redondea a 8 bits en cada capa, y con dos capas los redondeos se suman.
     - Con `prelayer` sin `mclip`, vale el criterio de `mclip` y `cardsh` (el de abajo): lo de adentro de la capa conserva el recorte geométrico, y su antialias cae distinto en la página de capas, que está corrida un número entero de píxeles.
     - Con `mclip` y `cardsh` puede cambiar el antialias de los bordes: como mucho el 0,5 % de los píxeles con más de 8 niveles de diferencia.
     - Las dos imágenes y su diferencia quedan en `results/t6`, para mirarlas.
     - Si falla, se para.
  1. **Cada cambio:** Toda extrema y Varios, sin y con el hilo propio, con `inc`, `inc` + `mclip`, `inc` + `cardsh`, `inc` + `prelayer` y los tres juntos. 20 corridas.
  2. **Que no empeore lo que ya anda:** los Ejemplos y Mezclada, sin el hilo propio, con `inc` y con los tres. 4 corridas.
  3. **Dos trazas** de Toda extrema con los tres, sin y con el hilo propio, resumidas con `estados.py`.
  4. **Barridos** (elementos chicos, grandes y varios en pantalla) con los tres y sin el hilo propio, solo si Toda extrema llega a 60 fps con menos del 5 % de cuadros perdidos. Si no, se saltean.
- **Se mide:** lo de la quinta prueba más lo de "Se cuenta" (arriba). En Varios, en la corrida de los tres sin el hilo propio, los fps de la pantalla también con FrameTimeline, para saber si la consulta de cada 0,3 s pierde cuadros: en la quinta prueba, en Varios, la pantalla contaba menos que la app.
- **Condiciones:** las de la quinta prueba: con el cargador conectado, con cualquier batería y con una espera a la temperatura de reposo de 2 minutos como mucho. Son unas 27 corridas, de 1,5 a 2 horas sin los barridos.
- **Aprueba** con el criterio de siempre a 60 Hz (Mezclada y Toda extrema a 60 fps, con menos del 5 % de cuadros perdidos) y con la verificación de la imagen. No se mide 120 Hz.
- **Cómo leerlo:**

  | Si… | Entonces… |
  |---|---|
  | Con `mclip`, la CPU del cuadro baja casi tanto como con `noclip` (de 4 a 8 ms) | Lo caro era resolver el recorte geométrico: `mclip` se queda. |
  | Con `mclip`, la CPU baja poco y las tandas con un recorte con máscara siguen costando mucho más que las de sin recorte | Lo caro es dibujar con cualquier recorte puesto: lo siguiente es el recorte dentro de la tanda, con `SkMesh`. |
  | `cardsh` baja la CPU | El recorte de la tarjeta inclinada pesaba: se queda. Si no cambia nada, queda el geométrico. |
  | Con `prelayer`, la GPU baja casi tanto como con `nolayers` (unos 4 ms en Toda extrema, y el p95) | Lo caro eran los cambios de superficie: `prelayer` se queda. |
  | Con `prelayer`, la GPU no baja, y la pasada de antes del cuadro cuesta lo mismo que las capas | Lo caro es pintar dos veces lo de adentro, no cambiar de superficie. Opciones: más capas por vértice, aceptando una diferencia donde lo de adentro se superpone, o contar las capas en el costo del post. Lo decide el modo Claude. |
  | Muchas capas quedan con `saveLayer` porque no entran | Una página de capas más grande, o una segunda. |
  | Los tres juntos llegan a 60 fps en Toda extrema | Barridos; con ellos se deciden la tecnología y el límite por post. Varios se anota aunque no llegue. |
  | Los tres juntos no llegan | Leer lo que queda (CPU o GPU) con la tabla de "Prueba rápida: qué consume". |
- **Entregable:** una sección nueva en `docs/spike-mobile-skia.md` ("Sexta prueba") con los números de cada cambio y de los tres juntos, cuántos recortes y capas quedaron como antes y por qué, los nuevos límites si hubo barridos y una recomendación: si la tecnología queda decidida (React Native + Skia con el atlas) y si hace falta un límite por post, y cuál.

#### Renderer propio para el cuadro (diseño; se valida con la séptima prueba)
Reemplaza al cuadro de Skia en C++ de "Menos trabajo en el hilo de UI" y "Recortes con máscara y capas antes del cuadro". El render por atlas y su armado siguen. La sexta prueba dejó Toda extrema en 46,6 fps a 60 Hz, y el objetivo es 120 Hz (8,3 ms por cuadro): hoy el hilo de UI trabaja unos 13 ms por cuadro y la GPU tarda 15,5. Lo que queda por bajar choca con lo que Skia deja hacer en una llamada de dibujo:
- **`drawVertices` lee una sola página y lleva un solo lugar de textura por vértice.** Cada cambio de página, cada recorte y cada caja a color con `rainbow` cortan la tanda. En Toda extrema son unas 100 llamadas por cuadro, con unos 47 recortes con máscara (que cortan al empezar y al terminar) y unas 16 llamadas sueltas con filtro de tono.
- **En cada cuadro se copian todos los vértices en pantalla**, también los quietos (`inc` ahorra las cuentas, no la copia), y cada tanda crea un objeto de vértices nuevo que se sube entero a la GPU.
- **Skia decide las pasadas y los cambios de superficie.** No deja componer una capa sin salir del mosaico de la GPU.
- **Sin el hilo propio, el cuadro pasa dos veces por la CPU** (grabar y reproducir).

**Qué se decidió:** el cuadro de la feed lo dibuja un renderer propio, con **Vulkan en Android y Metal en iOS**, para tener el control de las pasadas, la memoria y la sincronización. Se descartaron:
- **WebGPU**, que daría un solo renderer para las dos plataformas (y para la web): cuesta un poco más de CPU por llamada y no tiene subpasadas ni lectura del píxel ya pintado, que hacen falta para las capas (abajo).
- **OpenGL ES**: más fácil, pero gasta más CPU por llamada, el control de las pasadas depende de pistas al driver y en iOS está obsoleto.

**Qué sigue igual:** React Native para la app (vistas, navegación y toques) y Skia para dibujar las cajas del atlas en la CPU, al armar. También el render por atlas, el armado en hilos de fondo, el borrador, la subida de a partes, las mallas ajustadas, no mandar lo que queda fuera de la pantalla, no pintar el Fondo bajo la zona opaca de la tarjeta (*26 de diciembre: hoy no corre, porque quedó atado a `vdepth`; ver "Pintar menos en los posts: mallas justas, lo tapado y el desvanecido"*), las cuentas solo de lo que cambia (`inc`), los recortes con la máscara del atlas y la opacidad por vértice de las capas cuando lo de adentro no se toca.

**Superficie e hilo propios:** una `SurfaceView` en Android y una `CAMetalLayer` en iOS, con un hilo de render al ritmo de la pantalla (`Choreographer` o `CADisplayLink`), como el hilo propio de la cuarta prueba. Las páginas del atlas viven en ese hilo y la subida se hace ahí. Pide 120 Hz (ver "Cliente: 120 Hz"). El lienzo de React Native Skia deja de usarse para la feed: es un `TextureView`, que Android vuelve a copiar en la ventana en cada cuadro.

**Lo de las pruebas anteriores que se va:** `cardsh` (sube la GPU), `pages4` y `reord` (los reemplaza el arreglo de texturas) y la página de capas de `prelayer` (la reemplazan las capas en el mosaico).

##### CPU: una tanda por cuadro
1. **Arreglo de texturas.** Las páginas del atlas pasan a ser capas de un arreglo de texturas (uno para las de un canal y otro para las de color), y la página es un dato de cada caja. Todo va en una sola tanda, en orden de pintado: dentro de una llamada el orden se respeta, así que cambiar de página deja de cortar. La cantidad de capas y su tamaño salen de los límites del dispositivo (*pendiente: medirlos en el Moto g84*).
2. **Los vértices se suben una sola vez.** Los de cada caja (con su malla), relativos a su caja y con el número de su nodo, se suben a la GPU al instalar el programa del post, en un rango propio del post. En cada cuadro solo viajan los datos de los nodos que cambiaron (matriz, opacidad y tono, los mismos de `inc`) y el corrimiento de cada post, y el shader de vértices arma las esquinas. Ya no se copian vértices ni se crea un objeto por tanda.
3. **La máscara dentro de la tanda.** Cada vértice de lo que está recortado lleva su lugar en la máscara de su contenedor, hasta 3 niveles, calculado en el shader de vértices con las matrices del contenedor y del hijo. El shader de píxeles multiplica por las máscaras: el recorte deja de cortar la tanda. La tarjeta del post recorta igual, con la distancia al rectángulo redondeado calculada en el mismo shader (con `cardsh`, en Skia, eso subía la GPU: se mide que acá no).
4. **El tono, en el shader.** `rainbow` en una caja a color se aplica en el shader con la matriz de `hue-rotate()`, que viaja con el nodo. No quedan llamadas sueltas con un filtro de color.
5. **`inc` también para el Fondo.** Sus elementos se recalculan solo si cambian: los animados por tiempo en cada cuadro, y la transformación solo cuando cambia el scroll. Hoy se recalculan todos en cada cuadro.

##### GPU: pintar menos y no salir del mosaico
6. **Las capas de `blink`, en el mosaico.** Un contenedor con `blink` que tiene adentro algo que se mueve distinto se arma en una superficie auxiliar que vive en la memoria del mosaico, y se mezcla con su opacidad ahí mismo, sin guardar ni volver a cargar lo pintado: subpasadas con *input attachments* en Vulkan y lectura del píxel ya pintado (mezcla programable) en Metal. Las capas anidadas se arman cada una sobre la de afuera. La opacidad por vértice, cuando nada de adentro se toca, sigue igual. *Pendiente: cuántas capas por cuadro entran así (las subpasadas se fijan al crear la pasada) y qué se hace con las que no.*
7. **No pintar lo tapado.** Lo opaco (las zonas opacas de los elementos y del marco, las que ya usa `occl`) se dibuja primero, de adelante hacia atrás, escribiendo profundidad. Lo demás se dibuja después con la prueba de profundidad, así la GPU descarta lo que queda debajo antes de pintarlo. Generaliza `occl`, y rinde en la medida en que haya partes opacas.
8. **Lo desenfocado, a baja resolución.** Retoma "Lo desenfocado, a baja resolución" de "Pintar menos y armar sin tirones", que en las pruebas solo se hizo para los tramos de los posts y nunca para el Fondo. Cada tramo seguido de figuras desenfocadas, sin nada nítido en el medio (el Fondo casi entero y los tramos de los posts), se pinta a ¼ del ancho y del alto de la pantalla, en una pasada antes de la principal, y en la pasada principal se agranda en un solo paso con filtrado bilineal, como una caja más. No se nota: las figuras desenfocadas ya se guardan en el atlas con menos resolución que la pantalla y hoy se agrandan una por una. En la prueba rápida, unas tres cuartas partes de la GPU de Toda extrema dependían de los píxeles pintados, y el Fondo solo se llevaba de un tercio a la mitad.
9. **El desenfoque de la transformación del Fondo, en el shader.** Hoy, mientras el centro de la pantalla pasa de un post al siguiente, cada figura desenfocada que cambia de forma se redibuja y se desenfoca en cada cuadro en la página en vivo. En su lugar, las formas que tienen una fórmula cerrada para el desenfoque gaussiano, o una aproximación conocida (óvalos y rectángulos), se desenfocan en el shader al pintarlas. Las demás (los polígonos) usan pasos intermedios ya desenfocados en el atlas, mezclando en el shader los dos más cercanos (ver "La transformación del Fondo, en vivo" en "Render por atlas"). Ya no hay página en vivo.
10. **Texturas comprimidas (a medir).** Las páginas a color con ASTC (o ETC2 donde no haya ASTC). La GPU las descomprime sola al leerlas: se lee menos memoria por píxel y entran más posts en el tope. Los costos: comprimir al armar (en los hilos de armado), la pérdida de calidad (bloques o colores corridos en bordes finos y degradados; los textos probablemente no se comprimen), las cajas y las tiras alineadas a bloques de 4 × 4, y que no se puede dibujar sobre ellas (las superficies de baja resolución y las auxiliares quedan sin comprimir). Se adopta solo si la séptima prueba muestra que la calidad no cambia de forma visible y que el armado no se alarga demasiado. *Pendiente: qué páginas y qué formato.*

Los shaders se escriben a mano y son simples (leer la página, aplicar máscaras, tono y color, y mezclar). Lo que baja la GPU son los puntos 6 a 9, no ajustar los shaders. *La séptima prueba mostró lo contrario: en el Adreno 619, el shader de píxeles se lleva unos 13 de los 20,7 ms de la pasada principal de Toda extrema. Ver "Prueba rápida: por qué cuesta la GPU del renderer propio".*

#### Séptima prueba de rendimiento (hecha: no aprobó)
- **Resultado** (14 de diciembre de 2026, Moto g84; detalle en `docs/spike-mobile-skia.md`): no aprueba. A 120 Hz, con todas las partes juntas, Mezclada llega a 66,1 fps (44,9 % perdidos) y Toda extrema a 25,4. La verificación de la imagen aprueba, sin las texturas comprimidas, que se ven distintas. La CPU bajó como se buscaba (el hilo de render trabaja unos 2 ms por cuadro, contra 12 a 14 con Skia), pero la GPU tarda más del doble que con Skia: en Toda extrema, 24,3 ms contra 10,5. Lo que pesa es el shader de píxeles: con uno plano, la pasada principal baja de 20,7 a 7,8 ms. Las partes de la GPU no alcanzan: `vlow` baja de 0,6 a 1,2 ms; `vdepth` y `vsoft` la suben; `vtile` la sube unos 13 ms; `vastc` no la cambia, solo ahorra memoria (129 → 32 MB). Aun con un shader de píxeles gratis, Toda extrema no entra en los 8,3 ms de 120 Hz. Skia con `inc`, `mclip` y `prelayer` (sin `cardsh`), medida por primera vez, da 55,6 fps en Toda extrema a 60 Hz. En los barridos con todas juntas entra la mitad de elementos que con Skia en la cuarta prueba (a 60 fps, de 28 a 30 chicos o de 19 a 20 grandes). La recomendación es no adoptar el renderer propio tal como está, ni las texturas comprimidas, y sacar el límite por post de Skia a 60 Hz. Lo que sigue lo decide el modo Claude.

Lo que se pidió. Objetivo: saber si el renderer propio lleva Mezclada y Toda extrema a 120 fps en el Moto g84, y cuánto aporta cada parte.
- **Alcance:** en la misma rama (`spike/mobile-skia`), solo en Android, con Vulkan; Metal se hace con la app. El renderer propio usa el mismo programa de cada post (`atlas.js`) y el mismo armado; el cuadro de Skia en C++ queda para comparar. La base es la superficie y el hilo propios con los puntos 1 a 5 de "Renderer propio para el cuadro"; los puntos 6 a 10 van cada uno con su opción. Sin el punto 6, las capas se arman en una superficie aparte antes de la pasada principal, como `prelayer`.
- **Antes de medir:**
  - **La GPU por pasada**, con Snapdragon Profiler o APA y un build *profileable*. Nunca se midió, y sin eso no se sabe qué se lleva cada parte del tiempo de la GPU.
  - **El posible error de la página de capas:** las figuras sólidas leen el bloque blanco de la esquina de su página, y la página de capas de `prelayer` no lo tiene (la primera capa empieza ahí). Una figura sólida que cae en la tanda de una caja armada antes, o que empieza una tanda después de una, leería un píxel de la capa. Se verifica con un post que tenga una figura sólida justo después de un grupo con `blink` y, si pasa, se corrige en el cuadro de Skia antes de usarlo para comparar.
- **Pasos** (30 s por corrida):
  0. **Verificación.** La cuenta del shader de vértices da lo mismo que `animOut()` (con la tolerancia de siempre), y la imagen es la misma que la del cuadro de Skia (con `mclip` y `prelayer`), en los mismos tiempos y lugares que en la sexta prueba, con el criterio de los bordes: como mucho el 0,5 % de los píxeles con más de 8 niveles de diferencia. Lo desenfocado a baja resolución y el desenfoque de la transformación en el shader se comparan aparte: la diferencia media en las zonas desenfocadas, como mucho 2 niveles. Las imágenes quedan en `results/t7`, también al lado de la web, para mirarlas. Si falla, se para.
  1. **La línea de base:** el cuadro de Skia con `inc`, `mclip` y `prelayer`, sin `cardsh` (esa combinación no se midió), sin el hilo propio, a 60 y a 120 Hz, en Mezclada, Toda extrema y Varios.
  2. **La base del renderer propio**, a 60 y a 120 Hz, en las mismas feeds.
  3. **Cada parte de la GPU por separado**, sumada a la base: las capas en el mosaico, no pintar lo tapado, lo desenfocado a baja resolución, el desenfoque de la transformación en el shader y las texturas comprimidas. A 120 Hz, en Toda extrema y Varios.
  4. **Todas juntas**, a 60 y a 120 Hz, en los Ejemplos, Mezclada, Toda extrema y Varios.
  5. **Trazas y una captura de un cuadro por pasada** (GPU) con todas juntas, en Toda extrema a 120 Hz.
  6. **Barridos** con todas juntas (elementos chicos, grandes y varios en pantalla), a 60 y a 120 Hz.
- **Se mide:** lo de la sexta prueba (fps y cuadros perdidos de la pantalla, la GPU por cuadro con mediana y p95, la CPU de cada hilo, llamadas y pasadas por cuadro), más el tiempo de la GPU por pasada, el armado de un post (con y sin compresión) y la memoria del atlas (con y sin compresión).
- **Condiciones:** las de la sexta prueba.
- **Aprueba** si, en el Moto g84, a 120 Hz, Mezclada y Toda extrema van a 120 fps con menos del 5 % de cuadros perdidos, y la verificación de la imagen aprueba. Varios se anota aunque no llegue.
- **Cómo leerlo:**

  | Si… | Entonces… |
  |---|---|
  | Con la base, la CPU del hilo de render baja de 8,3 ms y la GPU no | Lo que queda es la GPU: mirar cuánto baja cada parte del paso 3 y qué pasada pesa más. |
  | Con la base, la CPU sigue pasando de 8,3 ms | Mirar en la traza qué se lleva el hilo de render (subida, armado del buffer de nodos, envío a la GPU). |
  | Una parte de la GPU no baja nada | No se usa, salvo que haga falta por otra razón. |
  | Las texturas comprimidas bajan la GPU pero se ven distintas o alargan mucho el armado | No se usan, o solo en las páginas que no se notan (las imágenes). |
  | Todas juntas llegan a 120 fps | Barridos; con ellos se decide la tecnología y el límite por post. |
- **Entregable:** una sección nueva en `docs/spike-mobile-skia.md` ("Séptima prueba") con los números de la línea de base, de la base, de cada parte y de todas juntas, el tiempo de la GPU por pasada, las capturas, los nuevos límites y una recomendación: si se adopta el renderer propio, qué partes quedan, si se usan las texturas comprimidas y si hace falta un límite por post (y cuál).

#### Prueba rápida: por qué cuesta la GPU del renderer propio (hecha)
- **Resultado** (14 de diciembre de 2026, Moto g84; detalle en `docs/spike-mobile-skia.md`): todo junto (la base con `vhue`, `vcardg` y `vlow`) deja la GPU en 24,3 ms en Toda extrema y en 23,3 en Varios, contra 10,8 y 9,7 de Skia: según "Cómo leerlo", se vuelve a Skia (`inc`, `mclip` y `prelayer`) a 60 Hz, con un límite por post. La verificación aprueba entera (117 comparaciones); `vhue`, `vcard` y `vcardg` no cambian la imagen. El área no lo explica: en los posts, el renderer propio pinta un 18 % más que Skia en Toda extrema y un 22 % más en Varios (lo de fuera de la tarjeta, el 16 y el 18 %), y en todo el cuadro, un 10 a 11 % más. Las cuentas por píxel tampoco: `vhue` no cambia la GPU (queda la forma *flat*; leer el tono del buffer de nodos cuesta 0,4 ms más), y `vcard` y `vcardg` bajan 2,2 ms en Toda extrema y 0,3 en Varios, y menos junto con `vhue`. Llegan a muy pocos píxeles: todas las tarjetas de estas feeds están inclinadas 1,5°, y las cajas de las capas, alineadas con la pantalla, no se pueden recortar como geometría. Los registros no se pudieron leer: el driver no tiene `VK_KHR_pipeline_executable_properties` y Snapdragon Profiler no está instalado. Por descarte, lo que más pesa es la ocupación del shader: lo caro es tener la tarjeta, las máscaras y las lecturas en la variante. Skia, con el cargador, da de 52,7 a 54,6 fps en Toda extrema a 60 Hz. Falta: los barridos con Skia a 60 Hz para fijar el límite por post.
- **Lo que se decidió después:** no volver a Skia por ahora ni limitar los elementos (el último recurso). Se sigue con el renderer propio, con "GPU del renderer propio: menos fragmentos y fragmentos más baratos" y la "Octava prueba de rendimiento".
Objetivo: antes de elegir entre el renderer propio y volver a Skia, saber por qué el renderer propio tarda en la GPU más del doble que Skia en Toda extrema (24,3 contra 10,5 ms a 60 Hz). Su shader de píxeles parece simple (leer el atlas y aplicar el color), pero se lleva unos 13 de los 20,7 ms de la pasada principal. Hay tres explicaciones, que no se excluyen, y cada paso mide una:
- **Pinta más área que Skia.** La tarjeta y las máscaras se aplican multiplicando la cobertura en el shader. Los píxeles de una caja que quedan fuera de la tarjeta, o donde la máscara vale 0, igual se rasterizan, corren todo el shader y se mezclan, transparentes. Skia recorta la tarjeta como geometría (`tarjetaGeo`), así que esos píxeles no existen. Se suman los márgenes de 4 desvíos de las cajas desenfocadas. Indicio: con el shader plano, la base tarda 12,3 ms, más que todo el cuadro de Skia (10,9). El renderer propio no cuenta el área que pinta, así que no se puede comparar.
- **El shader usa muchos registros.** En el Adreno, un shader con más números vivos deja entrar menos grupos de píxeles a la vez, y la espera de cada lectura de textura deja de quedar escondida. Indicios: con texturas comprimidas se leen 4 veces menos bytes y la GPU no cambia; en la calibración, el shader con todo costaba 6 veces lo que el plano, con los mismos píxeles.
- **Cuentas por píxel que se podrían hacer una vez por caja.** La matriz de tono (`hueMatCS`, unas 27 multiplicaciones y sumas) se arma en cada píxel, aunque es la misma para toda la caja. La distancia a la tarjeta (`cardCov`) se calcula en cada píxel de cada caja marcada, aunque la caja esté entera adentro y el resultado sea 1.

- **Alcance:** en la rama `spike/mobile-skia`, solo en Android, sobre la base del renderer propio (`vk`), sin las partes 6 a 10 salvo que se diga. El cuadro de Skia con `inc`, `mclip` y `prelayer` queda para comparar.
- **Pasos** (Toda extrema y Varios, a 60 Hz, 10 s por corrida, como los interruptores de la séptima prueba; Skia y el renderer propio intercalados):
  1. **El área pintada.** Contar en el renderer propio el área de cada tramo de dibujo, en pantallas por cuadro, separando Fondo y posts, igual que `fillFondo` y `fillPosts` en el cuadro de Skia. Las dos cuentas miden lo mismo: el área de cada caja en pantalla, después de los recortes geométricos y del corte con la pantalla. Además, en el renderer propio, cuánta de esa área queda fuera de la tarjeta y cuánta cae en un recorte con máscara, es decir, lo que el shader pinta con cobertura 0 o casi 0. Si el dispositivo tiene `pipelineStatisticsQuery`, contar también las ejecuciones del shader de píxeles de la pasada principal.
  2. **Los registros de cada variante.** Leer con `VK_KHR_pipeline_executable_properties` las estadísticas de cada variante del shader de píxeles que se usa en Toda extrema (registros y lo que informe el driver del Adreno), junto con cuántos píxeles pinta cada variante por cuadro. Si el driver no lo informa, probar con el compilador del Adreno de Snapdragon Profiler; si tampoco, anotarlo y seguir.
  3. **Dos cambios en el shader**, cada uno con su opción, y después juntos:
     - **`vhue`: el tono, una vez por caja.** La matriz de tono llega armada al shader de píxeles, que solo la aplica. Se prueban dos formas y queda la más rápida: armada en el shader de vértices y pasada como 3 vectores fijos del tramo (*flat*), o armada una vez por cuadro en el hilo de render, con el nodo, y leída del buffer de nodos. La primera suma 9 números por vértice, y eso también cuesta en el Adreno (ver el comentario de `varyings.glsl`).
     - **`vcard`: la tarjeta, solo donde hace falta.** El shader de vértices calcula las 4 esquinas de la caja en el espacio del post. Si las 4 quedan dentro del rectángulo de la tarjeta achicado en su radio mayor, la caja se dibuja sin la distancia a la tarjeta. Si quedan enteras fuera de la tarjeta (del mismo lado), la caja no se dibuja. Solo las que cruzan el borde calculan la distancia en cada píxel.
     - **`vcardg`, solo si el paso 1 muestra que el área fuera de la tarjeta pasa del 10 % del área de los posts:** además de `vcard`, las cajas que cruzan un borde recto de la tarjeta se recortan como geometría contra su rectángulo, como en Skia. Las esquinas redondeadas siguen con la distancia.
  4. **Todo junto, con `vlow`:** la base con `vhue`, `vcard` (o `vcardg`) y `vlow`, sin `vtile`. Es la combinación que la séptima prueba dejó sin medir.
- **Verificación:** antes de medir cada opción, la imagen es la misma que la del cuadro de Skia, con el criterio de los bordes, en las mismas capturas que la séptima prueba (Mezclada, Toda extrema y Varios a 10 %, 45 % y 80 % del scroll). `vhue`, `vcard` y `vcardg` no tienen que cambiar la imagen. Si falla, se para.
- **Se mide:** fps y cuadros perdidos de la pantalla, la GPU por cuadro (media y p95) y por pasada, el área pintada (paso 1) y los registros de cada variante (paso 2).
- **Condiciones:** las de la sexta prueba, **con el cargador puesto**. Se anotan la batería y la temperatura de cada corrida.
- **No aprueba ni desaprueba:** sirve para decidir.
- **Cómo leerlo:**

  | Si… | Entonces… |
  |---|---|
  | El renderer propio pinta bastante más área que Skia (más del 20 %) | El problema es geométrico: lo que más rinde es no rasterizar lo que no se ve (`vcard`, `vcardg`). |
  | Las variantes que más píxeles pintan usan muchos más registros que la plana | El problema es la ocupación: hacen falta shaders más chicos, uno por tipo de dibujo, como Skia. |
  | Todo junto (paso 4) baja la GPU de la base por debajo de la de Skia en Toda extrema (10,5 ms a 60 Hz) | El renderer propio sigue en juego: se deciden la tecnología y el límite por post con los barridos a 60 Hz. |
  | No baja de la de Skia | Se vuelve a Skia (`inc`, `mclip` y `prelayer`) a 60 Hz, con un límite por post. |
- **Entregable:** una sección nueva en `docs/spike-mobile-skia.md` ("Prueba rápida: por qué cuesta la GPU del renderer propio") con el área pintada por los dos, los registros de cada variante, lo que baja cada cambio y todo junto, cuál de las tres explicaciones pesa más y una recomendación.

#### GPU del renderer propio: menos fragmentos y fragmentos más baratos (diseño; se valida con la octava prueba)
Se suma al "Renderer propio para el cuadro". La prueba rápida de la GPU mostró dos cosas:
- **La diferencia con Skia es el costo de cada fragmento, no la cantidad.** El renderer propio pinta solo un 10 a 11 % más fragmentos que Skia, pero con los mismos fragmentos la pasada principal tarda 7,8 ms con el shader plano y 20,7 con el real.
- **La cantidad pone el piso.** Aun con un shader gratis, Toda extrema necesita 12,3 ms de GPU, y a 120 Hz el presupuesto es de 8,3.

**Qué se decidió:** no volver a Skia por ahora (el costo de su CPU no tiene un arreglo a la vista) y dejar el límite de elementos por post como último recurso. Se sigue con el renderer propio, atacando las dos cosas: menos fragmentos y fragmentos más baratos. La CPU sobra (el hilo de render trabaja unos 2 ms por cuadro), así que hace lo que le ahorra trabajo a la GPU, como hacía Skia, pero con lo que ya se sabe de cada caja desde que se arma el post.

**Lo que se aclaró del arreglo de texturas:** elegir la capa del arreglo no es una decisión del shader. Es una coordenada más de la lectura, como u y v, y la GPU calcula la dirección sola. Una sola textura gigante no lo abarata, y tendría que tener el tamaño máximo desde el principio (16384 × 16384 a color son 1 GB). Igual se mide en el modelo de costo (abajo).

##### Primero, medir el costo de un fragmento
Antes de cambiar el cuadro, saber cuánto cuesta cada cosa que hace un fragmento, sin Snapdragon Profiler:
1. **El modelo de costo**, con una escena sintética: rectángulos de pantalla completa con mezcla, variando una cosa por vez:
   - la cantidad de fragmentos;
   - las operaciones de ALU (una cadena de multiplicaciones y sumas que dependen una de otra);
   - las lecturas de textura, de 0 a 3: de la misma capa del arreglo y de capas distintas, con coordenadas parejas y dispersas;
   - los números interpolados, de 4 a 32, y fijos (*flat*) contra interpolados;
   - los valores vivos (los registros), con las mismas cuentas;
   - la precisión: 32 contra 16 bits;
   - `texture` contra `textureLod` y `texelFetch`;
   - una rama que toman todos los píxeles igual contra una que no;
   - la mezcla, prendida y apagada.

   El resultado son los ms por millón de fragmentos de cada cosa.
2. **Qué variante se lleva el tiempo del cuadro real:** en Toda extrema y en Varios, se reemplaza por el shader plano una variante por vez (las 5 que pintan 16 de las 19 pantallas), dejándole sus números interpolados, y se mide cuánto baja la GPU.
3. **El techo de la oclusión:** con el shader que cuenta fragmentos, cuántos fragmentos de cada variante quedan debajo de un centro opaco (ver "Oclusión entre elementos"), sin descartarlos.
4. **La predicción:** con el modelo de costo y los fragmentos de cada variante, predecir la pasada principal de Toda extrema y compararla con lo medido.

##### Menos fragmentos
5. **Oclusión entre elementos** (opción `vocc`; reemplaza a `vdepth`). `vdepth` usaba un solo oclusor por cuadro: la figura rectangular quieta más grande del post enfocado (`G.opaque`), y solo para el Fondo. En Toda extrema todos los elementos están animados, así que nunca se aplicó (por eso dio 0 %). En los Ejemplos, con ese único oclusor, descartaba el 42 %. La oclusión entre elementos nunca se probó.
   - **El centro opaco de cada elemento**, en sus propias coordenadas. Lo de adentro de un elemento nunca cambia (ver "Render por atlas"), así que su centro opaco es fijo: no depende del tiempo ni del scroll. Se calcula al armar, en los hilos de armado, a partir de la forma:
     - las formas convexas (rectángulo, óvalo, triángulo, rombo, pentágono y hexágono), achicadas 3 desvíos de su desenfoque, como un polígono de hasta 16 vértices;
     - la estrella, con el pentágono de adentro achicado igual;
     - el corazón, sin centro por ahora.

     Más adelante puede venir en el plan de render ("zonas opacas de cada elemento", en "Servidor: plan de render").
   - **Qué tiene centro:** las figuras y las imágenes con opacidad 1 (con `rainbow` también, porque el tono no cambia la opacidad).
   - **Qué no tiene centro:** las texturas (con opacidad menor que 1), los textos, los grupos, lo que está dentro de otro elemento (por ahora), lo que va en una capa y las figuras del Fondo mientras se transforman.
   - **En cada cuadro, el centro vale solo si la opacidad final del elemento es 1:** `blink` y el desvanecido del post (en la práctica, solo el post enfocado). Si no vale, el shader de vértices colapsa sus triángulos. Lo mueve la misma matriz que su caja.
   - **Cómo se usa:** al empezar la pasada principal, los centros se dibujan de adelante hacia atrás, solo en la profundidad, con un shader que no pinta color. La profundidad de cada elemento es su lugar en el orden de pintado. Después se dibuja todo como hoy, con la prueba de profundidad y sin escribirla (cada elemento pasa contra su propio centro: igual o más cerca). Lo que queda debajo del centro de algo que se pinta después se descarta antes de correr el shader.
   - **Para que el descarte temprano del Adreno funcione:** no cambiar la dirección de la prueba de profundidad dentro de la pasada, ningún shader con `discard` ni que escriba profundidad, y la profundidad borrada al empezar. Se comprueba con las ejecuciones del shader de píxeles (`pipelineStatisticsQuery`).
6. **La tarjeta, recortada en la CPU** (opción `vcardc`; reemplaza a `vcard` y `vcardg`, que solo recortaban las cajas alineadas con la tarjeta, y todas las tarjetas de las feeds pesadas están inclinadas).
   - **Qué se recorta:** cada caja recortada por la tarjeta, también las que tienen malla, las giradas y las de las capas. El hilo de render la recorta contra el rectángulo de la tarjeta, girado con su inclinación (Sutherland–Hodgman), y lo de afuera no se dibuja.
   - **Lo que queda adentro** se parte con las rectas que separan las esquinas redondeadas (en las coordenadas de la tarjeta), en hasta 9 pedazos convexos. Solo los de las 4 esquinas calculan la distancia a la tarjeta, en una variante aparte; los demás, en una sin tarjeta.
   - **Lo que no se toca:** una caja que no cruza el borde de la tarjeta.
   - **Se cuentan:** cajas recortadas y pedazos por cuadro, y los µs que lleva recortar.
7. **Mallas justas para las capas** (opción `vlaymesh`). La caja de una capa se pinta con el rectángulo de la capa en pantalla: el 78 % de lo que corre el shader ahí sale transparente.
   - **En su lugar:** en el hilo de render, una grilla de celdas de 32 px sobre el rectángulo de la capa. Se marcan las celdas que toca alguna malla de lo de adentro, y se dibujan solo esas, juntando las celdas seguidas de cada fila en un rectángulo.
   - **Los pedazos no se superponen,** así que la capa se mezcla una sola vez en cada píxel.
8. **Mallas más ajustadas al armar** (opción `vmesh2`). Hoy cada caja tiene un polígono convexo de 8 a 16 vértices (`mesh.js`), y el 43 % de lo que corre el shader en los posts sale transparente.
   - **En su lugar:** un polígono no convexo de hasta 64 vértices que sigue lo que no es transparente (alfa mayor que 1/255) en una grilla de 8 px, simplificado.
   - **En los textos,** uno por renglón.
   - **Se calcula** en los hilos de armado. En la GPU suma unos miles de triángulos por cuadro.
   - **Se mide** cuánto se alarga el armado de un post.

##### Fragmentos más baratos
9. **Programas chicos** (opción `vsmall`). Hoy cada tramo usa una variante con todo lo que tiene (fuentes, tono, tarjeta y máscaras), y dentro de una variante el shader elige la fuente con ramas (`src`).
   - **Una variante por combinación que aparece de verdad**, con una sola fuente cada una y sin ramas por fuente. Con los puntos 5 y 6, cada caja sabe en cada cuadro qué necesita: con o sin la tarjeta, cuántas máscaras, qué fuente.
   - **El hilo de render agrupa las cajas por variante:** junta en una tanda las de la misma variante que no se tocan con nada de lo que se dibuja entre medio, con los rectángulos en pantalla, como `reord`.
   - **Se cuentan** llamadas, cambios de programa y la CPU del cuadro.
10. **El shader de píxeles, revisado** (opción `vfast`). Cada cambio se mide primero en el modelo de costo y solo pasa al cuadro si baja:
    - **Precisión:** hoy todo es de 32 bits (no hay `mediump`). En el Adreno, los números de 16 bits ocupan medio registro y se calculan al doble de velocidad.
      - En `mediump`: el color, la cobertura, el tono, las máscaras y lo que pasa de vértices a píxeles donde alcance.
      - En 32 bits: las coordenadas de textura y las distancias en px a la tarjeta. En 16 bits no alcanzan: un texel en una página de 2048, medio px a 1000 px.
    - **Lecturas:** `texture()` calcula derivadas para elegir el nivel, aunque las páginas no tienen niveles (`maxLod = 0`), y dentro de una rama eso obliga al compilador a sacar la lectura de la rama o a calcularlas igual.
      - Pasan a `textureLod(…, 0)`.
      - Las capas, que se pintan sin escalar y en píxeles enteros, pasan a `texelFetch`, sin filtrado.
    - **Ramas:** dentro de un triángulo todos los píxeles toman el mismo camino, así que una rama sobre un dato fijo del tramo cuesta poco en tiempo. Lo que cuesta es que el compilador reserva registros para todos los caminos. Las ramas por fuente se van con el punto 9; cuántas máscaras se resuelve con constantes de especialización.
    - **Números interpolados:** las distancias a los bordes de la caja de cada máscara (`vE0` a `vE2`, 12 números) se calculan en el shader de píxeles con la coordenada en la máscara y el rectángulo de la caja (fijo del tramo), si el modelo de costo dice que interpolar cuesta más que esas restas.
    - **Lo que no se hace:** aproximar cuentas (`sqrt`, la matriz del tono). La prueba rápida mostró que sacar 27 multiplicaciones y sumas por píxel no cambia nada.

#### Octava prueba de rendimiento (hecha: no aprobó)
- **Resultado** (14 y 15 de diciembre de 2026, Moto g84; detalle en `docs/spike-mobile-skia.md`): no aprueba. Con todas juntas, a 60 Hz, Toda extrema va a 52,6 fps (12,4 % de cuadros perdidos) y Mezclada a 58,9 (1,8 %). La verificación aprueba entera. Bajan la GPU `vcardc` (−8,1 ms en Toda extrema), `vsmall` (−4,3) y `vlaymesh` (−3,7); `vocc` no la cambia y `vmesh2` y `vfast` la suben. Las tres que bajan, juntas, llevan Toda extrema a 57,2 fps (4,7 % perdidos), con la GPU en 13,6 ms de media y 17,1 de p95 (el presupuesto es de 16,7); a 120 Hz, a 65,1 fps. El modelo de costo no predice el cuadro real (+460 a +490 %), pero sirve para comparar. Con un shader gratis, la GPU de las tres juntas tardaría 11,2 ms (6,5 de la pasada principal, 3,4 a 3,7 de las capas y 0,4 de la baja resolución): lo que queda es la cantidad de fragmentos y las capas, no lo que calcula el shader. Mezclada con las tres juntas pierde 81 a 87 cuadros por corrida después de las subidas al atlas, contra 6 o 7 con todas juntas.
- **Lo que se decidió después:** la base pasa a ser las tres juntas, con los arreglos y las partes de "Después de la octava prueba: arreglos y menos fragmentos", que mide la "Novena prueba de rendimiento".

Lo que se pidió.
Objetivo: saber cuánto baja la GPU del renderer propio cada parte de "GPU del renderer propio: menos fragmentos y fragmentos más baratos", y si Toda extrema llega a 60 fps (y a cuánto a 120 Hz) sin límite por post.
- **Alcance:** en la rama `spike/mobile-skia`, solo en Android, con Vulkan. La base es la del renderer propio con `vhue` y `vlow`, sin `vtile`, `vdepth`, `vsoft`, `vastc`, `vcard` ni `vcardg` (a los dos últimos y a `vdepth` los reemplazan `vcardc` y `vocc`). Cada parte va con su opción. El cuadro de Skia con `inc`, `mclip` y `prelayer` queda para comparar. Una fase nueva del corredor (`node tools/t3/run3.mjs p8`) guarda en `results/t8`, con las tablas en `resumen-8.md`.
- **Pasos:**
  0. **Verificación.**
     - La cuenta del shader de vértices da lo mismo que `animOut()`.
     - La imagen es la misma que la del cuadro de Skia con el criterio de los bordes (como mucho el 0,5 % de los píxeles con más de 8 niveles de diferencia), en las mismas capturas que la séptima prueba (Mezclada, Toda extrema y Varios, a 10 %, 45 % y 80 % del scroll), con cada opción y con todas juntas.
     - Lo desenfocado a baja resolución se compara aparte (diferencia media en las zonas desenfocadas, como mucho 2 niveles).
     - `vocc` no cambia la imagen. Con `vfast`, si los 16 bits no cumplen el criterio, se pasa a 32 bits lo que haga falta y se anota.
     - Si falla, se para.
  1. **El modelo de costo** (ver "Primero, medir el costo de un fragmento").
  2. **Qué variante se lleva el tiempo**, en Toda extrema y Varios.
  3. **El techo de la oclusión**, en los Ejemplos, Mezclada, Toda extrema y Varios.
  4. **La predicción** de la pasada principal de Toda extrema, contra lo medido.
  5. **Cada parte por separado**, sumada a la base: `vocc`, `vcardc`, `vlaymesh`, `vmesh2`, `vsmall` y `vfast`. En Toda extrema y Varios, a 60 Hz, 10 s por corrida, con Skia intercalado (al principio, en el medio y al final).
  6. **Todas juntas**, a 60 y a 120 Hz, en los Ejemplos, Mezclada, Toda extrema y Varios, 30 s por corrida.
  7. **Barridos** con todas juntas (elementos chicos, grandes y varios en pantalla), a 60 y a 120 Hz, solo si Toda extrema llega a 60 fps con menos del 5 % de cuadros perdidos.
- **Se mide:** lo de la séptima prueba (fps y cuadros perdidos de la pantalla, la GPU por cuadro con media y p95, y por pasada, y la CPU del hilo de render con nodos, recortes, grabar y enviar), más los fragmentos de cada variante (con el shader que cuenta y con `pipelineStatisticsQuery`), las llamadas y los cambios de programa por cuadro, el armado de un post y la memoria.
- **Condiciones:** las de la sexta prueba, con el cargador puesto. Se anotan la batería y la temperatura de cada corrida.
- **Aprueba** si, en el Moto g84, a 60 Hz, Mezclada y Toda extrema van a 60 fps con menos del 5 % de cuadros perdidos, y la verificación aprueba. A 120 Hz se anota.
- **Cómo leerlo:**

  | Si… | Entonces… |
  |---|---|
  | La predicción del paso 4 se aleja más del 20 % de lo medido | Al modelo le falta algo. Antes de seguir, instalar Snapdragon Profiler (pide una cuenta de Qualcomm) y leer los registros de cada variante. |
  | El techo de la oclusión es chico en Toda extrema (menos del 15 % de los fragmentos de los posts) y grande en los Ejemplos | `vocc` se queda: los posts reales tienen partes opacas. Pero no es lo que va a llevar Toda extrema a 60. |
  | Una parte no baja la GPU | No se usa. |
  | `vmesh2` alarga el armado de un post más de un 20 % | Mallas más ajustadas solo en las cajas grandes. |
  | `vsmall` lleva la CPU del hilo de render por encima de 4 ms por cuadro | Menos variantes: juntar las que menos fragmentos pintan. |
  | Todas juntas llegan a 60 fps en Toda extrema | Barridos; con ellos se decide la tecnología. El límite por post sigue siendo el último recurso. |
  | No llegan | Leer con el modelo de costo qué queda. Si es la cantidad de fragmentos, lo que queda es pintar menos área. Lo decide el modo Claude. |
- **Entregable:** una sección nueva en `docs/spike-mobile-skia.md` ("Octava prueba") con:
  - el modelo de costo;
  - el tiempo de cada variante y el techo de la oclusión;
  - la predicción contra lo medido;
  - lo que baja cada parte y todas juntas;
  - los barridos, si se corrieron;
  - una recomendación: qué partes quedan y si el renderer propio se adopta.

#### Vello para el cuadro (postergado)
*24 de diciembre: vuelve a mirarse, pero solo para pintar la textura de los posts, con un filtro corto antes de integrar nada (ver "Vello, solo para la textura de los posts" en "Los posts a su propio ritmo"). El resto de esta sección y la "Prueba de Vello" siguen postergados.*

*Postergado el 17 de diciembre, hasta el resultado de la décima prueba: apunta al costo general del cuadro, y los cuadros que se pierden están concentrados en la transformación del Fondo.*

Una alternativa al renderer propio y a Skia para dibujar el cuadro de la feed. El render por atlas y su armado no cambian. Vello (de Linebender, en Rust, sobre wgpu) es un renderer 2D que hace casi todo en la GPU con shaders de cómputo: divide la pantalla en mosaicos de 16 × 16 píxeles, arma para cada mosaico la lista de comandos de lo que lo toca y, en la última pasada, calcula cada píxel una sola vez, mezclando todas sus capas en registros.
- **Por qué probarlo:**
  - Cada píxel se escribe una sola vez, aunque tenga 20 capas encima.
  - Los recortes y las capas (como las de `blink`) se resuelven en esa misma pasada, con una pila por mosaico, sin otra superficie ni pasadas aparte. Son dos de las cosas que más costaron en las pruebas.
  - La lista es por mosaico y de comandos, no de fragmentos. Una lista de fragmentos por píxel se descartó: en Toda extrema serían de 300 a 800 MB y de 37 a 71 GB/s a 60 fps, contra unos 17 GB/s de memoria del Moto g84 (calculado con la simulación de `apps/mobile/tools/zonas` y las 19 pantallas por cuadro medidas en el renderer propio).
- **Por qué puede no rendir:**
  - En el Adreno, la mezcla ya se hace en la memoria del mosaico, sin pasar por la RAM. Escribir cada píxel una sola vez ahorra menos que en una GPU de PC.
  - El costo de cada capa sigue (leer el atlas y mezclar), ahora dentro de un shader de cómputo, que en el Adreno 619 nunca se midió.
  - Cada cuadro corre varias pasadas de cómputo, con un costo fijo, y la CPU codifica la escena entera.
  - **Estado de Vello:** alfa (0.12, diciembre de 2026). No tiene desenfoque ni filtros, la forma de reservar la memoria de la GPU sigue abierta (si un buffer no alcanza, se pierden partes del cuadro) y no hay mediciones publicadas en el Adreno.
  - **Vello GPU** (antes Vello Hybrid), la otra variante, rasteriza con el pipeline normal de la GPU: no tiene la ventaja que se busca y no se prueba.
- **Cómo se dibuja la feed con Vello:**
  - **La misma superficie y el mismo hilo** que el renderer propio (`SurfaceView` y un hilo de render al ritmo de la pantalla), con wgpu sobre Vulkan. Vello va en una biblioteca de Rust compilada para Android (`cargo-ndk`), que llama el módulo nativo. El motivo por el que se descartó WebGPU para el renderer propio (más CPU por llamada) pesa poco acá: Vello hace unas pocas pasadas por cuadro, no una llamada por caja.
  - **En cada cuadro**, con los nodos de `inc` (matriz, opacidad y tono de cada elemento), se arma una escena de Vello:
    - cada caja del atlas, como una imagen (su lugar en la página) con la matriz de su nodo y su opacidad;
    - las cajas de un canal, teñidas con su color si la versión de Vello lo permite; si no, para esta prueba se arman a color (RGBA);
    - la tarjeta del post, como un recorte con su rectángulo redondeado inclinado;
    - los recortes de lo de adentro, con el trazado del contenedor: su forma, o los contornos de sus letras;
    - las capas de `blink`, como capas de Vello con la opacidad del contenedor.
  - **Lo que Vello no hace:** el giro de tono de una caja a color (`rainbow` en imágenes y en lo que no se separa en capas de un color) y el desenfoque en vivo de la transformación del Fondo. En esta prueba, lo primero se dibuja sin el giro y lo segundo con las cajas del atlas (como `nosoft`). Los dos se cuentan y se excluyen de la verificación.
  - **Si codificar la escena cuesta:** la parte de cada post que no cambia se codifica una vez y se agrega en cada cuadro con su corrimiento (`Scene::append`).

#### Prueba de Vello
Objetivo: saber si Vello dibuja el cuadro de la feed más rápido que el renderer propio y que Skia en el Moto g84. Se corre después de la octava prueba, para comparar con su mejor combinación.
- **Alcance:** en la rama `spike/mobile-skia`, solo en Android, con Vello 0.12 (wgpu 30). Una opción nueva (`vello`), con el mismo programa de cada post y el mismo armado. Una fase nueva del corredor (`node tools/t3/run3.mjs pv`) guarda en `results/tv`, con las tablas en `resumen-v.md`.
- **Antes de medir:**
  1. **Que ande en el Adreno 619:** el ejemplo de Vello (`with_winit`, con `cargo-apk`) en el Moto g84, con sus escenas de prueba. Si la GPU se pierde (*device lost*), dibuja mal o se cuelga, se para y se anota.
  2. **El tiempo de la GPU:** consultas de tiempo de wgpu alrededor de las pasadas de Vello, por cuadro y, si se puede, por pasada.
  3. **Lo que se pierde por falta de memoria:** Vello avisa si algún buffer no alcanzó; se cuenta por cuadro.
  4. **Un filtro antes de armar la feed** (agregado después de la octava prueba). La escena sintética del modelo de costo (capas de imagen de pantalla completa, con 2 y con 8 pantallas), dibujada con Vello. Si los ms por millón de píxeles por capa no quedan claramente por debajo de los del renderer propio (0,17 a 0,19 en el modelo de costo), Vello se descarta acá, sin armar la feed: lo que queda en el cuadro es la cantidad de capas por píxel, y Vello las sigue calculando una por una, ahora en un shader de cómputo y sin el rasterizador. Lo que podría ganar son las capas de `blink` y los recortes, que resuelve en la misma pasada.
- **Pasos:**
  0. **Verificación.** La imagen es la misma que la del cuadro de Skia con el criterio de los bordes (como mucho el 0,5 % de los píxeles con más de 8 niveles de diferencia), en las capturas de siempre (Mezclada, Toda extrema y Varios, a 10 %, 45 % y 80 % del scroll), salvo lo que Vello no hace, que se excluye y se cuenta. Si falla, se para.
  1. **Comparación:** los Ejemplos, Mezclada, Toda extrema y Varios, a 60 y a 120 Hz, 30 s por corrida, con Vello, con el renderer propio (la mejor combinación de la octava prueba) y con Skia (`inc`, `mclip` y `prelayer`), intercalados.
  2. **Qué parte del cuadro,** con Vello en Toda extrema a 60 Hz, sacando una cosa por vez: sin las capas, sin los recortes, sin el Fondo, a 1/16 de los píxeles (`tiny`), y con la escena reutilizada (`Scene::append`) contra codificada entera en cada cuadro.
  3. **Barridos** (elementos chicos, grandes y varios en pantalla), a 60 Hz, solo si Toda extrema llega a 60 fps con menos del 5 % de cuadros perdidos.
- **Se mide:** fps y cuadros perdidos de la pantalla, la GPU por cuadro (media y p95), la CPU del hilo de render (codificar la escena y lo que hace Vello en la CPU), la memoria de Vello y del atlas, las partes perdidas por falta de memoria y cuánto tarda el primer cuadro (compilar los shaders).
- **Condiciones:** las de la octava prueba, con el cargador puesto. Se anotan la batería y la temperatura de cada corrida.
- **Aprueba** si, en el Moto g84, a 60 Hz, Mezclada y Toda extrema van a 60 fps con menos del 5 % de cuadros perdidos, sin partes perdidas por falta de memoria, y la verificación aprueba. A 120 Hz se anota.
- **Cómo leerlo:**

  | Si… | Entonces… |
  |---|---|
  | La GPU de Toda extrema con Vello queda por debajo de la del renderer propio y de la de Skia | Candidato. Falta lo que no hace (el tono de las cajas a color y el desenfoque en vivo) y ver cómo entra en la app (Rust y wgpu). Lo decide el modo Claude, con los barridos. |
  | La GPU no baja, o baja menos de lo que sube la CPU | En el Adreno, calcular cada píxel una sola vez no compensa: la mezcla en la memoria del mosaico ya era barata. Se descarta. |
  | Sin capas ni recortes, la GPU baja mucho | La ventaja que se buscaba (capas y recortes en la misma pasada) no está rindiendo: mirar si la escena arma capas o recortes de más. |
  | La CPU del hilo de render pasa de 4 ms por cuadro y con `Scene::append` baja | Se reutiliza la escena de cada post. |
  | Se pierden partes del cuadro por memoria, o la GPU se pierde | Vello no se puede usar hoy en este celular: se anota y queda para una versión nueva. |
  | El primer cuadro tarda más de 1 s | Guardar la caché de pipelines de wgpu. |
- **Entregable:** una sección nueva en `docs/spike-mobile-skia.md` ("Prueba de Vello") con los números de las tres opciones, lo que aporta cada parte, lo que Vello no pudo dibujar, los barridos si se corrieron y una recomendación: si Vello reemplaza al renderer propio o se descarta.

#### Después de la octava prueba: arreglos y menos fragmentos (diseño; se valida con la novena prueba)
Se suma a "GPU del renderer propio: menos fragmentos y fragmentos más baratos". La octava prueba dejó Toda extrema en 57,2 fps a 60 Hz con las tres partes que bajan la GPU: la media (13,6 ms) entra en el presupuesto de 16,7 ms, pero el p95 (17,1) no. Con un shader gratis, la GPU tardaría 11,2 ms. Lo que queda es sobre todo cuántos fragmentos se pintan y la pasada de capas, no lo que calcula el shader. Además, revisando las capturas del atlas de Toda extrema (ver "Revisión de las capturas del atlas" en `docs/spike-mobile-skia.md`) aparecieron un error de imagen y memoria de más.

**Qué se decidió:**
- La base pasa a ser el renderer propio con `vhue`, `vlow`, `vcardc`, `vsmall` y `vlaymesh` (las tres juntas). `vocc`, `vmesh2`, `vfast` y `vfaste` no se usan, salvo que alguna haga falta para los cuadros perdidos de Mezclada (arreglo 2).
- Vello sigue en evaluación, con un filtro antes de armar la feed (ver "Prueba de Vello").
- Lo que se mueve igual queda para después: en Toda extrema casi no se aplica, y las cajas juntas van a color (4 bytes por píxel), que suma subidas al atlas.
- El límite por post sigue siendo el último recurso.

##### Arreglos
1. **Las imágenes, suavizadas al armar.** Las imágenes de los elementos se dibujan en el atlas con `drawImageRect` de React Native Skia (`draw.js`), que usa el píxel más cercano (`SkSamplingOptions()` por defecto). Agrandadas, se ven en escalones: en Toda extrema, la imagen de prueba (128 × 128 px) se dibuja a cientos de píxeles. La web las suaviza. Pasan a `drawImageRectOptions` con filtrado lineal, y con mipmaps cuando se achican.
   - **La verificación no lo podía ver:** el cuadro de Skia y el renderer propio leen el mismo atlas y se equivocan igual. Se agrega una comparación con la web: una imagen agrandada y otra achicada.
   - Con una imagen de 128 px agrandada, el resultado se ve borroso en lugar de escalonado. Es lo correcto, y es lo que muestra la web.
2. **Los cuadros perdidos de Mezclada después de las subidas al atlas.** Con las tres juntas se pierden 81 a 87 cuadros por corrida después de una subida, contra 6 o 7 con todas juntas, con la GPU igual (9 ms). Hay que saber cuál de `vocc`, `vmesh2` y `vfast` lo evita, sumándolas de a una, y qué pasa en esos cuadros: la CPU del hilo de render, la GPU y si se crean programas nuevos en medio del cuadro (con `vsmall`, una combinación nueva pide un programa nuevo). Si es eso, los programas se crean al empezar o se guarda la caché de pipelines.
3. **La memoria de las superficies auxiliares.**
   - **La página de capas** es un arreglo de 6 texturas de 2176 × 2432 a color, reservadas al empezar: unos 127 MB de la GPU. En Toda extrema se usaron 4 y en Mezclada 2.
   - **La textura de baja resolución** (2048 × 2048 a color, 16 MB) usa cerca de un 30 % del ancho.
   - Se reservan según lo que haga falta y crecen si no alcanza.

##### Menos trabajo en la pasada de capas
4. **Sin cargar lo que ya estaba** (opción `vlclear`). Cada vuelta de la pasada de capas empieza cargando de la memoria todo el rectángulo que ocupan sus capas en la página (`rpOffLoad`), y después limpia cada capa (`vkCmdClearAttachments`).
   - **Cuánto es:** en Toda extrema, las celdas de las capas suman unos 9,5 millones de píxeles por cuadro (3,7 pantallas), que se cargan y se guardan, y solo 3,4 millones tienen algo. En una GPU por mosaicos, cargar es leer toda esa área de la RAM a la memoria del mosaico.
   - **Por qué se cree que pesa:** la pasada de capas no cambió con el shader plano ni con `vlaymesh`, y al armarla se vio que cargar y guardar la página entera costaba como dibujarla (por eso hoy se carga solo el rectángulo de las capas).
   - **En su lugar:** la vuelta empieza limpiando (`loadOp` en `CLEAR`), sin limpiar cada capa. Vale seguro para la primera vuelta de cada página. En las siguientes, también, si nada de una vuelta anterior en esa página se lee después: las capas de adentro ya se usaron en la vuelta de la de afuera. Se comprueba con la imagen.
   - **Puede ahorrar menos de lo esperado** si el Adreno comprime solo las zonas vacías al cargar y guardar.
5. **Capas chicas sin superficie: con la cobertura de lo de arriba** (opción `vknock`). Una capa de `blink` con pocas piezas se puede reemplazar por una cuenta exacta.
   - **Con dos piezas:** el cuerpo abajo y un hijo arriba, α la opacidad del contenedor y t la cobertura del hijo en ese píxel (su alfa, con su recorte). El hijo se pinta con α y el cuerpo con α · (1 − t) / (1 − α · t). El resultado es exactamente el de armar el grupo y pintarlo con α, salvo el redondeo de 8 bits. Si α y t valen 1, el cuerpo no se pinta.
   - **Con más piezas:** cada una se pinta con un factor que depende de la cobertura de todas las que tiene encima en ese píxel, así que suma una lectura del atlas por cada una. Se usa hasta 3 piezas; las capas con más siguen en la página de capas.
   - **Cómo se lee la cobertura:** como los recortes con máscara: cada vértice lleva su lugar en la caja de la pieza de arriba, calculado en el shader de vértices con las dos matrices.
   - **Lo que ahorra:** la capa entera (dibujarla en la página y pintarla de nuevo en la pasada principal, unas 1,3 pantallas por cuadro en Toda extrema), a cambio de una lectura más por píxel en las piezas de abajo (unos 0,19 ms por millón de fragmentos en el modelo de costo).
   - **Antes:** contar cuántas de las capas de cada cuadro (unas 14 en Toda extrema) tienen 2 o 3 piezas.

##### Saber qué queda antes de recortar más en la CPU
6. **Los fragmentos que no pintan nada, por motivo** (diagnóstico). Con el shader que cuenta: cuántos fragmentos terminan con alfa menor que 1/255 y por qué (fuera de la tarjeta, fuera de la máscara de un contenedor, margen transparente de la malla o celda vacía de una capa). Es el techo de recortar más en la CPU.
   - **Lo medido hasta ahora dice que es chico.** Lo que `vcardc` y `vlaymesh` dejan de pintar ahorra unos 0,8 ms; el resto de lo que bajan es costo (variantes más baratas). `vmesh2` sube la GPU: más triángulos y más finos, y el Adreno reparte cada triángulo en los mosaicos y en sus bordes calcula de a 2 × 2 píxeles. En el atlas de Toda extrema, solo el 7 a 9 % de los píxeles con algo tienen un alfa de 2/255 o menos.
   - **Regla:** se recorta en la CPU solo lo que saca mucha área con pocas piezas. Un candidato, si el diagnóstico lo justifica: lo de adentro de un contenedor de forma convexa, recortado contra esa forma.
7. **El Fondo, desglosado** (diagnóstico). Son 4,6 de las 15,6 pantallas de la pasada principal de Toda extrema (5,6 de 14,9 en Varios), el bloque más grande. Las tarjetas son semitransparentes, así que no lo tapan. Se cuenta qué lo compone (figuras desenfocadas que no entraron a baja resolución, figuras nítidas, texturas y textos) para decidir qué se puede pintar con menos resolución.

##### Fragmentos más grandes donde no hay detalle
8. **Sombreado variable** (opción `vrs`, si el dispositivo lo tiene). Un fragmento es un píxel de un triángulo: la GPU no deja hacerlos más grandes, salvo con sombreado variable. Con `VK_KHR_fragment_shading_rate` en Vulkan (en iOS, los mapas de tasa de rasterizado de Metal), una sola ejecución del shader calcula el color de un bloque de 2 × 2 o 4 × 4 píxeles. La cobertura sigue siendo por píxel, así que los bordes no se ablandan: lo que se comparte es el color.
   - **Por tramo:** las cajas de un color sólido (las figuras como triángulos, con su color por vértice) y las desenfocadas van a 2 × 2 o 4 × 4 sin diferencia visible. Las imágenes, los textos y las texturas finas van a 1 × 1.
   - **Por zona dentro de una caja,** si el dispositivo deja elegir la tasa por triángulo (`primitiveFragmentShadingRate`): al armar, la caja se parte en zonas planas y zonas con detalle, y cada triángulo lleva su tasa. Así una figura con partes lisas y partes con detalle usa fragmentos grandes y chicos.
   - **Primero, si el Adreno 619 lo tiene** (`vkGetPhysicalDeviceFragmentShadingRatesKHR`). Si no lo tiene, no hay manera de hacer fragmentos más grandes: lo único parecido es pintar en una superficie de menos resolución, como lo desenfocado, que suma una pasada (guardarla y volver a leerla) y ablanda los bordes.
   - **Lo que no se sabe:** cuánto del piso (6,5 ms con el shader plano) es correr el shader y cuánto es rasterizar y escribir cada píxel. El sombreado variable baja solo lo primero. La mezcla no cuesta (en el modelo de costo, con y sin mezcla da lo mismo).

##### Los picos
9. **Resolución dinámica en el hilo propio** (opción `vdyn`). En la tercera prueba empeoró todo porque la superficie intermedia hacía trabajar a la GPU mientras se grababa el cuadro, en el hilo de UI. Con el renderer propio, en su hilo, eso ya no pasa.
   - **Cómo:** si la GPU se pasa del presupuesto varios cuadros seguidos, el cuadro se pinta a 0,9 de la resolución (un 19 % menos de fragmentos) y se agranda al final; vuelve a 1 cuando sobra tiempo. Con un post caro en pantalla puede empezar un paso abajo.
   - **Cuánto hace falta:** en Toda extrema, bajar 1 ms del p95.
   - **Se comparan** dos maneras de agrandar: una pasada propia al final, y achicar la superficie de la pantalla (`SurfaceHolder.setFixedSize`), que agranda el sistema sin costo pero, al cambiar de tamaño, recrea las imágenes de la pantalla y puede trabar un cuadro.

##### Cada pedazo, con el programa más barato
10. **Partir cada caja según lo que necesita cada pedazo** (opción `vsplit`). Generaliza lo que hizo `vcardc` con la tarjeta, que fue lo que más bajó la GPU en la octava prueba, y casi todo por usar variantes más baratas, no por pintar menos. Cada pedazo de una caja usa el programa más barato que da el resultado exacto ahí:
    - **Cobertura 0** (fuera de la tarjeta o de la máscara de su contenedor): no se dibuja.
    - **Adentro de todo y de un color plano:** el programa sin textura (`SRC_SOLID`, el de las figuras sólidas), con el color en los vértices.
    - **Adentro de todo, con textura:** la variante que lee el atlas, sin máscara ni tarjeta.
    - **Cruza un borde:** la variante con la máscara o la tarjeta, solo en ese pedazo.

    Las figuras sólidas sin desenfoque ya van así. Lo nuevo es lo siguiente:
    - **El centro plano de las cajas de un canal** (sobre todo las figuras desenfocadas: en Toda extrema, casi todas). El polígono del centro es el que ya calcula `vocc` (la forma achicada 3 desvíos de su desenfoque), fijo en las coordenadas de la caja, así que se calcula una vez, al armar. A diferencia de `vocc`, vale también con opacidad menor que 1 y con `blink`, porque se pinta en su lugar del orden.
      - **Sin anillo de triángulos finos:** el centro se pinta primero, con el programa plano y escribiendo su profundidad (la del elemento: su lugar en el orden de pintado), y enseguida la caja entera, con la prueba de profundidad estricta. La GPU descarta los píxeles del centro antes de correr el shader de la caja, y solo el borde lee el atlas.
    - **La máscara, solo donde la cruza el borde del contenedor.** Un pedazo del hijo que cae entero dentro del centro opaco del contenedor no necesita la máscara; uno que cae entero afuera no se dibuja. Como el hijo se mueve distinto que su contenedor, se clasifica en cada cuadro en el hilo de render, recortando la caja contra el centro del contenedor (como `vcardc` con la tarjeta). Las máscaras de letras quedan siempre con máscara: sus formas son demasiado complicadas.
    - **Pocas piezas y grandes.** Cada corte suma triángulos, y los finos cuestan en el Adreno (`vmesh2` subió la GPU por eso). Un pedazo se separa solo si es grande; si no, queda en la variante completa. Se cuentan las piezas, los programas por cuadro y la CPU que lleva clasificar.
    - **El techo:** lo que calcula el shader cuesta unos 3 ms en Toda extrema con las tres juntas; esto recupera una parte, nunca más. La cantidad de fragmentos no cambia. Alcanza para el ~1 ms que le falta a 60 Hz; a 120 Hz no cambia nada.
    - **Antes, el techo medido** (diagnóstico): con el shader que cuenta, para cada fragmento, qué calculó su variante (el atlas, la máscara, la tarjeta) y qué le hacía falta de verdad (la máscara dio 1, la tarjeta dio 1, el atlas dio la cobertura completa de un canal). Lo que sobra, por su costo en el modelo de costo, dice cuántos ms se pueden recuperar y dónde. Si es menos de 0,5 ms, no se hace.

#### Novena prueba de rendimiento (hecha: no aprobó)
- **Resultado** (16 y 17 de diciembre de 2026, Moto g84; detalle en `docs/spike-mobile-skia.md`): no aprueba, por poco. Con todas juntas, a 60 Hz, Mezclada va a 59,9 fps (0,2 % de cuadros perdidos) y Toda extrema a 57,7 (3,8 %), con la media y el p95 de la GPU dentro del presupuesto (12,8 y 16,4 ms). La verificación no aprueba con el criterio estricto: `vlclear` cambia 9 píxeles en 1 nivel en una captura, y `vknock` se aparta en los bordes de las piezas (con el criterio de los bordes aprobaría). Lo que se perdía en Mezclada era crear programas de la GPU mientras se deslizaba (unos 100 ms cada uno): crearlos al empezar, con la caché de pipelines (`vwarm`, no estaba en el diseño), lo resuelve. Solo `vdynfs` baja la GPU en las dos feeds (−0,7 y −1,1 ms), pero pasa el 97 al 99 % de los cuadros a 0,9: es una resolución más baja casi siempre, no una red para los picos. `vlclear`, `vknock` (alcanza al 70 % de las capas y baja la pasada de capas a la mitad, pero sube más la principal) y `vsplit` no bajan la GPU; el Moto g84 no tiene sombreado variable. Con Snapdragon Profiler (solo anduvo Realtime): la memoria se mueve 1,6 GB/s, no los 5 estimados (el Adreno comprimía lo vacío), y lo que limita son las cuentas del shader, casi todas en 32 bits. El 25 % de los fragmentos de la pasada principal de Toda extrema y Varios no pinta nada (casi todo lo transparente de las cajas del atlas). A 120 Hz, los Ejemplos a 113,7 fps y Mezclada a 109,2; Toda extrema a 68,7. Skia sigue con la GPU más baja (10,5 a 10,8 ms en Toda extrema) y menos fps (52 a 53).
- **Revisión de los datos crudos** (17 de diciembre; "7. Revisión de los datos crudos" en la novena prueba de `docs/spike-mobile-skia.md`): en Toda extrema, el 90 % de los cuadros perdidos cae mientras el Fondo se transforma, que es el 58 % de los cuadros; las subidas al atlas separan mucho menos. Las figuras que se transforman nunca van a baja resolución. La frecuencia de la GPU cambia entre corridas y no se registró, y el ruido es de 0,3 a 0,7 ms.
- **Lo que se decidió después:**
  - la base pasa a ser la de la novena con `vwarm` y los arreglos 1 y 3, a resolución completa;
  - `vlclear`, `vknock`, `vsplit` y `vrs` se descartan (`vrs`, solo en este celular);
  - `vdyn` y `vdynfs` quedan afuera: dibujan casi siempre a 0,9, así que no son una red para los picos;
  - los 16 bits explícitos (`float16_t`) y Vello se postergan (los 16 bits los mide la decimotercera prueba: ver "Cuentas en 16 bits");
  - lo que sigue es "Lo que se transforma en el Fondo, a baja resolución", que mide la "Décima prueba de rendimiento".

Objetivo: saber si los arreglos y las partes de "Después de la octava prueba: arreglos y menos fragmentos" llevan Toda extrema a 60 fps a 60 Hz sin límite por post, y cuánto aporta cada una.
- **Alcance:** en la rama `spike/mobile-skia`, solo en Android, con Vulkan. La base es el renderer propio con `vhue`, `vlow`, `vcardc`, `vsmall` y `vlaymesh`, con los arreglos 1 y 3 hechos. Cada parte va con su opción. El cuadro de Skia con `inc`, `mclip` y `prelayer` queda para comparar. Una fase nueva del corredor (`node tools/t3/run3.mjs p9`) guarda en `results/t9`, con las tablas en `resumen-9.md`.
- **Pasos:**
  0. **Verificación.**
     - Lo de la octava: la cuenta del shader de vértices contra `animOut()`, y la imagen contra el cuadro de Skia con el criterio de los bordes, en las capturas de siempre (Mezclada, Toda extrema y Varios, a 10 %, 45 % y 80 % del scroll), con la base y con cada opción.
     - Las imágenes (arreglo 1): una agrandada y otra achicada, contra la web.
     - `vlclear`: ningún píxel distinto de la base.
     - `vknock`: contra la capa, 1 nivel de diferencia como mucho (2 con 3 piezas).
     - `vdyn`, `vrs` y `vsplit`: el criterio de los bordes. En `vdyn`, solo se comprueba el paso a 0,9.
     - Si falla, se para.
  1. **Diagnósticos** (sin cronometrar):
     - los fragmentos que no pintan nada, por motivo (parte 6);
     - el Fondo desglosado (parte 7);
     - cuántas capas por cuadro tienen 2 o 3 piezas;
     - si el dispositivo tiene sombreado variable, con qué tasas y si deja elegirla por triángulo;
     - el techo de `vsplit`: qué calculó cada fragmento y qué le hacía falta (parte 10);
     - la memoria de la GPU antes y después del arreglo 3.
  2. **Mezclada** (arreglo 2): la base, y la base con `vocc`, con `vmesh2` y con `vfast`, una por vez, 3 corridas de 30 s con lanzamientos cada una. Se cuentan los cuadros perdidos después de una subida y los programas creados por cuadro. Lo que lo evite pasa a la base para los pasos siguientes.
  3. **Cada parte por separado**, sumada a la base: `vlclear`, `vknock`, `vdyn`, `vsplit` (si su techo pasa de 0,5 ms) y, si el dispositivo lo tiene, `vrs`. En Toda extrema y Varios, a 60 Hz, 10 s por corrida, con Skia intercalado (al principio, en el medio y al final).
  4. **Todas juntas** (las que bajan la GPU), a 60 y a 120 Hz, en los Ejemplos, Mezclada, Toda extrema y Varios, 30 s por corrida con lanzamientos.
  5. **Barridos** con todas juntas (elementos chicos, grandes y varios en pantalla), a 60 Hz, solo si Toda extrema llega a 60 fps con menos del 5 % de cuadros perdidos.
- **Se mide:** lo de la octava prueba, más la GPU de la pasada de capas por separado, cuánto tiempo pasa `vdyn` en cada paso, las piezas y la CPU de clasificar de `vsplit`, y la memoria de la GPU.
- **Condiciones:** las de la octava prueba, con el cargador puesto. Se anotan la batería y la temperatura de cada corrida.
- **Con Snapdragon Profiler** (a mano, desde la PC; fuera de las corridas cronometradas). Ya está instalado.
  - **Comprobado (15 de diciembre):** Realtime anda en el Moto g84 sin root. Con el celular conectado por depuración inalámbrica llegan la ocupación del bus de la GPU y de los shaders, la frecuencia media de la GPU, los fragmentos sombreados por segundo, los bytes leídos y escritos por segundo y las esperas de textura (con uso normal del celular, picos de 1,7 GB/s leídos y 0,7 GB/s escritos). Trace y Snapshot todavía no se probaron.
  - **Quién captura:** el profiler se maneja a mano. El corredor para en `p9sdp`, dice qué feed y qué opciones dejó corriendo y espera a que el usuario avise que terminó de capturar antes de seguir.
  - **Un build aparte, depurable:** las capturas de un cuadro de Vulkan cargan una capa en la app, y Android solo lo permite en apps depurables. Las corridas cronometradas siguen con el build de siempre.
  - **Una fase del corredor que deja la app en una situación** (`node tools/t3/run3.mjs p9sdp <feed> <opciones>`): abre la feed con las opciones pedidas, a 60 Hz, y desliza con los mismos arrastres en bucle hasta que se la corte, sin medir. Mientras, se captura.
  - **Qué se captura,** en Toda extrema, con la base y con `vlclear`:
    1. **Realtime** (contadores de la GPU, unos 20 s): ocupación y frecuencia de la GPU, ocupación de los shaders, fragmentos sombreados, bytes leídos y escritos por segundo y esperas de textura. No necesita el build depurable.
    2. **Trace** (unos 2 s): las etapas de cada pasada (repartir en mosaicos, dibujar en el mosaico, cargar y guardar memoria), para ver cuánto de la pasada de capas es cargar y guardar.
    3. **Snapshot** (un cuadro): cada llamada de la pasada principal con su tiempo y, si el driver lo informa, las estadísticas de cada variante del shader (registros e instrucciones).
  - **Se anota** lo que no ande en este celular (las estadísticas de los shaders dependen del driver; alguna función podría pedir root) y se sigue sin eso.
  - **Cómo leerlo:** según las capturas del atlas, cargar y guardar las capas mueve unos 85 MB por cuadro en Toda extrema (unos 5 GB/s a 60 fps). Si los bytes leídos y escritos de la base andan en ese orden, bajan mucho con `vlclear` y la carga de la pasada de capas desaparece del Trace, queda confirmado por qué pesaba; si la base ya mueve mucho menos, el Adreno comprimía lo vacío. Si las variantes que más pintan usan bastante más registros que la plana, `vsplit` puede rendir más que su techo medido: una variante más chica también deja entrar más grupos de píxeles a la vez, y eso el modelo de costo no lo cuenta.
- **Aprueba** si, en el Moto g84, a 60 Hz, Mezclada y Toda extrema van a 60 fps con menos del 5 % de cuadros perdidos, y la verificación aprueba. A 120 Hz se anota.
- **Cómo leerlo:**

  | Si… | Entonces… |
  |---|---|
  | `vlclear` baja la pasada de capas más de 1 ms | Se queda: las capas pesaban por cargar la memoria, no por lo que se pinta. |
  | `vlclear` casi no la baja | El Adreno ya comprimía lo vacío: lo que cuesta es pintar las capas y volver a leerlas. Para eso queda `vknock`. |
  | `vknock` alcanza a la mayoría de las capas y baja la GPU | Se queda. Las capas con más piezas siguen en la página de capas. |
  | Los fragmentos que no pintan nada pasan del 15 % de la pasada principal | Se recorta en la CPU donde están, con la regla de pocas piezas. Si no, no se recorta más. |
  | El dispositivo no tiene sombreado variable | Se anota. Queda para iOS y para los celulares que lo tengan; en este no hay fragmentos más grandes. |
  | `vdyn` lleva el p95 por debajo de 16,7 ms sin pasar la mayor parte del tiempo a 0,9 | Se queda, como red para los picos. |
  | El techo de `vsplit` es menor que 0,5 ms | No se hace: no vale la complejidad. |
  | `vsplit` baja la GPU pero la CPU del hilo de render pasa de 4 ms | Se separan menos pedazos (solo los más grandes) o solo lo que se calcula al armar (los centros planos). |
  | Todas juntas llegan a 60 fps en Toda extrema | Barridos; con ellos se decide la tecnología. El límite por post sigue siendo el último recurso. |
  | No llegan | Lo decide el modo Claude, con el desglose del Fondo y los fragmentos que quedan. |
- **Entregable:** una sección nueva en `docs/spike-mobile-skia.md` ("Novena prueba") con los diagnósticos, lo que aporta cada parte y todas juntas, los barridos si se corrieron y una recomendación: qué partes quedan y si el renderer propio se adopta.

#### Lo que se transforma en el Fondo, a baja resolución (diseño; se valida con la décima prueba)
Completa "Lo desenfocado, a baja resolución", que ya pedía dibujar ahí la transformación del Fondo en vivo: `vlow` lo hizo solo con las figuras que no se transforman. Mientras el Fondo de un post pasa al del siguiente, cada figura desenfocada que cambia de forma ya se arma en una grilla gruesa, pero después se pinta a la resolución de la pantalla. Son 3,1 pantallas por cuadro en Toda extrema y 4,3 en Varios, de unas 12 en la pasada principal.
- **Qué cambia** (opción `vlowm`, sobre `vlow`): las figuras desenfocadas que se transforman entran en los tramos a baja resolución igual que las quietas, tanto las que se desenfocan en vivo como las que se aproximan con las cajas del atlas por ser muy grandes. El orden de pintado no cambia.
- **Más tramos seguidos:** hoy una figura que se transforma corta el tramo. Con `vlowm`, en las feeds donde todo el Fondo es desenfocado queda un solo tramo, que se pasa a la pantalla con una sola caja.
- **Cuándo conviene:** un tramo va a baja resolución si tiene dos figuras o más y la suma de sus áreas en pantalla es mayor que la de la caja que lo pasa a la pantalla. Si no, pintarlo dos veces no ahorra nada.
- **Resolución:** ¼ de la pantalla, o más si el desenfoque más chico del tramo lo pide: al menos 2,5 puntos por desvío, como la grilla gruesa. El código usa siempre ¼ en el Fondo.
- **Lo que sigue a resolución completa:** lo nítido, y las figuras que recortan o están recortadas por otra.
- **El orden de las pasadas no cambia:** el desenfoque en vivo ya se hace antes que la pasada de baja resolución, que es la que pasa a leerlo.
- **Sin cargar memoria en el desenfoque en vivo** (opción `vsclear`): las pasadas que desenfocan limpian solo una parte de su textura, y la GPU trae de la memoria el resto de cada mosaico, que no se usa (0,4 ms por cuadro en la transición). Pasan a limpiar la textura entera.
- **Cuánto se espera:** en el lugar medido con Trace (ver "8. Trace con Snapdragon Profiler" en la novena prueba de `docs/spike-mobile-skia.md`), la transformación cuesta 5,5 ms de GPU por cuadro, 5,0 de ellos en la pasada principal. Entre los dos cambios, estimo recuperar unos 4 ms en los cuadros de la transformación.

#### Lo que queda fuera de la pantalla (diseño; se mide en la décima prueba)
"Sin lo invisible" ya pedía no dibujar lo que queda fuera de la pantalla, y el renderer propio lo hace solo en parte: saltea los posts enteros y arma las capas y los tramos a baja resolución solo con lo que entra en la pantalla. Faltan dos cosas (opción `vscr`):
- **Los elementos de un post que se ve a medias:** si la caja de un elemento queda entera fuera de la pantalla (o del rectángulo de su capa, si se arma antes del cuadro), no se recorta contra la tarjeta ni se manda. Hoy pasa por todo el trabajo de la CPU aunque no se vea.
- **Las figuras del Fondo:** la que queda entera fuera de la pantalla no se desenfoca en vivo, no se dibuja y no cuenta para armar un tramo a baja resolución. Lo de adentro de un contenedor se revisa por separado.
- **La caja** es la que ya se calcula para juntar dibujos (`opRect`), con su margen de 1 dp, para no perder un borde suavizado.
- **Lo que cruza el borde de la pantalla no se recorta en la CPU:** la GPU ya corta los triángulos ahí antes de pintar, así que ningún píxel de afuera llega al shader.
- **Cuánto se espera:** menos CPU en el hilo de render (recortar contra la tarjeta llevaba 2,1 ms por cuadro en Toda extrema y 3,1 en Varios en la octava prueba, con las tres juntas). En la GPU, poco: procesar y repartir todos los vértices del cuadro lleva unos 0,8 ms, y dibujar el desenfoque en vivo, 0,5.

#### Décima prueba de rendimiento (hecha: no aprobó)
- **Resultado** (17 de diciembre de 2026, Moto g84; detalle en `docs/spike-mobile-skia-10.md`): no aprueba, por los posts vacíos. Con `vlowm` y `vscr`, a 60 Hz y a resolución completa, los cuadros perdidos quedan en 0,6 % en Toda extrema, 0,8 % en Varios y 0,2 % en Mezclada, pero Toda extrema tiene 4 posts vacíos (mediana de 3; el límite es 2) y Mezclada, 2. La verificación aprueba; `vsclear` y `vscr` solo con el ruido de la captura (difieren de la base en hasta 15 píxeles de 1 nivel, y la base contra sí misma, en hasta 40).
  - **`vlowm`:** en los cuadros de la transformación, la GPU de Toda extrema baja de 15,4 a 11,9 ms (la pasada principal, de 11,2 a 6,8), y los cuadros perdidos de 4,6 a 0,7 % (Varios, de 7,9 a 1,2 %). Con la app parada a mitad de una transformación, la transformación suma unos 0,3 ms de GPU, contra los 5,5 de Trace en la novena.
  - **`vsclear`:** empeora (la pasada de desenfoque sube de 0,47 a 0,66 ms en Toda extrema, y se pierden más cuadros). Se descarta.
  - **`vscr`:** baja el trabajo del hilo de render 0,3 a 0,4 ms en Toda extrema y Varios, sin subir la GPU. Un tercio de los elementos de los posts de Toda extrema queda entero fuera de la pantalla; ninguna figura del Fondo.
  - **La causa (paso 1, corrido aunque los cuadros perdidos ya aprobaban, a pedido del usuario):** con `vlowm`, la transformación ya no hace perder cuadros (con y sin ella, 0,6 %). Lo que queda viene de la carga: sin carga, 0,3 %; con una carga falsa del mismo tamaño (13,2 MB/s), 1,2 %; esos cuadros no son de la GPU ni de la CPU del hilo de render. Pausar la carga mientras el Fondo se transforma (`upwait`) no mejora (0,8 %).
  - **Los posts vacíos vienen del tope del atlas:** con 48 MB, los posts de Toda extrema no entran, el armado los suelta y los vuelve a armar, y una mejora en curso (un post pasando a resolución completa) no deja empezar a tiempo el borrador del que viene (19 de 58). Con 256 MB (el tope del paso 1, y 3 corridas aparte de Mezclada y Varios) no hubo ningún post vacío en las tres feeds, con los cuadros perdidos entre 0,2 y 1,3 %, unos 500 MB de memoria de la GPU en Toda extrema y Varios, y 10 a 13 MB/s subidos.
  - **A 120 Hz:** los Ejemplos a 117 fps y Mezclada a 102,3; Toda extrema y Varios no entran (la GPU, 11 ms).
  - **No se hicieron** los barridos (no aprobó) ni las capturas con Trace (son a mano).
  - **Revisión de los datos crudos** (modo Claude, 17 de diciembre): con 48 MB, casi todos los posts de Toda extrema se armaron reducidos (ninguno completo) y cada post se armó unas 2 veces (en Mezclada, 3). Con 256 MB, 8 o 9 de 22 siguen reducidos y lo completo tarda unos 4 s. Los posts vacíos de los lanzamientos se habían contado con otra cuenta: Varios con 256 MB tiene de 19 a 23. Los cuadros perdidos se sostienen con los posts completos.
  - **Lo que se decidió después:** se adoptan `vlowm` y `vscr`. El armado se revisa y se mide en la undécima prueba (ver "El armado del atlas, revisado" y "Undécima prueba de rendimiento").
  - **Recomendación del informe:** adoptar `vlowm` y `vscr`; el cuadro del renderer propio cumple a 60 Hz. Lo que falta son los posts vacíos: un tope del atlas más grande (con 256 MB cumple el criterio) o cambiar el armado para no subirlo tanto (interrumpir una mejora cuando un post va a entrar vacío, o los borradores antes que las mejoras). Lo decide el modo Claude.

Objetivo: saber si `vlowm` y `vsclear` alcanzan para aprobar a resolución completa (y, después, cuánto suma `vscr`) y, si no alcanzan, si lo que queda es la carga de los posts nuevos.
- **Lo que ya se sabe** (17 de diciembre, con Trace): con la app quieta, los mismos posts en el mismo lugar y sin cargar nada, la GPU tarda 18,0 ms por cuadro con la transformación y 12,5 sin ella, y se pierde el 27 % de los cuadros contra ninguno. La transformación sola alcanza para perderlos; ni la carga ni tener dos posts a la vista lo explican. Es un solo lugar de la feed, y no descarta que la carga sume al deslizar.
- **Orden:** primero el paso 2 y después el 2b. **El paso 1 se corre solo si ninguno de los dos aprueba.**
- **Alcance:** en la rama `spike/mobile-skia`, solo en Android, con Vulkan. La base es `vhue`, `vlow`, `vcardc`, `vsmall`, `vlaymesh` y `vwarm`, con los arreglos 1 y 3, a resolución completa (sin `vdyn` ni `vdynfs`). Una fase nueva del corredor (`node tools/t3/run3.mjs p10`) guarda en `results/t10`, con las tablas en `resumen-10.md`.
- **Antes de medir** (cambios en la app y en las herramientas):
  1. **Un registro por cuadro**, para todos los cuadros de la corrida (hoy se guardan solo los primeros 30 perdidos y las cuentas no se cruzan): tiempo, posición del scroll, cuánto tardó en mostrarse, GPU total y por pasada, CPU del hilo de render (nodos, grabar, enviar y presentar por separado), si el Fondo se transforma y con cuántas figuras, KB subidos, si los hilos de armado estaban trabajando y cuántos posts hay en pantalla. Los tiempos de la GPU llegan dos cuadros después: se anotan en el cuadro al que corresponden. Se guarda en memoria reservada al empezar y se escribe al terminar.
     - **Por qué se perdió cada cuadro**, calculado con ese registro. Para eso se suman cuánto esperó el hilo de render a la GPU y a un búfer libre, y su tiempo de CPU real (`CLOCK_THREAD_CPUTIME_ID`) además del de reloj. Los motivos: **GPU** (ese cuadro o el anterior pasó los 16,7 ms), **CPU** (el hilo trabajó de más), **sin núcleo** (el tiempo de reloj del trabajo es mucho mayor que el de CPU: otro hilo, por ejemplo los de armado, le sacó el núcleo) o **pantalla** (nada de lo anterior).
  2. **La tabla cruzada:** cuadros perdidos según transformación (sí o no) × subida (sí o no) × armado en curso (sí o no) × uno o más posts en pantalla.
  3. **Los posts vacíos:** de cada uno, cuál fue, cuánto tardó su borrador y qué estaba haciendo la cola de armado cuando entró en pantalla.
  4. **El Fondo desglosado, corregido:** lo desenfocado en total y, adentro, cuánto va a baja resolución y cuánto se transforma.
  5. **Lo que queda fuera de la pantalla:** cuántos elementos de los posts y cuántas figuras del Fondo hay por cuadro en total, y cuántos quedan enteros afuera. Se cuenta también sin `vscr`.
- **Pasos** (a 60 Hz):
  0. **Verificación.** Lo de siempre: la cuenta del shader de vértices contra `animOut()`, y la imagen de la base y de `vlowm` contra el cuadro de Skia con el criterio de los bordes, en Mezclada, Toda extrema y Varios a 10 %, 45 % y 80 % del scroll. Además, `vlowm` contra la base en tres momentos de una transformación (a un cuarto, a la mitad y a tres cuartos): la diferencia media en las zonas desenfocadas, como mucho 2 niveles. `vsclear` y `vscr` no cambian ningún píxel; `vscr` se revisa además con un post entrando por abajo y otro saliendo por arriba. Si falla, se para.
  1. **Cuál es la causa** (solo si los pasos 2 y 2b no aprueban), con la mejor combinación de los dos. Cuatro corridas que cruzan las dos cosas, 3 veces cada una, de 30 s:

     | | Con transformación | Sin transformación (`nomorph`) |
     |---|---|---|
     | **Con carga:** Toda extrema, como siempre | A | B |
     | **Sin carga:** los 3 posts de Toda extrema que están entre 3000 y 4450 dp (donde más se perdía), ida y vuelta, ya armados y subidos antes de empezar | C | D |

     En C y D no se sube ni se arma nada durante la medición: se comprueba con el registro. Las cuatro van con el mismo tope del atlas, el que haga falta para que entren los 3 posts.

     Además, tres controles:
     - **E, carga sin posts nuevos** (opción `upfake`): C, mientras los hilos de armado vuelven a armar esos mismos posts y los suben a una página que no se dibuja, con los mismos KB por segundo que A. Lo que se ve es igual que en C: si se pierden más cuadros, es la carga. 3 corridas de 30 s.
     - **F, la carga corrida de lugar** (opción `upwait`): A, con el armado y las subidas en pausa mientras el Fondo se transforma, salvo que un post fuera a entrar vacío. Si las pérdidas siguen en la transformación, no es la carga. Si sirve, además es un arreglo posible. 3 corridas de 30 s.
     - **Parado a mitad de camino:** sin deslizar y sin cargar nada, en los dos lugares donde más se perdía (entre 3000 y 3500 dp y entre 3800 y 4450 dp), al 0, 25, 50 y 75 % de la transformación, con ella y con `nomorph`, 10 s cada uno. En pantalla hay los mismos posts en los dos casos, así que la diferencia de GPU es lo que cuesta la transformación, sin que se mezclen ni la carga ni tener dos posts a la vista.
  2. **Los dos cambios:** la base, la base con `vlowm`, y con `vlowm` y `vsclear`, en Toda extrema, Varios y Mezclada: 3 corridas de 30 s con lanzamientos de cada una, intercaladas.
     - **2b. Lo que queda fuera de la pantalla:** la mejor combinación del paso 2, sin y con `vscr`, en las mismas tres feeds: 3 corridas de 30 s con lanzamientos de cada una, intercaladas. Se corre siempre, apruebe o no el paso 2.
  3. **Los Ejemplos con la mejor combinación** a 60 Hz, y las cuatro feeds con ella a 120 Hz, una corrida de 30 s cada una.
  4. **Barridos** con la mejor combinación (elementos chicos, grandes y varios en pantalla), a 60 Hz, solo si aprueba.
- **En qué etapa se va el tiempo:**
  - **Por pasada, con el registro por cuadro:** subida, suave, baja, capas y principal, separando los cuadros con y sin transformación, y los perdidos de los demás. En la novena, con la base en Toda extrema, la principal se llevó 9,5 de 13,8 ms y las capas 3,4, pero solo hay medias de toda la corrida.
  - **Con Trace, de Snapdragon Profiler** (a mano, fuera de las corridas cronometradas): da cada pasada y cada etapa (repartir en mosaicos, dibujar, traer y guardar memoria) de cada cuadro. Se captura Toda extrema quieta a mitad de una transformación, con la base, con `vlowm` y con `vlowm` y `vsclear`, en el mismo lugar que la captura A de la novena. Se espera que la pasada principal quede cerca de los 8 ms de la captura B.
    - **Cómo se hace andar:** la versión depurable (`tools/t3/rebuild.sh sdp`), el celular por USB, conectar el profiler **antes** de abrir la app, abrirla con el enlace `soulnetspike3://ver?…` y no con el corredor, y marcar solo "Rendering Stages" en el proceso. Para cambiar de opciones se manda otro enlace sin cerrar la app. Al mismo lugar se llega repitiendo el mismo `adb shell input swipe`.
    - **Se resume** con `python tools/t3/etapas.py <archivos>`, a partir de los CSV exportados.
- **Cómo se comparan las corridas:** la mediana de 3 y la diferencia entre ellas. Una diferencia de GPU menor que la que hay entre las 3 corridas de la base cuenta como ninguna. La pasada de capas, que `vlowm` no toca, sirve de control: si también cambia, cambió la frecuencia.
- **Condiciones:** las de la novena: con el cargador puesto y la batería por encima del 90 %. Se anotan la batería y la temperatura.
- **Aprueba** si, en el Moto g84, a 60 Hz y a resolución completa, en Mezclada y en Toda extrema, la mediana de las 3 corridas de alguna combinación (pasos 2 y 2b) cumple las dos cosas, y la verificación aprueba:
  - **menos del 5 % de cuadros perdidos en la pantalla** (equivale a más de 57 fps);
  - **como mucho 2 posts que entran en pantalla sin nada armado** (*ajustable*).

  Reemplaza a "60 fps con menos del 5 % de cuadros perdidos", que se contradecía: con un 5 % perdido ya son 57 fps. Las pruebas anteriores no se vuelven a juzgar. Las corridas con posts vacíos ya no se repiten: cuentan. Varios y 120 Hz se anotan; **Toda extrema a 120 Hz deja de ser un objetivo** en este celular.
- **Cómo leerlo:**

  | Si… | Entonces… |
  |---|---|
  | B y D pierden mucho menos que A y C | Lo que queda sigue siendo la transformación: mirar con Trace qué pasada la paga. |
  | C y D pierden mucho menos que A y B | La causa es la carga: lo que sigue es el armado y la subida (prioridad de los hilos, subir en los cuadros sin transformación), aunque `vlowm` ayude. |
  | Solo A pierde, y B, C y D no | Es la suma de las dos: alcanza con bajar cualquiera. |
  | Las cuatro pierden parecido | No es ninguna de las dos: mirar en el registro los cuadros con más de un post en pantalla. |
  | E pierde bastante más que C | La carga sola alcanza para perder cuadros. El motivo del registro dice por dónde: **sin núcleo** (bajar la prioridad de los hilos de armado o dejarlos en los núcleos chicos), **GPU** (subir menos por cuadro) o **CPU**. |
  | Con F las pérdidas bajan | Importa que la carga coincida con la transformación: `upwait` se queda como arreglo, si no aumentan los posts vacíos. |
  | Parado, la GPU sube con la transformación y con `nomorph` no | Lo que cuesta es dibujar la transformación, y cuánto: es el techo de lo que puede bajar `vlowm`. |
  | Parado, la GPU es parecida con y sin `nomorph` | Lo que pesa en esos lugares es tener dos posts caros a la vista, no la transformación: lo que sigue son los posts, no el Fondo. |
  | Las corridas y los controles se contradicen | Vale lo medido parado para el costo de la GPU, y el motivo de cada cuadro perdido para la causa. |
  | `vlowm` baja la GPU en los cuadros de la transformación | Se queda. |
  | `vlowm` no la baja | No se queda, y la cantidad de área pintada del Fondo no es lo que pesa. |
  | `vscr` baja la CPU del hilo de render, y la GPU no sube | Se queda, aunque no cambien los fps. |
  | `vscr` no baja la CPU ni la GPU | No se queda: en estas feeds hay poco entero afuera (se ve en la cuenta). |
  | Cumple los cuadros perdidos pero no los posts vacíos | El cuadro está resuelto y falta el armado: se arregla eso, sin tocar más el renderer. |
  | Aprueba | Barridos. Con ellos se adopta el renderer propio y se cierran las pruebas del cuadro. |
  | No aprueba | Lo decide el modo Claude, con la causa del paso 1. El límite por post sigue siendo el último recurso. |
- **Entregable:** un archivo nuevo, `docs/spike-mobile-skia-10.md` ("Décima prueba"), y su fila en el índice de `docs/spike-mobile-skia.md`, con lo que aportan `vlowm`, `vsclear` y `vscr`, en qué etapa se va el tiempo, la causa si se corrió el paso 1 (las cuatro corridas, los tres controles, la tabla cruzada y el motivo de cada cuadro perdido), los posts vacíos y por qué, la CPU y la GPU de cada feed, los barridos si se corrieron y una recomendación: si el renderer propio se adopta.

#### El armado del atlas, revisado (medido en la undécima prueba; lo reemplaza en parte "El atlas en mosaicos")
*22 de diciembre: la undécima prueba no aprobó. Siguen las dos partes por post (punto 1), interrumpir entre cajas (punto 6), `armnat` (punto 10) y los 160 MB. La ubicación de las cajas, el orden de la ventana, los niveles reducidos con su mejora y los lanzamientos (puntos 2 a 5, 7 y 8) y el reparto del tope los reemplaza "El atlas en mosaicos".*

La décima prueba dejó resuelto el cuadro a 60 Hz: lo que falta son los posts vacíos, y vienen del armado, no del renderer. Revisando el código y los datos crudos (ver "Revisión de los datos crudos" en `docs/spike-mobile-skia-10.md`), el armado de la prueba hace trabajo de más y suelta lo que necesita:
- **Reserva lo completo de toda la ventana.** Cada post se ubica de una vez, con sus cajas completas y su borrador, aunque esté a tres posts de distancia. Un post de Toda extrema completo ocupa de 33 a 43 MB, y la ventana (3 posts de cada lado, que se sueltan recién a 5) no entra ni en 256 MB.
- **Suelta antes de reducir.** Si un post no entra, primero suelta todos los posts más lejos que él, también los de la ventana ya armados, y recién después prueba a menos resolución. Lo soltado se pierde aunque después el post igual se arme reducido.
- **Soltar no siempre libera.** Las páginas se comparten entre posts, y una página se libera solo cuando se sueltan todos los suyos. Se puede soltar un post sin ganar memoria, y no se comprueba antes.
- **La mejora rearma el post entero:** también lo desenfocado, que ya estaba en su resolución final, y un borrador nuevo. No se puede interrumpir, puede soltar el post siguiente, y publica el borrador encima de lo que se veía: un post de nivel 1 a 3 se ve más borroso mientras se mejora.
- **El borrador se reserva junto con lo completo,** así que no se puede quedar uno sin el otro.
- **Los arreglos de páginas de la GPU crecen copiándose enteros** en un cuadro (la imagen vieja y la nueva conviven) y no achican nunca. Con 48 MB de tope, la GPU ya reserva 160 MB para el atlas (8 páginas de color y 8 de un canal); con 256, 321. Si no hay capa, la subida se descarta sin avisar.
- **Resultado:** con 48 MB, casi todos los armados de Toda extrema salen reducidos, y cada post se arma unas 2 veces (en Mezclada, 3). Con 256 MB, una vez, pero 8 o 9 de 22 armados de Toda extrema siguen reducidos, y lo completo tarda unos 4 s.

Lo que cambia (opción `arm2`):
1. **Dos partes por post, cada una con su lugar.** El borrador: lo nítido a ¼ y lo desenfocado, que ya queda en su resolución final y no se vuelve a dibujar. Lo completo: lo nítido a resolución completa. Se ubican, se sueltan y se cuentan por separado.
2. **Bajar a borrador en lugar de soltar.** Para hacer lugar se suelta primero lo completo de los posts que no se ven, empezando por el más lejos y, a igual distancia, por el que queda detrás en la dirección del scroll. Lo completo de un post solo se suelta para algo de prioridad más alta (punto 5): lo de los posts que ya pasaron se conserva mientras no haga falta el lugar, y es lo primero que se suelta. El borrador de un post se suelta solo cuando el post sale de la ventana (a más de 4 posts de los que se ven). Un post de la ventana nunca queda vacío.
3. **Los huecos se vuelven a usar.** "Una página llena no se vuelve a escribir" era por Skia: escribir en una superficie cuya imagen está en uso copiaba la textura entera. En el renderer propio, la subida es una copia a una parte de la capa, ordenada con los cuadros anteriores por la barrera de la cola de la GPU. Entonces, al soltar una parte, sus cajas vuelven a los huecos de su página, y una página vacía se libera. Lo soltado se libera en la cola después del cambio que deja de usarlo, así el orden lo garantiza la cola. Cada subida lleva el id de su lugar: si el lugar se soltó mientras la caja se dibujaba (y quizás ya lo ocupa otra), la subida se descarta. Hoy eso se hace por página.
4. **Soltar solo si alcanza.** Antes de soltar algo, se prueba ubicar con una copia de los huecos como si ya estuviera suelto. Se suelta de verdad solo si con eso entra.
5. **La ventana, en MB y con prioridades.** Lo que se busca es que cada post entre en la pantalla con lo completo: el borrador es la red para cuando lo completo no llega a tiempo, no el camino normal. El tope se reparte en este orden:
   1. el borrador de los posts que se ven y de los dos siguientes en la dirección del scroll;
   2. lo completo de los que se ven, del más cerca del centro al más lejos;
   3. lo completo del siguiente en la dirección del scroll;
   4. el borrador de los demás de la ventana, hasta 3 posts de cada lado, primero en la dirección del scroll;
   5. lo completo del segundo siguiente en la dirección del scroll, si entra.

   Lo completo del siguiente va antes que los borradores más lejos: un borrador pesa 2 o 3 MB y se arma rápido, pero lo completo de un post de Toda extrema lleva segundos y tiene que empezar en cuanto terminan los que se ven. Lo que no entra no se arma. Si no entra lo completo de un post que se ve, aun soltando todo lo de prioridad más baja, se arma reducido, con los niveles de siempre.
6. **Interrumpir entre cajas.** Después de cada tanda de cajas (de a tantas como hilos), el armado vuelve a elegir qué hacer, con ese orden. Lo que bajó de prioridad queda en pausa con lo que ya subió; si se suelta, se cancela. Ninguna tarea larga tapa un borrador.
7. **La mejora, de a cajas.** Un post reducido que se ve se mejora armando solo las cajas que cambian de nivel, en lugares nuevos. Cada caja pasa a la nueva cuando está subida, y la vieja se suelta después. Nunca se publica algo más borroso que lo que se ve.
8. **Lanzamientos:** al soltar el dedo, la app calcula dónde va a frenar el scroll (ver "Orden y anticipación"). El borrador de ese post y del anterior toma la prioridad 1, y lo completo del post donde frena, la 2. Los que se pasan de largo se arman solo si sobra tiempo.
9. **Nada dos veces sin haberse soltado:** cada caja se dibuja una sola vez por nivel mientras su parte (el borrador o lo completo) sigue armada. Volver a armar una parte que se soltó para hacer lugar no es un error: con el tope es inevitable al volver hacia atrás (lo completo de los posts que ya pasaron es lo primero que se suelta, punto 2). Se cuenta aparte, y lo que se ve de eso (un post que vuelve a entrar sin lo completo) ya lo cuenta el criterio de los posts que entran sin lo completo.
10. **La caja, terminada en código nativo** (opción `armnat`). Hoy, después de que Skia dibuja una caja en un hilo de armado, lo demás corre en JavaScript:
    - los píxeles se leen a un arreglo de JavaScript;
    - se recorren para calcular la malla (`meshOf`) y el centro opaco (`occOf`);
    - se cortan en tiras copiándolos, y se copian otra vez para pasarlos a Skia;
    - la caja vuelve al hilo de JS, que está cargado (prepara los posts y junta basura 4 o 5 veces por segundo), y él la manda a la cola del hilo de render, donde se copia una tercera vez.

    Hermes no tiene JIT: recorrer los píxeles de una caja grande puede llevar decenas de ms. Una caja tarda 1 a 1,4 ms de mediana y 11 a 24 ms en el p95 (traza de la prueba rápida, antes de la cuarta); *a confirmar con el desglose de la undécima prueba*.
    - **En su lugar:** una sola función del módulo nativo (C++, en `SpikeFeed.h`), que el hilo de armado llama con la superficie ya dibujada. Lee los píxeles, calcula la malla y el centro opaco con los mismos algoritmos de `mesh.js` (dan exactamente lo mismo) y pone las tiras en la cola del hilo de render, con su página y su lugar. A JavaScript vuelven solo la malla y el aviso de que terminó.
    - **El orden se mantiene:** las tiras entran en la cola antes del cambio de la caja (`spr`) o del programa, que el hilo de JS manda recién con ese aviso.
    - **Menos basura en JavaScript:** los píxeles ya no pasan por arreglos de JavaScript.
    - **Lo que sigue en JavaScript, por ahora:** dibujar la caja (cada llamada a Skia cruza a C++ por JSI), preparar el post y ubicar las cajas (MaxRects). Preparar el post sale de `packages/model` y de `draw.js`, el mismo dibujo que la web: pasarlo a C++ lo duplicaría, con el riesgo de que el post se vea distinto (principio 4). Los tres se miden con el desglose; si alguno pesa, se decide después.
    - **No en Rust:** el módulo nativo ya es C++, y Rust sumaría otra cadena de compilación sin ser más rápido.

El tope (B):
- **160 MB en el Moto g84, reservados al empezar y repartidos por clase:** 7 páginas de color (112 MB) y 12 de un canal (48 MB), unos dos tercios para color, como se usó en Toda extrema con 256 MB. El tope pasa a contarse por clase y es igual a lo reservado: los arreglos no crecen durante el scroll. La app sabe cuántas páginas hay de cada clase, y si al motor le falta una capa, lo cuenta en lugar de descartar en silencio.
- **Qué entra** (estimado): lo completo de los dos posts que se ven en Toda extrema (67 a 85 MB), lo completo del siguiente (33 a 43 MB) y unos 7 borradores de 2 a 3 MB cada uno.
- **La memoria de la GPU no sube:** es lo mismo que la GPU ya reserva hoy para el atlas con 48 MB de tope (160,5 MB).
- **Con 128 MB** (6 páginas de color y 8 de un canal) entran lo completo de los dos que se ven y los borradores, sin lo completo del siguiente. Se mide también.
- *Pendiente:* el tope para cada celular, según su memoria. Por ahora, el del Moto g84.

El borrador sigue: sin él, un post de Toda extrema tarda de 2 a 4 s en poder mostrarse, y un post pasa por la pantalla en menos de 1 s al deslizar. Lo que cuesta, por construcción:
- **En el cuadro:** nada. Se dibujan las mismas cajas; cambian sus coordenadas en el atlas.
- **En la memoria y la subida:** como mucho 1/16 más que lo nítido (solo las cajas nítidas de más de 64 px).
- **En la CPU de los hilos de armado:** más de 1/16, porque cada caja tiene un costo fijo (los trazos, el texto y la malla) que se paga dos veces. No está medido por separado; lo mide la undécima prueba.

#### Undécima prueba de rendimiento (hecha: no aprobó)
- **Resultado** (20 y 22 de diciembre de 2026, Moto g84; detalle en `docs/spike-mobile-skia-11.md`): no aprueba. La verificación de la imagen da diferencias de 1 a 3 niveles, que el criterio no admitía. En rendimiento, solo cumple sin borrador, con 160 MB y `armnat`: Toda extrema pierde 0,5 % de los cuadros, con 2 posts vacíos de 24 y ninguno sin lo completo. Con borrador, 13 de 24 entran sin lo completo. Pero sin borrador Varios tiene 30 posts vacíos de 50, y los lanzamientos de Toda extrema pasan de 9 a 18. 128 MB no alcanzan. `armnat` baja la CPU de armado de 30,7 a 17,0 s en Toda extrema.
- **Revisión de los datos crudos y del código** (modo Claude, 22 de diciembre):
  - **Los lanzamientos empeoraron con `arm2`:** en Toda extrema, el armado de la décima tenía 0 posts vacíos (a menos resolución) y `arm2` tiene 9 con borrador y 18 sin él.
  - **Los hilos de armado esperan más de lo que trabajan:** en Varios figuran ocupados el 75 % y trabajan el 27 %. La cuenta sumaba la espera al hilo de JS.
  - **Los posts que desaparecen al deslizar** (los vio el usuario con la app en `nodraft`) vienen de cómo se elige qué soltar. Las causas están en "El atlas en mosaicos".
- **Lo que se decidió después:** quedan `armnat`, el borrador y los 160 MB; se descarta `nodraft`; en la imagen se aceptan hasta 3 niveles de diferencia. La ubicación y las prioridades se rehacen con "El atlas en mosaicos", que mide la "Duodécima prueba de rendimiento".

Lo que se pidió. Objetivo: saber si el armado revisado (`arm2`), con 160 o 128 MB, deja a Toda extrema y a Mezclada sin posts vacíos, sin perder cuadros, con los posts completos al entrar en la pantalla y sin armar dos veces nada que no se haya soltado. Además, cuánto cuesta el borrador, en qué se va el tiempo del armado y cuánto rinde terminar cada caja en código nativo (`armnat`).
- **Alcance:** en la rama `spike/mobile-skia`, solo en Android, con Vulkan. La base es la elegida de la décima: `vhue`, `vlow`, `vcardc`, `vsmall`, `vlaymesh`, `vwarm`, `vlowm` y `vscr`, con los arreglos 1 y 3, a resolución completa y a 60 Hz. Una fase nueva del corredor (`node tools/t3/run3.mjs p11`) guarda en `results/t11`, con las tablas en `resumen-11.md`.
- **Antes de medir** (cambios en la app y en las herramientas):
  1. **`arm2`,** con el tope por clase reservado al empezar (`cap=128` o `cap=160`). Sin `arm2`, el armado de la décima, para comparar en la misma tanda.
  2. **`nodraft`:** con `arm2`, sin borrador (lo nítido se arma directo a resolución completa). Es el control del costo del borrador.
  3. **`armnat`:** con `arm2`, cada caja terminada en código nativo (punto 10 de "El armado del atlas, revisado").
  4. **Contadores del armado,** por corrida y por parte (borrador, completo y mejora):
     - cajas dibujadas, y cuántas se dibujaron otra vez en el mismo nivel, separadas en dos: las de una parte que se había soltado (y si fue al volver hacia atrás) y las de una parte que seguía armada;
     - partes soltadas, cuántas se volvieron a armar y cuántas sueltas no hicieron lugar;
     - MB subidos y tiempo de CPU de los hilos de armado;
     - páginas usadas por clase, la ocupación, cajas que no entraron en un hueco y abrieron página, y veces que a una clase le faltó lugar con lugar en la otra;
     - capas que le faltaron al motor, y veces que la mejora publicó algo más borroso que lo que se veía.
  5. **Por post:** cuándo entró en la ventana, cuándo llegó su borrador, cuándo se vio, cuándo empezó y cuándo llegó lo completo y cuándo llegó al centro; cuánto estuvo en pantalla sin lo completo (en total y en el centro), y con qué nivel se vio en el centro.
     - **Si entró completo:** un post entra cuando se ve el primer píxel de su tarjeta. Si en ese momento le falta alguna caja nítida a resolución completa (tiene borrador o está reducido), entró sin lo completo.
     - **Por qué no entró completo:** lo completo no había empezado (no había lugar, o tenía otra cosa por delante), empezó tarde (cuando el post ya estaba por entrar) o empezó a tiempo y no terminó (el armado no llega).
  6. **Los posts vacíos y los que entran sin lo completo, con la cuenta del registro por cuadro,** en los arrastres y en los lanzamientos (en la décima, los lanzamientos se contaron con otra). Los arrastres, a la misma velocidad que en la décima.
  7. **El desglose del armado,** con marcas en la traza y tiempo de CPU por paso: de cada caja, dibujarla, leer los píxeles, la malla y el centro opaco, cortar y copiar, y la espera hasta que el hilo de JS la recibe; de cada post, prepararlo y ubicar sus cajas; y cuánto tiempo trabaja cada hilo de armado en la corrida.
- **Pasos:**
  0. **Verificación.** Si falla, se para.
     - **La imagen:** con `arm2` y todo armado, en los 24 lugares de la décima, contra el armado de la décima: ningún píxel distinto, más allá del ruido de la captura (la base contra sí misma).
     - **Los huecos:** 3 minutos de ida y vuelta en Toda extrema con 128 MB, para que se suelte y se vuelva a ocupar mucho; después, las mismas capturas, iguales a las de la feed recién abierta. Así se comprueba que un hueco que se vuelve a usar no deja restos.
     - **`armnat`:** la malla y el centro opaco salen exactamente iguales a los de `mesh.js`, en todas las cajas de las tres feeds.
  1. **El armado:** Toda extrema, Mezclada y Varios; el armado de la décima con 48 MB, `arm2` con 128 MB y `arm2` con 160 MB. 3 corridas intercaladas de 30 s con lanzamientos de cada una.
  2. **Lo nativo y el borrador:** con `arm2` y el mejor tope del paso 1, en Toda extrema y Mezclada: con `armnat`, y con la mejor de las dos sin borrador (`nodraft`). 3 corridas intercaladas de 30 s de cada una.
  3. **La mejor combinación a 120 Hz,** en los Ejemplos y en Mezclada. Una corrida de 30 s cada una.
  4. **Barridos** con la mejor combinación (elementos chicos, grandes y varios en pantalla), a 60 Hz, solo si aprueba.
- **Condiciones:** las de la décima: el cargador puesto y la batería por encima del 90 %. Se anotan la batería y la temperatura.
- **Aprueba** si, en el Moto g84, a 60 Hz, en Mezclada y en Toda extrema, la mediana de las 3 corridas de alguna combinación con `arm2` cumple todo esto, y la verificación aprueba:
  - menos del 5 % de cuadros perdidos en la pantalla;
  - como mucho 2 posts vacíos en los arrastres (*ajustable*);
  - como mucho 2 posts que entran en la pantalla sin lo completo (con borrador o reducidos) en los arrastres (*ajustable*; lo ideal es ninguno);
  - ningún post reducido en el centro de la pantalla;
  - ninguna caja dibujada otra vez en el mismo nivel sin que su parte se haya soltado, y ninguna mejora que publique algo más borroso. Las que se vuelven a armar después de soltarse no cuentan acá: se anotan, y si el post vuelve a entrar sin lo completo, cuenta en el criterio de arriba.

  Se anotan, sin ser criterio: los lanzamientos (los posts que se pasan de largo pueden verse con borrador; se anota si el post donde frena tiene lo completo al frenar), Varios, el tiempo en pantalla sin lo completo y 120 Hz.
- **Cómo leerlo:**

  | Si… | Entonces… |
  |---|---|
  | Aprueba con 128 MB | Queda 128: menos memoria. |
  | Aprueba con 160 MB y no con 128 | Queda 160. |
  | Sin borrador hay más posts vacíos | El borrador se queda. |
  | Sin borrador, los mismos posts vacíos y menos cuadros perdidos o menos CPU de armado | Con esta ventana el borrador sobra: se arma solo cuando lo completo no llega a tiempo. |
  | Con borrador y sin él se pierden los mismos cuadros | El borrador no cuesta cuadros; se decide por los posts vacíos. |
  | Quedan posts vacíos | El registro de cada post dice si fue por tiempo (el borrador no llegó: anticipar más) o por lugar (no entró: los huecos o el tope). |
  | Entran posts sin lo completo porque no había empezado | Falta lugar o prioridad: el tope, o el orden de la ventana. |
  | Entran posts sin lo completo porque empezó tarde | Falta anticipación: empezar lo completo del siguiente antes, según la velocidad del scroll. |
  | Entran posts sin lo completo porque no terminó a tiempo | Falta velocidad del armado: lo que rinda `armnat`, y el desglose dice qué sigue (un tercer hilo, la caché en disco). |
  | Al volver hacia atrás, los posts entran sin lo completo porque se soltó | El tope no alcanza para conservar lo de atrás: lo que sigue es guardar lo completo soltado para volver a subirlo sin dibujarlo (la caché en disco, punto 5 de "Cliente: armar sin tirones"). |
  | A una clase le falta lugar con lugar en la otra | Se cambia el reparto. |
  | Muchas cajas no entran en los huecos y abren página, con la ocupación baja | Los huecos no alcanzan: páginas de un solo post para lo completo. |
  | Los lanzamientos siguen con muchos posts vacíos | Lo que sigue es la caché en disco y compartir formas iguales (punto 5 de "Cliente: armar sin tirones"). |
  | `armnat` baja la CPU de los hilos de armado y adelanta lo completo | Se queda. |
  | Con `armnat`, lo que más tarda de una caja es dibujarla (las llamadas a Skia) | Lo que sigue es dibujar cada caja con una sola llamada nativa (*a diseñar*). |
  | Los hilos de armado trabajan menos de la mitad del tiempo y lo completo igual tarda | No falta velocidad, falta reparto: menos esperas entre tandas, o un tercer hilo. |
  | Ubicar las cajas de un post (MaxRects) pasa de 5 ms | Se pasa a C++. |
  | Aprueba | Barridos. Con ellos se adopta el renderer propio y se cierran las pruebas del cuadro. |
  | No aprueba | Lo decide el modo Claude. El límite por post sigue siendo el último recurso. |
- **Entregable:** un archivo nuevo, `docs/spike-mobile-skia-11.md` ("Undécima prueba"), y su fila en el índice de `docs/spike-mobile-skia.md`: los posts vacíos y por qué, los posts que entraron sin lo completo y por qué, los reducidos y el tiempo en pantalla sin lo completo, los contadores del armado, cuánto cuesta el borrador, el desglose del armado y lo que rinde `armnat`, la CPU y la GPU de cada feed, la memoria, los barridos si se corrieron y una recomendación: si se adopta el renderer propio.

#### El atlas en mosaicos (medido en la duodécima prueba; se queda)
Reemplaza la ubicación de cajas y las reglas de "El armado del atlas, revisado". Siguen de ahí las dos partes por post (el borrador y lo completo), la interrupción entre cajas y `armnat`. Opción `arm3`; `arm2` queda solo para comparar.

**Por qué.** La undécima prueba dejó tres problemas en el armado, y el usuario vio otro más usando la app: posts que desaparecen mientras se desliza. Revisando el código y repitiendo los gestos en una simulación con el armado real (`arm2.js`), las cajas reales de las tres feeds y los tiempos medidos en el celular:
- **Un lanzamiento suelta lo que se está viendo.** En `tasks()`, lo completo del post donde va a frenar el scroll se agrega con `vis` en verdadero (el tercer argumento de `add`, que tenía que ser `ifFits`). Queda por encima de los posts que se ven y puede soltar lo completo de ellos. Cada vez que se levanta el dedo con algo de velocidad cuenta como lanzamiento, así que pasa también en deslizamientos cortos. Sin borrador, soltar lo completo saca el post entero de la pantalla.
- **Subir y bajar en el mismo lugar suelta al vecino.** La prioridad depende de la dirección, que cambia cada vez que entra o sale un post: lo que quedó "detrás" se suelta aunque esté a pocos píxeles de volver a entrar.
- **Lo de Alrededor no cuenta como visible.** Un post se da por fuera de la pantalla cuando sale su tarjeta, pero lo de Alrededor sobresale hasta 290 dp en Toda extrema: se suelta mientras todavía se ve, y se empieza a armar tarde al entrar.
- **El armado decide con una pantalla vieja.** Ubicar las cajas corre en el hilo de JS y lo traba hasta 430 ms; mientras tanto no se entera de qué se ve ni recibe las cajas terminadas. En Varios, los hilos de armado figuran ocupados el 75 % del tiempo y trabajan el 27 %: el resto esperan.
- **El lugar se desperdicia.** Muchas cajas miden más de 1024 px y en una página de 2048 no entran dos a lo ancho. Hay partes que no entran aunque ocuparían el 85 % del espacio o menos. Partir las cajas en pedazos de cualquier tamaño no lo arregla (en la simulación, de 19 a 18 posts sin lo completo de 26): sobran huecos, pero de formas que no sirven.

##### Mosaicos de 256
- **La página** sigue siendo de 2048 × 2048 y se divide en una grilla fija de 8 × 8 mosaicos de 256 × 256. Un mosaico está libre o es de una sola parte (el borrador o lo completo de un post). Nunca se comparte entre partes.
- **Cada caja se parte** en pedazos de hasta 254 × 254 px, más 1 px de margen de cada lado. Donde la caja sigue en otro pedazo, el margen repite el píxel del vecino, para que el filtrado no muestre la unión; en el borde de la caja, es transparente.
- **Los restos** (lo que sobra a la derecha y abajo de cada caja, y las cajas chicas) se juntan en mosaicos de la misma parte.
- **Las máscaras** que recortan lo de adentro de un contenedor (la forma y las letras) **no se parten:** lo de adentro se mueve distinto que ellas, y con una máscara partida habría que cruzar los pedazos de los dos en cada cuadro. Una máscara de más de 254 px ocupa un bloque de mosaicos contiguos de una página. Las chicas van con los restos.
- **La plantilla:** en qué mosaicos y dónde va cada pedazo se calcula **una sola vez por post**, al prepararlo, con mosaicos numerados desde 0, y se guarda con lo preparado. Ubicar una parte es asignarle a cada número un mosaico libre. Más adelante, la de lo que no depende del celular puede venir en el plan de render.
- **Lo preparado de un post se guarda** mientras esté a 6 posts o menos de los que se ven. Volver a armarlo no lo prepara de nuevo (unos 42 ms del hilo de JS).
- **El tope no cambia:** 160 MB en el Moto g84, con otro reparto: **16 páginas de un canal (64 MB) y 6 de color (96 MB)**. Con mosaicos, lo que más ocupa Toda extrema (los dos que se ven, el siguiente completo y diez borradores) son 54 y 92 MB, con las máscaras enteras (*estimado; se confirma en la prueba*). El desperdicio es del 8 % en Toda extrema y de hasta el 14 % en las otras.

##### Lo que se saca
Con mosaicos, saber si algo entra es comparar dos números, y soltar es devolver mosaicos a la lista. Todo esto deja de hacer falta y **se borra**, no queda como opción:
- **MaxRects sobre las páginas:** la lista de huecos (`free`), estirarlos al soltar (`addFree`), rearmarlos exactos (`exactBin`, `makeExact`, `approx`) y buscar el hueco más justo. MaxRects queda solo para juntar los restos adentro de un mosaico, una vez por post, en la plantilla.
- **Probar con copias de los huecos** antes de soltar (`excl`, `cache`, las dos pasadas de `pack`) y volver a ubicar después de soltar (`freedNoRoom`).
- **Las clases de página** (`tierOf`, `tagAdd`, `nD`, `nF`, `posts`) y contar páginas abiertas.
- **La memoria de lo que no entró** (`failMemo`, `freeGen`): volver a preguntar no cuesta nada.
- **Girar cajas** (`rot`, `norot`) y todo lo que lo contempla en la malla, las coordenadas y el dibujo. Sin girar, además, la imagen es la misma siempre.
- **El anillo en cero** alrededor de cada caja (`Skia.Feed.ring`): cada pedazo se sube con su margen, que cubre todo lo que se lee de su lugar.
- **Los niveles reducidos y la mejora** (`FULLQ`, `DLB`, `DLS`, `up`, `dUpList`, `dLevel`, `upGen`). En su lugar, una escala fija por post: lo completo se arma a 1 salvo que ocupe más de un tercio del tope de alguna clase; en ese caso, a la escala más grande de 0,75, 0,5 y 0,35 con la que entra en ese tercio. Se decide una vez, al preparar el post. Ningún post de las tres feeds la necesita.
- **Sin borrador** (`nodraft`): el borrador se queda. Con él, un post que se ve siempre tiene algo que mostrar.

Lo que queda para administrar el espacio: por página, un número de 64 bits con los mosaicos ocupados; por clase, cuántos hay libres. Un bloque para una máscara se busca con operaciones de bits en ese número. Los mosaicos sueltos se toman de las páginas más llenas, para dejar páginas con lugar para bloques. Si hay mosaicos libres pero ningún bloque del tamaño de una máscara, la parte no entra y se cuenta aparte (en la simulación no pasó nunca).

##### Una sola regla de prioridad: la distancia a la pantalla
- **Un post se ve** si se ve cualquier cosa suya: la tarjeta o lo de Alrededor.
- **Nunca se suelta nada de un post que se ve.** Ni para otro que se ve, ni para el destino de un lanzamiento. Es una condición del código que suelta, no un resultado del orden.
- **La distancia** de los demás es cuánto falta deslizar, en dp, para que se vean. La de los que quedan atrás se multiplica por 2, pero solo después de deslizar media pantalla seguida en la misma dirección. Así, subir y bajar en el mismo lugar no cambia nada.
- **El orden:**
  1. el borrador de los que se ven, del más cerca del centro al más lejos;
  2. el borrador del post donde va a frenar un lanzamiento;
  3. el borrador de los dos más cercanos;
  4. lo completo de los que se ven;
  5. lo completo del post donde va a frenar; si no hay lanzamiento, lo completo de los dos más cercanos, primero el más cercano;
  6. el borrador de los demás, hasta 6 posts en total entre los dos lados, por distancia.
- **Para hacer lugar** se suelta desde el final de esa lista: primero lo que ya no está en ella, del más lejos al más cerca. A diferencia de `arm2`, **los borradores lejanos también se sueltan** si hace falta el lugar para algo de más prioridad. Se suma lo que se liberaría y se suelta solo si alcanza.
- **Sin vaivén:** algo de un post se suelta para otro que no se ve solo si el otro está al menos 240 dp más cerca (*ajustable*).
- **Los lanzamientos:** si el post donde frena ya se ve, no cambia nada. Los que se pasan de largo se arman a medida que se acercan.
- **Si lo completo de un post que se ve no entra,** se queda con el borrador hasta que haya lugar. Se cuenta.

##### Menos esperas en el hilo de JS
- **Dos cajas por hilo de armado:** cada hilo tiene la que está dibujando y la siguiente en cola, para no esperar al hilo de JS entre caja y caja. Lo que está en cola y se suelta se descarta al empezar.
- **Qué se ve:** el hilo de UI avisa cuando cambia qué posts se ven o cada 96 dp de scroll, con la posición. Si llegan varios avisos juntos, vale el último.
- **La asignación de mosaicos sigue en JavaScript:** ya no hay nada pesado que pasar a C++.

##### Dibujar una caja partida
- **Dibujar la caja en el atlas no cambia:** Skia la dibuja entera, una vez, en la superficie del hilo de armado, y `armnat` la corta en pedazos al subirla. No hay más llamadas a Skia ni diferencias entre pedazos.
- **La malla se parte una vez, al armar:** cada polígono de la malla se corta con la grilla de pedazos (Sutherland–Hodgman), y cada vértice lleva el número de su pedazo. Los dos lados de un corte usan exactamente los mismos vértices, para que no queden rendijas ni píxeles pintados dos veces.
- **Los pedazos transparentes no se guardan ni se dibujan.** Se sabe después de dibujar la caja: sus mosaicos vuelven a la lista en ese momento. Los de restos, no.
- **En el shader de vértices,** el número de pedazo dice la capa del arreglo de texturas y el corrimiento. El shader de píxeles no cambia: la capa ya es un dato del vértice, así que no hay llamadas de dibujo de más.
- **La tarjeta** (`vcardc`): en cada cuadro se recortan solo los pedazos que cruzan su borde. Los de adentro usan sus vértices de siempre, y los de afuera no se mandan.
- **Las capas** (`vlaymesh`) siguen usando la malla entera.
- **El cambio del borrador a lo completo** es por caja, cuando todos sus pedazos están subidos, como hoy.
- **Lo que cuesta** (*estimado*): de unas 70 cajas nítidas por post a unos 350 pedazos en Toda extrema, y un 1 a 2 % más de fragmentos nítidos en las uniones.

##### Lo de adentro que queda fuera de su contenedor
Hoy lo que está dentro de otro elemento se manda entero a la GPU, y el shader multiplica por la máscara del contenedor: donde vale 0, el píxel se calcula igual y sale transparente. En la CPU se descarta solo lo que cae fuera de la tarjeta o de la pantalla. Opción `vin`:
- **Qué se descarta:** en cada cuadro, en el hilo de render, cada pedazo de algo que está dentro de otro elemento y que cae entero fuera de la caja de su contenedor. Con contenedores anidados alcanza con que caiga fuera de uno. Primero se prueba la caja entera, y solo si toca al contenedor, pedazo por pedazo.
- **Cómo se prueba:** los dos son rectángulos girados: están separados si lo están en la dirección de alguno de sus lados. La caja del contenedor se agranda 1 px, por el borde suavizado, así que la imagen no cambia. Vale para cualquier forma y para las letras, porque la máscara nunca sale de su caja.
- **Sin subir nada:** los triángulos de cada pedazo van seguidos en los índices de su caja. Los pedazos que quedan se mandan como tramos de esos índices, juntando los que son seguidos.
- **Lo que no se hace:** recortar contra la forma exacta del contenedor. Suma triángulos finos, que en el Adreno cuestan (`vmesh2`), y con estrellas, corazones y letras habría que partir en muchas piezas. La duodécima prueba mide cuánto queda sin descartar, para saber si vale la pena.
- **Cuánto se espera** (calculado con las animaciones reales, en pantallas por post y por cuadro, sin contar lo transparente de las cajas):

  | Feed | Todo lo que pinta el post | Lo que cae fuera de su contenedor | Lo que descarta `vin` |
  |---|---|---|---|
  | Vidriera | 3,68 | 2,24 | 1,47 (el 40 % del post) |
  | Toda extrema | 19,12 | 0,63 | 0,02 |
  | Varios | 7,68 | 0,39 | 0,01 |
  | Mezclada | 3,95 | 0,08 | menos de 0,01 |

  En las feeds de siempre casi no cambia: lo de adentro es chico y entra en uno o dos mosaicos. Se hace igual, porque cuesta poco (unas 110 a 160 comparaciones por post y por cuadro) y hay estilos reales donde pesa mucho.
- **El estilo de prueba, Vidriera** (feed `ventanas` en `apps/mobile/src/data/gen.js`, ya agregada): seis ventanas chicas por post con cosas mucho más grandes moviéndose detrás. Fotos de 3 × 3 veces la ventana, texturas que giran, tiras de figuras que pasan de largo, una ventana dentro de otra y un texto relleno con una foto. Usa solo lo que el modelo permite.

##### Lo que dio la simulación
25 secuencias de gestos por caso, con los tiempos medidos en el celular. La cuenta es la suma de los segundos en que cada post estuvo en pantalla sin nada (vacío) o con el borrador. **No reemplaza a la prueba:** no simula la GPU, y los tiempos del hilo de JS son aproximados.

| Feed y gesto | `arm2` sin borrador: vacío | `arm2` con borrador: vacío / con borrador | Mosaicos: vacío / con borrador |
|---|---|---|---|
| Toda extrema, subir y bajar en el mismo post | 10,5 s | 0 / 15,0 s | 0 / 0 |
| Toda extrema, lanzamientos | 67,1 s | 0,4 / 119,4 s | 0 / 38,3 s |
| Varios, bajar | 7,0 s | 0 / 49,6 s | 0 / 0,1 s |
| Varios, lanzamientos | 114,2 s | 21,1 / 181,3 s | 0,1 / 41,0 s |
| Mezclada, lanzamientos | 2,0 s | 0 / 3,4 s | 0 / 3,8 s |

En Toda extrema sin borrador, `arm2` hizo desaparecer 2 posts a la vista y 20 veces lo de Alrededor de otros. Con mosaicos, ninguno, y ninguna máscara se quedó sin bloque.

#### Duodécima prueba de rendimiento (hecha: no aprobó)
Objetivo: saber si `arm3` (el atlas en mosaicos y la prioridad por distancia) deja las tres feeds sin posts que desaparecen y con los posts completos al entrar, también con lanzamientos y subiendo y bajando en el mismo lugar, sin perder cuadros.
- **Alcance:** en la rama `spike/mobile-skia`, solo en Android, con Vulkan y a 60 Hz. La base del cuadro es la de la undécima, con `armnat`. Una fase nueva del corredor (`node tools/t3/run3.mjs p12`) guarda en `results/t12`, con las tablas en `resumen-12.md`.
- **Antes de medir:**
  1. **`arm3`,** en un archivo nuevo (`src/render/arm3.js`), sin nada de "Lo que se saca". `arm2.js` no se toca: es la comparación, con el error de los lanzamientos incluido.
  2. **Los gestos,** con los toques inyectados de siempre y siempre iguales:
     - **bajar:** los arrastres de la undécima;
     - **subir y bajar:** en 5 lugares de cada feed, 12 veces cada uno, deslizamientos de 100 a 350 dp hacia abajo y hacia arriba, levantando el dedo entre uno y otro, a velocidades de 300 a 1800 dp/s;
     - **lanzamientos:** los 10 de siempre, más 10 que cambian de dirección antes de frenar.
  3. **Contadores nuevos:**
     - **desapariciones:** un post con algo en pantalla (la tarjeta o lo de Alrededor) que tenía algo armado y deja de tenerlo. Las cuenta el motor, cuadro por cuadro, con la posición real del scroll;
     - veces que el armado quiso soltar algo de un post que se ve (tiene que dar 0);
     - mosaicos libres por clase, veces que faltó lugar y veces que faltó un bloque para una máscara;
     - cuánto tarda asignar los mosaicos y calcular la plantilla, y los avisos del scroll que llegaron tarde (más de 50 ms);
     - el tiempo que cada hilo de armado trabaja de verdad, separado del que espera (el "ocupado" de la undécima sumaba las dos cosas);
     - vértices por cuadro y la GPU por pasada;
     - con `vin`: cajas y pedazos descartados por cuadro, el tiempo de CPU de probarlos y, con el shader que cuenta, los píxeles con la máscara en 0 que quedan.
  4. **Las capturas esperan** a que esté armado todo post que se vea, también si solo se ve lo de Alrededor. En la undécima no se esperaba, y es la explicación que da el informe para la diferencia de 8 niveles.
  5. **La feed `capas`** de `gen.js` se corrige: sus elementos tienen ids `c1`, `c2`… y el modelo solo acepta `e` y un número, así que `clean()` les quita el contenedor y los grupos quedan vacíos. La verificación de la página de capas de la séptima prueba no comprobó lo que buscaba.
- **Pasos:**
  0. **Verificación.** Si falla, se para.
     - **La imagen:** con todo armado, en los 24 lugares de siempre, contra el armado de la décima sin girar cajas: **3 niveles de diferencia como mucho, en no más del 1 % de los píxeles** (*ajustable*).
     - **Las uniones:** lo mismo con las cajas partidas y enteras, con elementos girados y agrandados (`spin`, `rock`, `pulse` y `stretch`). Se mira además que ninguna diferencia forme una línea recta.
     - **Los mosaicos que se vuelven a usar:** 3 minutos de ida y vuelta en Toda extrema y las mismas capturas que con la feed recién abierta, con el mismo criterio.
     - **La malla partida** cubre la misma área que la entera, sin superponerse.
     - **`vin`:** con y sin él, ningún píxel distinto más allá del ruido de la captura, en Vidriera y en Toda extrema, en los 8 lugares de siempre.
     - **La página de capas,** con la feed `capas` corregida, contra el cuadro de Skia, con el criterio de los bordes.
  1. **El armado:** Toda extrema, Mezclada y Varios, con `arm2` (160 MB, `armnat`, con borrador) y con `arm3`. Los tres gestos, 3 corridas intercaladas de cada uno.
  2. **Lo de adentro:** Vidriera y Toda extrema, con `arm3`, con y sin `vin`, al bajar. 3 corridas intercaladas de cada una. No es criterio para aprobar.
  3. **120 Hz:** los Ejemplos y Mezclada con `arm3`. Una corrida de 30 s cada una.
  4. **Barridos** con `arm3` (elementos chicos, grandes y varios en pantalla), a 60 Hz, solo si aprueba.
- **Condiciones:** las de la undécima.
- **Aprueba** si, en el Moto g84, a 60 Hz, la mediana de las 3 corridas con `arm3` cumple todo esto en **las tres feeds** (Varios pasa a contar), y la verificación aprueba:
  - menos del 5 % de cuadros perdidos, en cada gesto;
  - **ninguna desaparición,** en ninguna corrida;
  - al bajar, como mucho 2 posts vacíos y 2 que entran sin lo completo;
  - al subir y bajar en el mismo lugar, ninguno vacío y ninguno sin lo completo;
  - en los lanzamientos, como mucho 2 posts vacíos (*ajustable*). Verse con borrador al pasar no cuenta en contra.
- **Cómo leerlo:**

  | Si… | Entonces… |
  |---|---|
  | Hay alguna desaparición | Es un error, no falta de lugar: la regla de no soltar lo que se ve no se está cumpliendo, o la pantalla con la que decide está atrasada. |
  | Falta lugar en una clase | Se cambia el reparto entre 16 y 6, o el borrador se guarda de menos posts. |
  | Falta un bloque para una máscara con mosaicos libres | Se reservan páginas solo para máscaras. |
  | La GPU sube más de 0,5 ms | Pesan los pedazos: se junta lo que cae en mosaicos vecinos de la misma página en un solo polígono. |
  | Los hilos de armado siguen esperando más de lo que trabajan | Una cola más larga por hilo; si no alcanza, el armado sale del hilo de JS. |
  | En los lanzamientos quedan posts vacíos | El registro de cada uno dice si faltó tiempo o lugar. Si es tiempo, lo que sigue es la caché en disco y compartir formas iguales. |
  | `vin` baja la GPU en Vidriera y no la sube en Toda extrema | Se queda. |
  | `vin` descarta lo esperado en Vidriera y la GPU no baja | Los píxeles con la máscara en 0 cuestan menos de lo que se creía. Se queda solo si la CPU de probarlos es menos de 0,2 ms. |
  | En Vidriera quedan muchos píxeles con la máscara en 0 (más del 15 % de la pasada principal) | Lo que sigue es recortar los pedazos que cruzan el borde contra la caja del contenedor, que son como mucho 4 cortes. |
  | Se ve alguna unión | Se revisan los márgenes y los vértices compartidos antes de seguir. |
  | Aprueba | Barridos. Con ellos se adopta el renderer propio, se borran `atlas.js` (la parte de las páginas) y `arm2.js`, y se cierran las pruebas del cuadro. |
  | No aprueba | Lo decide el modo Claude. El límite por post sigue siendo el último recurso. |
- **Entregable:** `docs/spike-mobile-skia-12.md` ("Duodécima prueba") y su fila en el índice, con los tres gestos por separado, las desapariciones, los contadores, la GPU por pasada contra `arm2`, los barridos si se corrieron y una recomendación: si se adopta el renderer propio.
- **Resultado** (22 de diciembre de 2026, Moto g84; detalle en `docs/spike-mobile-skia-12.md`): no aprueba. Con `arm3` no hay ninguna desaparición, y al bajar y al subir y bajar ningún post entra vacío ni sin lo completo, en las tres feeds; los cuadros perdidos no pasan de 2,3 %. Pero en los lanzamientos quedan 13 posts vacíos en Toda extrema y 35 en Varios (0 en Mezclada), por falta de tiempo: en Toda extrema el borrador llega unos 100 ms tarde; en Varios, unos 270, y a 9 a 11 posts por corrida no les llega. En Varios los hilos de armado trabajan solo el 28 % del tiempo. La verificación de la imagen tampoco aprueba: hasta 1,26 % de los píxeles distintos (4,2 % en las uniones), casi todos en 1 nivel, y píxeles sueltos en los bordes; se midió igual a pedido del usuario. La GPU sube 0,23 ms como mucho. `vin` baja la GPU de Vidriera de 9,85 a 8,32 ms y no cambia Toda extrema: se queda. Los barridos no se corrieron. Una diferencia con el diseño: la caja que cruza el borde de la tarjeta se recorta entera en la CPU, porque recortar solo los pedazos que cruzan dejaba uniones visibles.
- **Lo que se decidió después** (22 de diciembre, con el usuario):
  - quedan `arm3`, `vin` y la caja de la tarjeta recortada entera; `arm2` se deja;
  - los vacíos se miden por **tiempo**, no por cantidad: ningún post más de 100 ms sin su borrador;
  - en la imagen no cuentan las diferencias de 1 nivel, y se aceptan hasta 10 píxeles sueltos por captura (el criterio entero está en la decimotercera prueba). La duodécima no se vuelve a juzgar;
  - el reparto de las páginas no cambia (16 y 6): la falta de lugar no causa los vacíos;
  - primero los lotes, el orden por hora de llegada y la placa; la caché en disco y compartir formas iguales, que era lo que seguía según "Cómo leerlo", quedan para más adelante;
  - *pendiente:* en Vidriera quedan un 21,7 % de píxeles con la máscara en 0, más que el 15 % de "Cómo leerlo". Recortar contra la caja del contenedor los pedazos que cruzan su borde queda anotado, sin fecha: en las feeds del criterio no cambia nada.

#### Capas más baratas (medido en la decimotercera prueba)
*23 de diciembre: `vlfit` se queda. `vlhalf` queda solo para 120 Hz, si el usuario no nota diferencia en los dos videos de la feed `capas`; sin `vlfit` casi no rinde en Toda extrema.*

Dos cambios en la pasada de capas del renderer propio, cada uno con su opción. No fueron parte de la duodécima prueba, para no mezclar cambios. Los mide la "Decimotercera prueba de rendimiento", en pasos aparte del armado.

**Por qué.** Una capa hace falta cuando un contenedor con `blink` tiene algo adentro que se mueve distinto: se pinta entera en una página aparte y después se copia al post con su opacidad. En Toda extrema esa pasada tarda 3,5 ms por cuadro a 60 Hz y 3,3 a 120. Por lo que pinta, cuesta el doble que la principal (1,7 contra 0,8 ms por pantalla pintada, en la novena prueba). En la undécima, las capas reservan 3,7 pantallas por cuadro y usan 1,2.

##### El rectángulo justo
Opción `vlfit`. Hoy una capa reserva la caja de su contenedor, y un grupo, todo el ancho del post, porque lo de adentro puede ir a cualquier lado. Ese rectángulo se limpia entero en cada cuadro.
- **Qué se reserva:** en cada cuadro, el rectángulo que rodea las cajas de lo que se pinta en la capa, ya transformadas y cada una recortada por la caja de sus contenedores, más 1 px por lado. Nunca más grande que el de hoy, y recortado a la pantalla.
- **Con capas anidadas,** primero la de adentro: su rectángulo cuenta como una caja más de la de afuera.
- **Si no queda nada adentro,** la capa no se pinta ni se copia.
- **La imagen no cambia.** La copia al post ya usa solo las celdas de 32 px con algo (`vlaymesh`): lo que se ahorra es reservar y limpiar.
- **Cuánto se espera** (calculado con las animaciones reales, en pantallas reservadas por post que se ve):

  | Feed | Hoy | Justo | Menos | Solo los grupos |
  |---|---|---|---|---|
  | Toda extrema | 2,10 | 1,58 | 25 % | 0,68 → 0,22 |
  | Varios | 1,34 | 0,94 | 30 % | 0,47 → 0,13 |
  | Mezclada | 0,33 | 0,17 | 47 % | 0,21 → 0,06 |

  Las figuras con cosas adentro casi no cambian: su capa ya ocupa solo su caja. En ms no se sabe: `vlclear` cambió la forma de limpiar, sin achicar el área, y no bajó la GPU.

##### Cada capa, cada dos cuadros
Opción `vlhalf`, **solo a 120 Hz**. A 60 Hz no se usa: lo de adentro quedaría a 30 fps.
- **Qué se hace cada dos cuadros:** pintar la capa, es decir, mover, recortar y juntar lo de adentro en su página. El movimiento del propio contenedor (giro, escala, corrimiento) también queda pintado ahí.
- **Qué se hace en todos los cuadros:** copiar la capa al post, en el lugar que le toca por el scroll, con la opacidad de `blink` y el desvanecido del post de ese momento. El post se desliza y titila a 120; lo de adentro se mueve a 60 y queda como mucho un cuadro atrasado.
- **Dos turnos parejos:** en cada cuadro se pinta la mitad. Las capas se reparten por el área que reservan, y una capa anidada va siempre en el mismo turno que la de afuera.
- **Páginas separadas por turno:** lo que se pintó en un turno queda intacto mientras se pinta el otro. Cada turno reacomoda solo sus páginas. No puede usar más páginas que hoy (4 en Toda extrema, 81 MB): si no entra, esas capas se pintan en todos los cuadros.
- **El scroll:** la capa se corre un número entero de píxeles, para que no se vea borrosa. Hoy se recorta a la pantalla, así que al deslizar aparecería un borde sin pintar: se pinta además una franja del lado por el que entra, del largo de lo que se desliza en un cuadro a la velocidad de ese momento, y media vez más.
- **Se pinta igual, aunque no sea su turno,** si la capa recién aparece, si el atlas cambió alguna de sus cajas (el borrador pasó a completo) o si la franja no alcanza.
- **Al bajar a 60 Hz** se vuelve a pintar todo en cada cuadro.
- **Cuánto se espera:** la mitad de la pasada de capas. En Toda extrema, de 3,3 a 1,6 ms, y el total de 11,0 a 9,4: sola no alcanza para los 8,3 ms de 120 Hz. En Mezclada, de 0,6 a 0,3 ms, que ayuda sobre todo en los picos. También baja la CPU de grabar.

##### Cómo se mide
En la "Decimotercera prueba de rendimiento": la verificación de las dos, `vlfit` a 60 Hz (paso 3) y las dos a 120 Hz (paso 4). No cuentan para aprobar. Reemplaza a la prueba rápida que tenía esta sección.

#### Los lanzamientos: que el borrador llegue a tiempo (medido en la decimotercera prueba; se queda en parte)
*23 de diciembre: `armlote` y `vplaca` se quedan. `armhora` queda apagada: saltea posts que ya se están viendo; si se retoma, un post que se ve no se saltea nunca. Preparar en el servidor espera a "Preparar antes, y una sola vez".*

Se suma a "El atlas en mosaicos", que queda como está (`arm3` con `vin`). La duodécima prueba dejó un solo problema en el armado: los posts vacíos en los lanzamientos.

**Por qué.** De los datos crudos de la duodécima (ver "Revisión de los datos crudos" en `docs/spike-mobile-skia-12.md`):
- **En Varios, el armado no da abasto.** En un lanzamiento entra un post cada 120 ms, más o menos, y cada borrador lleva unos 170. El atraso se acumula: quedan rachas de hasta 18 posts vacíos seguidos.
- **Casi todo ese tiempo es esperar.** De los 170 ms, unos 50 son preparar el post y unos 115, sus 135 cajas, que con los dos hilos de armado llenos llevarían unos 43. Cada caja va y vuelve por el hilo de JS, y los hilos trabajan el 28 % del tiempo. (*Deducido de los tiempos: lo que cuesta cada vuelta no se midió; lo mide la decimotercera.*)
- **El orden no mira cuándo entra cada post.** El borrador del post donde va a frenar pasa antes que el del que está por entrar, y lo completo de posts que ya se van ocupa los hilos.
- **Un post sin nada deja un agujero, y a veces la pantalla entera.** Si el post del centro no está armado, tampoco se dibuja el Fondo. Entre dos posts, alcanza con que falte uno.

##### El borrador, en lotes
Opción `armlote`. En lugar de un viaje por caja, el hilo de JS manda **lotes**: una lista de cajas que un hilo de armado dibuja, corta y sube (`finishPcs`) una detrás de la otra, sin volver a JavaScript entre medio.
- **El borrador de un post va en 2 lotes,** uno por hilo de armado, parejos según lo que se estima que cuesta cada caja (un costo fijo más su área). Con 3 hilos serían 3.
- **Lo completo, en lotes chicos:** hasta 8 cajas o 512 × 512 px en total (*ajustable*), lo que se cumpla primero. Una caja más grande va sola. Así un borrador urgente nunca espera detrás de un lote largo.
- **Se corta entre cajas.** Antes de cada una, el hilo mira si su parte se soltó (`partDead`, que ya existe) o si quedó en pausa (abajo), y termina ahí. Las que faltan vuelven a la lista.
- **A JavaScript vuelve un solo aviso por lote,** con el resultado de todas sus cajas. El borrador se publica cuando llegaron sus lotes; lo completo cambia todas las cajas del lote juntas.
- **La cola:** el lote que se está dibujando y el siguiente, por hilo. Mientras se dibuja el borrador de un post, el hilo de JS prepara el que sigue.
- **Los descriptores viajan una sola vez:** lo que hace falta para dibujar las cajas de un post se pasa a los hilos de armado al prepararlo, y el lote lleva solo los números de sus cajas y dónde va cada pedazo. *A probar: cuánto de cada vuelta es copiar el descriptor.*
- **La imagen no cambia:** son las mismas cajas, dibujadas igual.
- **Cuánto se espera** (*estimado*): de 170 a unos 60 ms por borrador en Varios. Lo que manda pasa a ser preparar el post.

##### El orden, por la hora de llegada
Opción `armhora`. Mientras el scroll se mueve rápido (un lanzamiento, o un arrastre a más de 1500 dp/s, *ajustable*), el orden sale de **cuándo entra y cuándo sale cada post**, no de la distancia. Quieto o despacio sigue valiendo "Una sola regla de prioridad: la distancia a la pantalla".
- **La hora de cada post:** en un lanzamiento, con la curva del sistema (la misma con la que se calcula dónde frena); en un arrastre, con la velocidad del dedo. Se vuelve a calcular con cada aviso del scroll, con la posición real. Cuenta también lo de Alrededor.
- **Cuánto tarda un borrador:** la mediana de los últimos 8 en ese celular, según su cantidad de cajas. Al empezar, 60 ms.
- **El orden:**
  1. los borradores, por hora de entrada; los que ya se ven, primero, y entre ellos el que se va a ver más tiempo;
  2. lo completo del post donde va a frenar;
  3. lo completo de los que se van a seguir viendo cuando frene;
  4. los borradores de los vecinos del post donde frena.
- **Saltear lo que no llega:** si un borrador va a estar listo cuando al post le quedan menos de 100 ms en pantalla, no se arma y se sigue con el próximo. Es lo que corta el atraso en cadena. Se vuelve a mirar con cada aviso: si el scroll frena antes, vuelve a la lista.
- **El post donde va a frenar no se saltea nunca.** Si siguiendo el orden llegaría tarde, su borrador pasa adelante justo a tiempo, no antes.
- **Pausar lo completo de lo que pasa de largo:** lo completo de un post que va a salir antes de terminarse no se empieza, y lo que ya estaba empezado queda en pausa con lo que subió. No se suelta: puede servir al volver.
- **Lo que no cambia:** nunca se suelta nada de un post que se ve.
- **Cuando el dedo corta el lanzamiento,** se calcula todo de nuevo con el arrastre.

##### La placa: que nunca se vea un agujero
Opción `vplaca`. Mientras un post que se ve no tiene su borrador, el motor dibuja en su lugar una **placa**: su tarjeta, lisa. Es el último respaldo; lo que se busca sigue siendo que el borrador llegue.
- **Qué se dibuja:** el rectángulo de la tarjeta, con su radio, su inclinación y su borde (liso, del color del marco), relleno de un solo color. Sin sombra, texturas, textos ni lo de Alrededor. Con el desvanecido de siempre lejos del centro.
- **De qué color.** El modelo no tiene un color de tarjeta: el fondo de un post son sus elementos de Dentro. Sale de una función pura, `cardColor(style)`:
  1. la figura de primer nivel de Dentro que cubre el 90 % de la tarjeta o más, la de más adelante si hay varias (todos los posts de ejemplo tienen una);
  2. si no hay, el promedio de los colores de sus figuras de primer nivel, según el área que cubre cada una, con la opacidad del área total que cubren;
  3. si no tiene figuras, un gris neutro al 25 %.
- **Sin atlas y sin preparar el post:** son dos cajas de color sólido. Lo que necesita (lugar, radio, inclinación, borde y color) se calcula con las medidas de la lista y se le pasa al motor junto con ellas.
- **El Fondo no desaparece.** Si el post del centro no está armado, se sigue viendo el último Fondo que se dibujó. Entre dos posts, si falta uno, se ve quieto el del que sí está.
- **El cambio al borrador es directo,** como el del borrador a lo completo.
- **No cambia el modelo ni agrega nada al editor.** Más adelante, `cardColor()` va en `packages/model` y su resultado puede viajar en el plan de render.
- **Un post con placa cuenta como vacío** al medir. La placa mejora lo que se ve, no el resultado.

##### Después, si hace falta: preparar el post en el servidor
Con los lotes, lo que queda por post son unos 50 ms de prepararlo en el hilo de JS. **No se implementa todavía:** la decimotercera prueba mide el techo (`prepya`: todos los posts preparados antes de empezar), y se hace solo si con eso aprueba y sin eso no.
- **Qué se adelanta:** lo que no depende del celular va en el plan de render (ver "Servidor: plan de render"): la herencia de los grupos, el orden, las tandas, las animaciones ya pasadas a números y, donde se pueda, la plantilla de mosaicos.
- **Qué sigue en el celular:** medir los textos con sus fuentes y lo que sale del ancho del post y de la densidad.

**Lo que queda para más adelante:** la caché en disco y compartir formas iguales. La caché no ayuda con un post que nunca se vio, que al deslizar rápido una feed real son casi todos. Un tercer hilo de armado tampoco: hoy sobran.

#### Cuentas en 16 bits (medido en la decimotercera prueba; descartado)
*23 de diciembre: `vf16` no baja la GPU, y en este celular las cuentas en 16 bits son más lentas que en 32.*

Opción `vf16`. Hoy el shader de píxeles hace todas sus cuentas en 32 bits, y lo que limita a la GPU son esas cuentas, no la memoria: las ALU trabajan dos tercios del tiempo (novena prueba). El Adreno 619 puede hacerlas en 16 bits (tiene `shaderFloat16`), que en teoría van al doble de velocidad y ocupan medio registro.

**Por qué probarlo otra vez.** `vfast`, en la octava, usaba `mediump`, que es un permiso y no una orden: el driver elige. Subió la GPU 1,4 ms en Toda extrema, y en el modelo de costo las cuentas en `mediump` tardaron un 40 a 70 % más. No se sabe por qué; una explicación posible es que se convertía de 32 a 16 bits, y al revés, en cada cuenta. Pedir los 16 bits de forma explícita (`float16_t`) nunca se probó.
- **En 16 bits:** el color, lo que se lee del atlas, la cobertura, las máscaras y el tono.
- **En 32 bits, como hoy:** las coordenadas de textura, las distancias en px a la tarjeta y a los bordes de las máscaras, y las cuentas del Fondo con fórmula. En 16 no alcanzan.
- **Convertir una sola vez:** cada dato pasa a 16 bits al entrar (lo leído de la textura, el color, las constantes) y no vuelve a 32 hasta la salida. Ninguna cuenta mezcla las dos precisiones. Se revisa en el SPIR-V: cuántas conversiones quedan en cada variante.
- **Los números interpolados** van en 16 bits solo si el dispositivo tiene `storageInputOutput16`. Si no, llegan en 32 y se convierten al entrar.
- **Sin nada más de `vfast`:** ni `textureLod` ni `texelFetch`, para medir una sola cosa.
- **Si el dispositivo no tiene `shaderFloat16`,** se usan los shaders de 32 bits. Hay que pedirlo al crear el dispositivo, con `VK_KHR_shader_float16_int8`.
- **Los programas** se crean al empezar, como los demás (`vwarm`), y solo los de la precisión elegida.
- **Cuánto se espera:** poco, y puede ser nada. Lo que calcula el shader en Toda extrema cuesta unos 3 ms (octava prueba), y una parte sigue en 32 bits: es el techo, no lo esperado. No cambia cuántos píxeles se pintan.

#### Decimotercera prueba de rendimiento (hecha: no aprobó)
- **Resultado** (23 de diciembre de 2026, Moto g84; detalle en `docs/spike-mobile-skia-13.md`): no aprueba. En los lanzamientos de Varios, un post queda 300 ms sin su borrador (el máximo es 100), y `vlfit` no pasa la verificación de la imagen. Mezclada y Toda extrema cumplen los tres gestos con `armlote`, y no desaparece ningún post. `armlote` baja el tiempo total sin borrador de Varios de 7,9 a 2,7 s por corrida. `armhora` mejora dos corridas y empeora mucho la otra (750 ms). Con todo preparado de antemano (`prepya`) no queda ningún vacío, en una corrida por feed. A 120 Hz, con `vlfit`, `vlhalf` y `vf16`, la pasada de capas baja un 43 % en Toda extrema y un 60 % en Mezclada. Durante la prueba se agregaron el scroll parejo y el arreglo de las figuras del Fondo que desaparecían.
- **Lo que se decidió después** (23 de diciembre, con el usuario):
  - se quedan `armlote`, `vplaca`, el scroll parejo y `vlfit`. `vlfit` se juzga con el criterio de la imagen, que cumple de sobra: ningún píxel con más de 2 niveles de diferencia, y como mucho 106 de 2,6 millones con más de 1. "Ningún píxel distinto" era más estricto que lo que se ve;
  - `vlhalf`, solo a 120 Hz, si a ojo no se nota (*pendiente: lo mira el usuario*);
  - `armhora` queda apagada y `vf16` se descarta;
  - la preparación no pasa al servidor todavía: primero, "Preparar antes, y una sola vez", que mide la decimocuarta prueba.

Lo que se pidió. Objetivo: saber si los lotes, el orden por hora de llegada y la placa dejan los lanzamientos sin posts vacíos, sin perder lo que ya cumple; y cuánto bajan la GPU las capas más baratas y las cuentas en 16 bits.
- **Alcance:** en la rama `spike/mobile-skia`, solo en Android, con Vulkan. La base es la de la duodécima: `arm3` con `vin`, 160 MB. Una fase nueva del corredor (`node tools/t3/run3.mjs p13`) guarda en `results/t13`, con las tablas en `resumen-13.md`.
- **Antes de medir:**
  1. **Las opciones,** cada una con su interruptor: `armlote`, `armhora`, `vplaca`, `vlfit`, `vlhalf` y `vf16`. Sin ninguna, `arm3` queda igual que en la duodécima. `prepya` es solo para medir.
  2. **Corregir el registro de los posts vacíos.** El del armado se equivoca en dos cosas: no reconoce los posts que se empiezan a preparar más de 50 ms después de entrar, y si un borrador se suelta y se vuelve a armar, pisa la hora del primero. Vale lo que anota el motor, cuadro por cuadro: **cuánto tiempo se vio cada post sin su borrador** (hasta que llegó, o hasta que el post salió). El registro del armado queda para explicar por qué.
  3. **Contadores nuevos:**
     - el tiempo de CPU del hilo de JS en elegir, mandar y recibir, por caja y por lote, para confirmar o descartar que era eso;
     - borradores por segundo mientras dura un lanzamiento;
     - lotes, cajas por lote y lotes cortados;
     - posts salteados, y cuántos de esos habrían llegado;
     - cuánto se equivoca la hora de llegada calculada;
     - tiempo con placa y cuadros en los que faltó el Fondo de algún post;
     - de `vf16`: si el dispositivo tiene `shaderFloat16` y `storageInputOutput16`, y cuántas conversiones entre 16 y 32 bits quedan en cada variante;
     - de las capas: pantallas reservadas y pintadas, cuántas se pintan fuera de su turno, las páginas usadas y, si el celular deja leerla, la frecuencia de la GPU.
- **Pasos:**
  0. **Verificación.** Si falla, se para.
     - **La imagen:** con todo armado y con `armlote`, `armhora` y `vplaca`, en los 24 lugares de siempre, contra el armado de la décima sin girar cajas; las uniones, y los mosaicos que se vuelven a usar. **Criterio nuevo,** en cada captura: como mucho el 0,1 % de los píxeles con más de 1 nivel de diferencia, como mucho 10 píxeles con más de 3, y ninguna línea recta entre los de más de 1 nivel. Las diferencias de 1 nivel no cuentan: no se ven. Se eligió después de ver los datos de la duodécima, que no se vuelve a juzgar.
     - **`armlote` contra `arm3`:** ningún píxel distinto más allá del ruido de la captura.
     - **`vplaca`:** con todo armado no se dibuja ninguna placa. Aparte, una captura de cada post de ejemplo con la placa y otra con el post, para mirar que el color y el lugar coincidan.
     - **`vlfit`:** ningún píxel distinto más allá del ruido, en los 24 lugares y en la feed `capas` (grupos con `blink` y capas anidadas).
     - **`vlhalf`:** en el cuadro en que se pinta una capa, lo mismo. En el intermedio, lo que se copia es exactamente lo que se pintó en el anterior, corrido un número entero de píxeles, sin bordes vacíos, también en los lanzamientos.
     - **`vf16`:** contra la base, en los 24 lugares, con el criterio nuevo de la imagen. Si no cumple, se pasa a 32 bits lo que haga falta y se anota.
  1. **Los lanzamientos,** a 60 Hz: Toda extrema, Mezclada y Varios, con la base, con `armlote`, y con `armlote`, `armhora` y `vplaca`. Los tres gestos de la duodécima, 3 corridas intercaladas de cada una.
  2. **El techo de preparar antes:** la última combinación con `prepya`, en Toda extrema y Varios, solo los lanzamientos. Una corrida de cada una. No cuenta para aprobar.
  3. **La GPU a 60 Hz:** Toda extrema y Mezclada, al bajar, sobre la mejor combinación del paso 1: sin nada más, con `vlfit` y con `vf16`. 3 corridas intercaladas. Antes, el modelo de costo de la octava con 32 cuentas encadenadas en 32 bits, en `mediump` y en `float16_t` (con las constantes ya convertidas), y con una lectura de textura más 32 cuentas: explica el resultado, pero decide el cuadro.
  4. **La GPU a 120 Hz:** las mismas feeds, al bajar, con la misma base: sin nada más, con `vlfit`, con `vlhalf`, con `vf16` y con las tres. 3 corridas intercaladas. Además, los Ejemplos con las tres, una corrida.
  5. **A ojo,** lo mira el usuario: un video de los lanzamientos de Varios y otro de los de Mezclada, con y sin `vplaca`; y uno de Toda extrema y otro de la feed `capas` a 120 Hz, con y sin `vlhalf`.
  6. **Barridos** con la mejor combinación (elementos chicos, grandes y varios en pantalla), a 60 Hz, solo si aprueba.
- **Condiciones:** las de la duodécima: el cargador puesto y la batería por encima del 90 %. Se anotan la batería y la temperatura.
- **Aprueba** si, en el Moto g84, a 60 Hz, la mediana de las 3 corridas de alguna combinación del paso 1 cumple todo esto en las tres feeds, y la verificación aprueba:
  - menos del 5 % de cuadros perdidos, en cada gesto;
  - ninguna desaparición, en ninguna corrida;
  - **al bajar y en los lanzamientos, ningún post más de 100 ms sin su borrador** (*ajustable*). Reemplaza a "como mucho 2 posts vacíos": importa cuánto se ve el hueco, no cuántos son. Los salteados cuentan, y la placa no los salva;
  - al bajar, como mucho 2 posts que entran sin lo completo;
  - al subir y bajar en el mismo lugar, ninguno vacío y ninguno sin lo completo.

  Las capas y los 16 bits (pasos 3 y 4) no cuentan para aprobar: cada una se queda o no por su cuenta.
- **Cómo leerlo:**

  | Si… | Entonces… |
  |---|---|
  | `armlote` lleva el borrador de Varios a menos de 80 ms | Lo que costaba eran las vueltas por el hilo de JS: se queda. |
  | `armlote` no lo baja, y elegir, mandar y recibir cuesta poco | El diagnóstico estaba mal. Mirar en una traza qué hace el hilo de JS mientras los hilos de armado esperan, antes de seguir. |
  | `armlote` pierde más cuadros | Suben demasiadas cajas juntas: lotes más chicos para lo completo, o menos KB por cuadro. |
  | `armhora` baja el tiempo sin borrador sobre `armlote` | Se queda. |
  | `armhora` saltea posts que habrían llegado | La hora o el tiempo por borrador están mal calculados: se corrige eso antes de descartarla. |
  | Quedan posts a más de 100 ms, y con `prepya` no | Se hace la preparación en el servidor. |
  | Quedan también con `prepya` | No es preparar: mirar qué hacen los hilos de armado en esos posts. |
  | La placa se nota como un parpadeo | Se prueba fundirla con el borrador, o se deja solo el Fondo. Lo decide el usuario. |
  | `vlfit` baja la pasada de capas más de 0,3 ms en alguna feed y no la sube en la otra | Se queda. |
  | `vlfit` reserva lo esperado y la GPU no baja | Limpiar no es lo caro. No se queda, salvo que haga falta para que `vlhalf` entre en las páginas. |
  | `vlhalf` baja la pasada de capas a la mitad y a ojo no se nota | Se queda, solo a 120 Hz. |
  | `vlhalf` baja bastante menos que la mitad | Mirar cuántas se pintan fuera de turno (con `armlote` cambian más cajas a la vez) y si los turnos quedaron parejos. |
  | `vf16` baja la GPU más de 0,5 ms en alguna feed y no la sube en la otra | Se queda. (Con menos no se distingue: el ruido entre corridas llega a 0,7 ms.) |
  | `vf16` no la baja, o la sube | Se descarta, y con eso se cierra lo de la precisión en este celular. |
  | `float16_t` es más rápido en el modelo de costo y el cuadro no baja | Las cuentas que pasan a 16 bits son pocas, o se pierden en conversiones: mirar cuántas quedan antes de descartarlo. |
  | Se nota que lo de adentro de una capa va atrasado | Se usa solo mientras se desliza rápido, o se descarta. Lo decide el usuario. |
  | Aprueba | Barridos. Con ellos se adopta el renderer propio, se borran `atlas.js` (la parte de las páginas) y `arm2.js`, y se cierran las pruebas del cuadro. |
  | No aprueba | Lo decide el modo Claude. El límite por post sigue siendo el último recurso. |
- **Entregable:** `docs/spike-mobile-skia-13.md` ("Decimotercera prueba") y su fila en el índice: los tres gestos por separado, cuánto tiempo se vio cada post sin su borrador, en qué se va el tiempo del hilo de JS, lo que aporta cada opción, las capas y los 16 bits a 60 y a 120 Hz, los barridos si se corrieron y una recomendación: si se adopta el renderer propio.

#### Preparar antes, y una sola vez (medido en la decimocuarta prueba; se queda)
Se suma a "Los lanzamientos: que el borrador llegue a tiempo". La base es `arm3` con `vin`, `armlote`, `vplaca` y `vlfit`.

**Por qué.** De los datos crudos de la decimotercera (ver "Revisión de los datos crudos" en `docs/spike-mobile-skia-13.md`):
- **El hilo de JS llega justo.** En Varios, preparar un post le cuesta unos 75 ms de CPU contando todo, y elegir, mandar y recibir sus cajas, unos 50 más. En un lanzamiento entra un post cada 120 ms. Cualquier demora se acumula.
- **Se prepara dos veces lo mismo.** Lo preparado se tira cuando el post queda a más de 6 de los que se ven. En los lanzamientos de Varios se hicieron 48 a 50 preparaciones para 30 posts.
- **Se empieza tarde teniendo tiempo libre.** Un post se prepara recién cuando le toca su borrador, y el armado ocupa cerca de un cuarto del tiempo del hilo de JS.

##### Guardar lo preparado
Opción `prepguarda`.
- **Qué se guarda:** todo lo que devuelve preparar un post (su programa, su Fondo y las plantillas de mosaicos) y sus descriptores en los hilos de armado. No es la imagen: soltar sus mosaicos del atlas sigue igual.
- **Cuánto:** los últimos 60 posts (*ajustable*). Al pasarse, sale el usado hace más tiempo, nunca uno que se ve ni uno que se está armando.
- **Cuándo deja de valer:** si cambian el ancho, la densidad, las fuentes o el post.

##### Preparar en los ratos libres
Opción `prepantes`.
- **Cuáles:** los próximos 12 posts en la dirección del scroll y 3 hacia el otro lado (*ajustable*), del más cercano al más lejano. En un lanzamiento, primero los que faltan hasta donde va a frenar.
- **Cuándo:** solo si no queda ningún borrador por mandar de un post que se ve ni de los dos siguientes. También con el scroll quieto y con el dedo apoyado.
- **De a uno:** después de cada post, el hilo de JS atiende lo que haya llegado (avisos del scroll y lotes terminados) antes de seguir.
- **Solo prepara:** no ocupa mosaicos ni dibuja nada.

##### En qué lenguaje y en qué hilos
Lo que se evaluó (pedido del usuario, 23 de diciembre):
- **Ya hay trabajo en paralelo.** Hilos: el de JS (uno solo: prepara, elige y reparte), dos de armado (dibujan las cajas), el de render (el cuadro) y el de la interfaz. En qué núcleo corre cada uno lo decide Android; la app no lo pide.
- **Más hilos de armado no sirven:** en Varios los dos trabajan el 30 % del tiempo. Lo que falta repartir es la preparación, que corre entera en el hilo de JS.
- **Reescribir la app en Rust o en C++, no.** El cuadro, la subida y el dibujo de las cajas ya son C++ (el renderer propio y Skia). A 120 Hz, lo que limita a Toda extrema es la GPU, y eso no cambia con el lenguaje. Se perderían React Native y `packages/model` compartido con la web.
- **Lo que conviene pasar a C++ es la preparación,** corriendo en los hilos de armado (abajo). En C++ y no en Rust, porque el módulo nativo ya es C++.

##### La preparación, en C++
Opción `prepcpp` (pedido del usuario, 23 de diciembre: se mide en la misma prueba, sin esperar a ver si hace falta). Un hilo de armado prepara el post entero, sin pasar por el hilo de JS.
- **Qué entra:** el post en JSON, **ya pasado por `clean()`** en JavaScript (principio 2), más el ancho, la pantalla y la densidad. Se pasa como texto una sola vez, cuando llega a la feed.
- **Qué pasa a C++:** lo que hoy hacen `prepPost`, `prepFondo`, `buildProgram`, `buildFondo` y `template`: resolver grupos y estilos de texto, armar los párrafos y los trazados, el programa, el Fondo y las plantillas de mosaicos.
- **También dibujar las cajas** (`drawSprite` y lo quieto de `draw.js`). Hoy cada caja lleva objetos de Skia de JavaScript, y los dibuja un worklet. Preparada en C++, la dibuja C++. Skia y las llamadas son las mismas.
- **Lo preparado queda en C++,** con una clave. Al hilo de JS vuelven solo los tamaños de las cajas y las plantillas, en arreglos tipados, para asignar los mosaicos. Se deja de mandar descriptores, y publicar un post es pasar su clave y dónde quedó cada caja.
- **Qué sigue en JavaScript:** elegir qué va primero, asignar los mosaicos, repartir los lotes y medir el alto de los posts para la lista (`measurePost`).
- **En paralelo:** dos posts a la vez, uno por hilo. Una preparación adelantada va siempre detrás de los borradores en la cola.
- **Cuidado con los hilos:** cada uno tiene su propia colección de fuentes de Skia, que no se puede compartir. Las imágenes ya leídas y las texturas se comparten con un candado.
- **La fuente sigue siendo JavaScript** (principio 4): la versión en C++ es una copia que se prueba contra ella, como `animOut()`. Si cambia una, cambia la otra. `prep.js` y `atlas.js` quedan para comparar.
- **Cuánto se espera** (*estimado*): que el hilo de JS baje de unos 127 ms por post en Varios a unos 50, que es lo que hoy cuesta elegir, mandar y recibir. Cuánto tarda la preparación en C++ no se sabe: lo mide la prueba.
- **Cuánto trabajo es:** hay que pasar unas 1.200 líneas de JavaScript. Es lo que más lleva de la prueba.

#### Decimocuarta prueba de rendimiento (hecha: aprobó a 60 Hz)
- **Resultado** (24 y 25 de diciembre de 2026, Moto g84; detalle en `docs/spike-mobile-skia-14.md`): aprueba con `prepguarda`, `prepantes` y `prepcpp`, con dos cambios sobre lo escrito, aceptados por el usuario: medir sin el cargador ni otras apps, y la mediana de 3 corridas en Toda extrema. Tal como estaba escrita, no aprobaba.
  - **Cuadros perdidos** (posts nuevos, ya vistos y lanzamientos): Varios, 3,0, 1,2 y 0,8 %; Toda extrema, 1,9, 1,0 y 1,0 %. Mezclada, 0,2 y 0,3 % (los lanzamientos no se midieron).
  - **Sin borrador:** 0 ms en todas las feeds, por la mediana. En 1 de las 3 corridas de Toda extrema, un post ya visto pasó 147 ms.
  - **Sin C++ no alcanza:** 117 ms sin borrador en los nuevos de Varios. `prepcpp` baja la preparación de un post de Varios de 93 a 24 ms de CPU, fuera del hilo de JS.
  - **Barridos a 60 Hz:** cumple todo hasta 123 elementos chicos por post, 68 grandes y 113 con varios posts en pantalla. En los grandes, desde 57 algunos posts entran solo con el borrador, porque se llena el atlas.
  - **A 120 Hz** (una corrida, con el cargador): Mezclada pierde 4,4 % en los nuevos y 4,3 % en los vistos.
- **Lo que se decidió después:** se quedan las tres opciones y se adoptó el renderer propio como único de la app de prueba; da la misma imagen que antes y no empeora el rendimiento. Por ahora no se pone un límite de elementos por post, y preparar en el servidor no hace falta para 60 Hz. Lo que sigue es la decimoquinta prueba.

Lo que se pidió.

Prueba corta, en dos tandas: unas 14 corridas y unos 45 minutos de celular entre las dos, con la verificación (*estimado con el ritmo de la decimotercera*), sin contar los barridos. **La primera tanda no espera al C++:** se implementa y se corre antes, y ya dice si guardar y adelantar alcanzan.

Objetivo: saber si guardar y adelantar la preparación, y hacerla en C++, dejan los lanzamientos sin posts a más de 100 ms de su borrador, también con posts que nunca se vieron. Con eso se cierra 60 Hz y se pasa a 120.
- **Alcance:** en la rama `spike/mobile-skia`, solo en Android, con Vulkan. La base es `arm3` con `vin`, `armlote`, `vplaca` y `vlfit`, 160 MB, sin `armhora`. Una fase nueva del corredor (`node tools/t3/run3.mjs p14`) guarda en `results/t14`, con las tablas en `resumen-14.md`.
- **Antes de medir:**
  1. **Las opciones,** cada una con su interruptor: `prepguarda` y `prepantes`, que se miden juntas ("las dos"), y `prepcpp`, que se suma a ellas ("las tres").
  2. **Feeds largas:** Varios, Toda extrema y Mezclada con 60 posts en lugar de 30, con las mismas semillas (los primeros 30 no cambian).
  3. **Un gesto nuevo, "nuevos y vistos":** se abre la feed, se espera 1 s desde que el primer post está completo, se baja con lanzamientos seguidos hasta el final y se vuelve a subir igual. Al bajar, todos los posts son **nuevos**; al subir, **ya vistos**. Se cuentan por separado.
  4. **Tres contadores:**
     - el costo de preparar, por partes: textos, elementos, programa, Fondo, plantillas y mandar los descriptores;
     - en qué hilo y en qué núcleo corrió cada preparación, grande o chico (`sched_getcpu`), y cuánto tardó en JavaScript y en C++;
     - cuántos posts entraron ya preparados, y cuántas veces una preparación adelantada demoró un borrador más de 50 ms.
- **Pasos:**
  - **Primera tanda, sin C++:**
    0. **Verificación corta:** 8 capturas de Varios después de bajar y volver, con las dos contra la base, con el criterio de la imagen de la decimotercera. Si falla, se para.
    1. **Varios,** 60 Hz, "nuevos y vistos": la base, una corrida, y las dos, 3 corridas. Si con las dos algún post pasa los 250 ms, se mira el registro antes de seguir.
  - **Segunda tanda, con C++** (se corre también si la primera cumple):
    2. **Verificación de `prepcpp`.** Si falla, se para.
       - **Los números:** en todos los posts de las cuatro feeds, el alto, las cajas, los nodos, las animaciones, las operaciones, el Fondo y las plantillas dan lo mismo que en JavaScript (tolerancia de 1e-3 px en las medidas; lo demás, exacto).
       - **La imagen:** los 24 lugares de siempre, contra la preparación en JavaScript, con el mismo criterio.
    3. **Varios,** 60 Hz, "nuevos y vistos": las tres, 3 corridas, y una más de las dos, para comparar en el mismo momento.
    4. **Toda extrema y Mezclada,** 60 Hz, "nuevos y vistos", con la mejor combinación. Una corrida de cada una.
    5. **Que nada empeore:** Varios y Toda extrema con la mejor, los tres gestos de la decimotercera. Una corrida de cada una.
    6. **La entrada a 120 Hz:** Mezclada y los Ejemplos, "nuevos y vistos", con la mejor y `vlhalf`. Una corrida de cada una. No cuenta para aprobar: los lanzamientos a 120 Hz nunca se midieron.
    7. **Barridos,** a 60 Hz, solo si aprueba. Van aparte de los 45 minutos.
- **Condiciones:** las de la decimotercera.
- **Aprueba** si, a 60 Hz, alguna de las dos combinaciones cumple todo esto (en Varios, la mediana de las 3 corridas) y su verificación aprueba:
  - ningún post más de 100 ms sin su borrador, **ni nuevo ni ya visto**, en las tres feeds;
  - menos del 5 % de cuadros perdidos en cada gesto y ninguna desaparición;
  - en el paso 5, lo que ya se pedía al bajar y al subir y bajar.
- **Cómo leerlo:**

  | Si… | Entonces… |
  |---|---|
  | Aprueba | Barridos. Con ellos se adopta el renderer propio, se borran `atlas.js` (la parte de las páginas) y `arm2.js`, y se pasa a 120 Hz. |
  | Cumplen las tres y las dos no | La preparación en C++ se queda. |
  | Cumplen las dos y también las tres | `prepcpp` se queda si mejora el rendimiento: baja el tiempo del hilo de JS por post o el tiempo sin borrador más que la diferencia entre corridas, sin perder más cuadros. |
  | `prepcpp` no mejora nada, o empeora | No se queda. |
  | Con las tres, los ya vistos cumplen y los nuevos no | Lo que tarda ya no es del hilo de JS. El costo por partes dice qué puede adelantar el servidor. |
  | `prepcpp` baja el hilo de JS y los borradores se demoran | Las preparaciones ocupan los hilos de armado: se prueba un tercer hilo. |
  | Fallan también los ya vistos | Lo preparado no se está usando, o la causa es otra: mirar qué hacía el hilo de JS en esos posts. |
  | Mandar los descriptores es más de un tercio del costo | Se arregla eso primero: mandarlos por partes o en un formato más chico. |
  | Preparar tarda mucho más en los núcleos chicos, y ahí caen los posts atrasados | Se prueba subir la prioridad del hilo que prepara mientras se desliza. |
  | Adelantar demora borradores | Se adelanta solo con el scroll quieto, o se parte la preparación en pasos. |
  | A 120 Hz, Mezclada pierde menos del 5 % y ningún post pasa los 100 ms | Lo que sigue son los picos de la GPU, no el armado. |
  | A 120 Hz aparecen posts atrasados que a 60 no | El hilo de render compite con el armado por los núcleos: se mide con una traza antes de tocar la GPU. |
- **Entregable:** `docs/spike-mobile-skia-14.md` ("Decimocuarta prueba") y su fila en el índice: posts nuevos y ya vistos por separado, el costo de preparar por partes, por núcleo y en cada lenguaje, 120 Hz y una recomendación: si se adopta el renderer propio.

#### Los posts a su propio ritmo (diseño; la decimoquinta prueba no aprobó)
Para llegar a 120 Hz sin limitar los elementos por post. El scroll y el Fondo se dibujan siempre a 120; lo de adentro de cada post se renueva a 120, 90, 80 o 60, según lo que tarda la GPU. Es la idea de `vlhalf`, llevada al post entero. Opción `vritmo`, solo a 120 Hz.

**Por qué.** De las corridas a 120 Hz de la decimotercera (con `vlfit`, `vlhalf` y `vf16`), en ms de GPU por cuadro:

| | Ejemplos | Mezclada | Toda extrema |
|---|---|---|---|
| Subir al atlas | 0 | 0,03 | 0,14 |
| Desenfocar en vivo | 0,42 | 0,30 | 0,49 |
| Fondo a baja resolución | 0,10 | 0,21 | 0,82 |
| Capas | 0 | 0,24 | 1,99 |
| Principal | 4,88 | 4,92 | 6,91 |
| **Total, media / p95** | 5,4 / 6,0 | 5,7 / 7,4 | 10,4 / 12,8 |
| Cuadros que pasan de 8,33 | 0 % | 0,7 % | 98 % |

- **A Toda extrema la frena la GPU,** y casi todo es pintar los posts.
- **A Mezclada no.** De los 171 cuadros que la app contó como perdidos, 13 se pasan por la GPU. En 141, el trabajo del hilo de render más el de la GPU pasa de 8,33 ms, en ese cuadro o en el anterior. Apunta a picos de la CPU, *sin confirmar*: también pasa en un 40 % de los cuadros buenos.

##### Cómo funciona
- **Un post a 120 se dibuja como hoy,** directo, sin nada de más.
- **Un post a menos de 120 va en una textura:** se pinta entero ahí, con lo de Alrededor, y en cada cuadro se copia a la pantalla en el lugar que le toca por el scroll. El orden entre posts no cambia.
- **Los ritmos** tienen patrón fijo, para que no se vea entrecortado:

  | Ritmo | Se renueva | Se pinta en cada cuadro |
  |---|---|---|
  | 90 | 3 de cada 4 cuadros | ¾ del post |
  | 80 | 2 de cada 3 | ⅔ |
  | 60 | 1 de cada 2 | ½ |

- **El trabajo, repartido parejo.** Sus dibujos se parten, en orden de pintado, en tramos que cuestan parecido, y cada cuadro pinta su parte en una textura que no se ve. Se muestra recién cuando está completa.
- **Una sola hora por renovación:** todos sus tramos usan la hora y el avance del scroll del cuadro en que se va a empezar a ver. Las animaciones no cambian de velocidad.
- **El scroll y el desvanecido,** como en `vlhalf`: la textura se corre un número entero de píxeles, se pinta una franja de más del lado por el que entra, y el desvanecido se corrige al copiar.
- **Se pinta de una vez,** aunque no le toque, si el post recién aparece, si pasó del borrador a lo completo o si la franja no alcanza.
- **`vlhalf`** queda para los posts a 120. En los demás no hace falta.
- **La memoria:** solo lo que se ve de cada post, más la franja, en dos juegos de páginas como las de las capas, de 21 MB cada una. Se estiman 2 o 3 páginas. Si no entra, ese post se dibuja directo.

##### Cómo se elige el ritmo
- **La meta son 7 ms de GPU de media** (*ajustable*), no 8,33: el p95 de Toda extrema está un 24 % por encima de su media.
- **Al entrar,** cada post empieza con el ritmo que sale de su costo estimado (sus áreas y sus variantes del shader), corregido con lo que la GPU viene tardando de verdad.
- **Baja rápido:** si la media de los últimos 4 cuadros pasa de 7,5 ms, baja un paso el post que más cuesta.
- **Sube despacio:** si con un paso más daría menos de 6,5 ms durante 30 cuadros seguidos, sube uno, primero el del centro.
- **Sin vaivén:** un post cambia como mucho una vez cada 250 ms.
- **Nunca menos de 60.**

##### Si a 60 no alcanza: menos resolución al deslizar rápido
Opción `vrapido`. Por encima de 1500 dp/s (*ajustable*), los posts que van en textura se pintan a 0,8 de la resolución, un 36 % menos de píxeles, y se agrandan en la copia, que ya se hacía. Vuelven a 1 por debajo de 800 dp/s. No es `vdyn`: aquella bajaba toda la pantalla casi siempre; esta depende de la velocidad y no suma una pasada.

##### Cuánto se espera
*Estimado con los tiempos de la decimotercera, sin medir:* en Toda extrema, unos 2,9 ms fijos (el Fondo, subir y copiar) y 9,5 de pintar los posts enteros.

| Ritmo | 90 | 80 | 60 |
|---|---|---|---|
| GPU (ms) | 10,0 | 9,2 | 7,6 |

Toda extrema quedaría a 60 y justa. Donde más rinde el ajuste es en los posts intermedios.

##### Vello, solo para la textura de los posts
Pedido del usuario. El renderer propio sigue con el Fondo, el scroll y los posts a 120, y Vello pintaría las texturas. Así no importa que no tenga desenfoque en vivo, que es del Fondo.
- **Qué podría ganar:** las capas, que resuelve en la misma pasada. En el mejor caso, Toda extrema a 60 bajaría de 7,6 a unos 6,1 ms.
- **Por qué puede no ganar:** sigue leyendo y mezclando cada elemento encimado, y lo que limita a esta GPU son las cuentas, no la memoria.
- **Lo que habría que resolver:** el tono de las cajas a color, partir su trabajo entre cuadros y compartir las texturas con nuestro Vulkan.
- **No se integra nada antes del filtro** de la decimoquinta prueba.

#### Decimoquinta prueba de rendimiento (hecha: no aprobó)
**Resultado (25 de diciembre de 2026, `docs/spike-mobile-skia-15.md`):** `vritmo` no baja la GPU. En Toda extrema, 9,6 ms por cuadro con todo a 120 y con todo a 60 (abajo se estimaban 7,6): cada fragmento cuesta más en la textura que en la pantalla, y copiar los posts suma 1,4 ms. `vrapido` tampoco alcanza y Vello no pasa el filtro (326 ms contra 29). Mezclada y los Ejemplos ya pierden menos del 5 % a 120 Hz sin `vritmo`. **Lo que se decidió después** (26 de diciembre, con el usuario): `vritmo` y `vrapido` quedan apagadas. Antes de bajar la frecuencia de la pantalla o de limitar elementos, se busca pintar menos: ver "Pintar menos en los posts: mallas justas, lo tapado y el desvanecido" y "Decimosexta prueba de rendimiento".

Lo que sigue es la prueba tal como se escribió. La base es la que aprobó la decimocuarta: el renderer propio con `prepguarda`, `prepantes` y `prepcpp`, 160 MB. Unas 18 corridas y unos 70 minutos de celular (*estimado*).

Objetivo: saber si con `vritmo` las feeds van a 120 Hz sin limitar los elementos, a qué ritmo quedan los posts, y si vale la pena integrar Vello.
- **Alcance:** en la rama `spike/mobile-skia`, solo en Android, con Vulkan, a 120 Hz. Una fase nueva del corredor (`node tools/t3/run3.mjs p15`) guarda en `results/t15`, con las tablas en `resumen-15.md`.
- **Antes de medir:**
  1. **Las opciones:** `vritmo` (elige solo), `vritmo=90`, `80` o `60` (fijo, para todos los posts), `vrapido` y `vadpf`.
  2. **`vadpf`:** avisarle a Android cuánto tiempo hay por cuadro y cuánto se usó (`PerformanceHintManager`), para el hilo de render. Si el celular no lo tiene, se anota y se saltea.
  3. **En el registro por cuadro:** el ritmo de cada post, la GPU de pintar y de copiar, cambios de ritmo por segundo, texturas usadas y posts que no entraron.
  4. **El filtro de Vello,** en un programa aparte: Rust con la última versión publicada, sin la feed.
- **Pasos:**
  0. **Verificación.** Si falla, se para.
     - **La imagen:** con el tiempo quieto, a 60, 80 y 90 contra 120, en los 24 lugares y en la feed `capas`, con el criterio de la decimotercera.
     - **Al deslizar:** lo copiado es lo pintado corrido un número entero de píxeles, sin bordes vacíos, también en los lanzamientos. Nunca se muestra una renovación a medias.
     - **Cambiar de ritmo** con el tiempo quieto no cambia la imagen.
  1. **La curva:** al bajar, Toda extrema con todo a 120, 90, 80 y 60, y Varios a 120 y 60. Una corrida de cada una.
  2. **El ritmo automático:** al bajar y con lanzamientos. Toda extrema y Mezclada, 3 corridas; Varios y los Ejemplos, una.
  3. **`vrapido`,** solo si Toda extrema no cumple en el paso 2: Toda extrema y Varios, una corrida de cada una.
  4. **Los picos de Mezclada:** una traza de 10 s, y una corrida con `vadpf`.
  5. **El filtro de Vello:** la misma escena sintética dibujada con Vello y con el renderer propio, seguidas y a pantalla completa: 2 y 8 capas de imagen, y 8 capas más 14 grupos con opacidad, como Toda extrema. Se miden la GPU, la CPU de armar la escena y si falta memoria.
  6. **A ojo, en el celular:** Toda extrema y la feed `capas`, a 120, 80, 60 y automático, sin decir cuál es cuál. No sirve un video: grabar la pantalla baja la app a unos 60.
- **Condiciones:** desenchufado, con más del 50 % de batería y las otras apps cerradas. Se anotan la batería y la temperatura.
- **Aprueba** si, a 120 Hz, al bajar y en los lanzamientos, con la mediana donde hay 3 corridas, y la verificación aprueba:
  - Mezclada, los Ejemplos y Toda extrema pierden menos del 5 % de los cuadros en la pantalla;
  - los posts de Mezclada y de los Ejemplos pasan al menos el 90 % del tiempo a 120;
  - los de Toda extrema, siempre a 60 o más;
  - ninguna desaparición.

  Varios y los posts a más de 100 ms de su borrador se anotan.
- **Cómo leerlo:**

  | Si… | Entonces… |
  |---|---|
  | A 60, Toda extrema queda cerca de los 7,6 ms estimados | El costo se reparte como se pensaba: se queda. |
  | A 60 baja bastante menos | Copiar o partir el trabajo cuesta de más: mirar cuánto es cada cosa antes de seguir. |
  | A 60 cumple y en automático pierde más | El ajuste reacciona tarde o va y viene: se corrigen la meta y los tiempos de espera. |
  | Los ritmos 80 y 90 se ven peor que 60 | Quedan solo 120 y 60. Lo decide el usuario. |
  | Se notan los cambios de ritmo | El ritmo se elige al entrar el post y no cambia mientras se ve. |
  | Toda extrema a 60 no cumple | `vrapido`. Si tampoco, el filtro de Vello decide qué sigue. |
  | La traza muestra picos del hilo de render en los cuadros perdidos de Mezclada | Se ataca lo que los causa. Si `vadpf` los baja, se queda. |
  | Vello dibuja la escena con grupos con al menos un 20 % menos de GPU, y armarla cuesta menos de 2 ms de CPU | Pasa el filtro: se diseña integrarlo para los posts. |
  | Vello no llega a ese 20 %, dibuja mal o le falta memoria | Se descarta. |
  | Aprueba | `vritmo` se queda y se cierra 120 Hz en este celular. |
- **Entregable:** `docs/spike-mobile-skia-15.md` ("Decimoquinta prueba") y su fila en el índice: la GPU en cada ritmo, a qué ritmo queda cada feed, qué causa los picos de Mezclada, el filtro de Vello y una recomendación.

#### Pintar menos en los posts: mallas justas, lo tapado y el desvanecido (diseño; la decimosexta prueba dejó `vfondoc` y `vmesh3` a 250)
Las tres primeras partes son ideas del usuario. No cambian cómo se ve la app; la cuarta sí, un poco (abajo).

**Por qué.** A 120 Hz, la GPU de Toda extrema tarda 9,6 ms de media y hay 8,33. Con los picos, la media tendría que quedar cerca de 7. Lo que cuesta es la cantidad de fragmentos: unos 0,37 ms por millón, es decir, cerca de 1 ms por cada pantalla entera que se pinta.

**De dónde salen los números.** Son de una simulación en la computadora (26 de diciembre de 2026) con los posts, las cajas y las mallas de la app: de 4 a 8 posts de Toda extrema y de 12 a 24 cuadros por corrida. Da unas 5,4 pantallas por cuadro en los posts. *Son aproximados: nada de esto se midió en el celular.*

##### 1. Mallas con los lados justos
Opción `vmesh3`. Hoy cada caja lleva un polígono convexo de hasta 16 lados por franja (`mesh.js`). `vmesh2` probó lo contrario, seguir más de cerca la forma con más piezas, y subió la GPU.
- **La regla:** un lado se queda solo si ahorra más píxeles de los que cuesta. Se parte del polígono de hoy y se saca, de a uno, el lado que menos área suma al sacarlo (se prolongan los dos vecinos hasta que se cruzan), mientras esa área, en píxeles de la pantalla, no pase del umbral. Mínimo, 3 lados.
- **El resultado depende del tamaño:** un elemento grande conserva muchos lados y uno chico se queda con pocos.
- **El umbral** se elige midiendo (`vmesh3` con 250, 1.000 o 4.000 píxeles). Los 1.000 salen de una cuenta: procesar todos los vértices del cuadro llevaba unos 0,8 ms, repartidos entre los 2.450 de la simulación. *Sin medir.*
- **Siempre contiene todo lo que contiene la malla de hoy,** así que no se pierde ningún píxel que se vea.
- **Se calcula al armar,** en los hilos de armado, con el tamaño de la caja sin animar.

| Malla | Pantallas pintadas | Vértices por cuadro |
|---|---|---|
| La de hoy | 5,49 | 2.450 |
| 8 lados para todos | 5,54 | 1.475 |
| 6 lados para todos | 5,63 | 1.137 |
| Umbral de 250 px | 5,50 | 1.499 |
| **Umbral de 1.000 px** | **5,52** | **1.226** |
| Umbral de 4.000 px | 5,58 | 983 |

Lo que se busca es bajar los vértices, no los fragmentos. Lo transparente que queda dentro de las mallas es cerca del 10 % de lo que pintan los posts (en la novena era el 25 % de la pasada principal, contado de otra forma y antes de `vlowm` y `vin`), y casi todo son huecos entre letras y dentro de las texturas, que un polígono no puede sacar.

##### 2. La malla interior: lo que tapa
Opción `vnucleo`. La malla de afuera no sirve para tapar, porque incluye bordes transparentes. Hace falta otra que abarque solo píxeles del todo opacos. `vocc` ya tenía una, pero muy conservadora: la forma achicada en pasos fijos, solo el pentágono del medio en la estrella y nada en el corazón.
- **Cómo se calcula,** al armar y con los píxeles de la caja: desde el centro de lo opaco (alfa 254 o más) se avanza en 128 direcciones hasta donde deja de serlo, menos 1 texel. Los vértices son 16, y cada uno usa la distancia más corta de las direcciones de alrededor (4 de cada lado), para que los lados no se salgan de lo opaco.
- **Se comprueba entera** antes de usarla, como los centros de `vocc`: si un píxel de adentro no es opaco, se achica un 10 % y se vuelve a probar, hasta 3 veces; si no, ese elemento no tapa.
- **Qué tiene:** las figuras y las imágenes. Las figuras sólidas usan su propio abanico, como en `vocc`.
- **Qué no:** los textos, las texturas, los grupos, lo que está dentro de otro elemento y lo que va en una capa.
- **Cuándo tapa:** solo si su opacidad final en ese cuadro es 1 (sin `blink` a medias y con el post sin desvanecer).
- **Cómo se usa,** igual que `vocc`: al empezar la pasada principal, las mallas interiores van de adelante hacia atrás, solo en la profundidad, y después se dibuja todo con la prueba de profundidad. Lo recortado por la tarjeta se corta a lo que la tarjeta no toca. También descarta el Fondo.

##### 3. El Fondo, recortado en la CPU
Opción `vfondoc`. No pintar el Fondo debajo de la tarjeta.
- **Hoy no se hace, aunque estaba escrito.** La oclusión del Fondo por la tarjeta (`occl`) quedó atada a `vdepth`, que está apagada: en los datos de la decimocuarta y la decimoquinta que se revisaron se usó en el 0 % de los cuadros. Además pedía una tarjeta quieta, y las de Toda extrema se mueven.
- **Qué se recorta:** cada caja y cada figura del Fondo en la pasada principal, también la que agranda lo de baja resolución. Se le resta la malla interior de la figura que cubre la tarjeta, movida con su matriz de ese cuadro y cortada por las esquinas redondeadas.
- **Con qué figura:** la rectangular más grande del post que cubra al menos el 30 % de la tarjeta, quieta o animada.
- **Cuándo:** con la misma condición que la malla interior: opacidad 1.
- **Pocas piezas:** restar un cuadrilátero deja como mucho 4 pedazos por caja. Si lo que se saltea de una caja mide menos que el umbral de `vmesh3`, no se corta.
- **Con `vnucleo` encendida,** la profundidad ya descarta lo mismo. Se miden por separado para saber cuál cuesta menos; las dos juntas no hacen falta.

##### 4. El desvanecido, del post entero
Opción `vdesv`. Los posts se desvanecen al alejarse del centro. Hoy eso va en cada elemento por separado, así que en un post desvanecido nada es opaco y no hay nada para descartar. Pasa justo entre dos posts, que es cuando la GPU más tarda.
- **Cómo:** los elementos del post se dibujan sin el desvanecido, como si estuviera en el centro. Después se vuelve a pintar el Fondo encima, con opacidad 1 menos la del post.
- **Por qué da lo mismo que desvanecer el post entero:** con `o` la opacidad del post, el resultado es `o` × post + (1 − `o`) × Fondo, también en los bordes suavizados.
- **Qué cambia a la vista:** en un post desvanecido ya no se ven los elementos de abajo a través de los de arriba. Es lo que hace la web, que desvanece el post como una sola pieza. Resuelve el pendiente "si el desvanecido de los posts lejos del centro va por vértice o por capa" si se adopta.
- **Dónde se repinta:** solo en las celdas de 32 px que toca algún elemento de ese post, con la misma grilla de `vlaymesh`. Va enseguida después de cada post, antes del siguiente.
- **Dos posts que se pisan** (lo de Alrededor de uno sobre las celdas del otro): esas celdas aclararían de más al de abajo. Se cuentan y se miran en la verificación.
- **Solo si el Fondo de ese cuadro está entero en la textura de baja resolución,** en un solo tramo, como en Toda extrema y Varios: así repintarlo es una lectura por píxel. En los demás se deja el desvanecido de hoy. *Pendiente de decidir, si la prueba sale bien:* si se acepta que unos posts se desvanezcan distinto que otros o si se busca otra forma para esos Fondos.
- **La opacidad propia de lo de Alrededor** (al pasar de un post al siguiente) sigue por elemento, como en la web.
- **El Fondo no se ahorra en los posts desvanecidos:** lo que se saltea abajo se pinta arriba. El ahorro es de los elementos tapados dentro del post.

##### Cuánto se espera
*Estimado con la simulación, en Toda extrema:*

| Parte | En promedio | Con un post en el centro | Entre dos posts |
|---|---|---|---|
| `vmesh3` | hasta 0,4 ms, si los vértices cuestan lo que se supone | igual | igual |
| `vnucleo` | 0,2 ms | 0,7 ms | 0 |
| El Fondo (`vfondoc`, o `vnucleo`) | 0,15 ms | 0,5 ms | 0 |
| `vdesv`, con `vnucleo` y el Fondo | unos 0,5 ms más las mallas | como sin ella | unos 0,5 ms |

Con todo, Toda extrema bajaría de 9,6 a unos 9 ms. **No alcanza para 120 Hz;** la prueba dice cuánto de esto es real.

##### Lo que queda para después
En este orden, y solo si lo anterior no alcanza (pedido del usuario):
1. seguir buscando cómo no volver a pintar en cada cuadro lo que casi no cambió;
2. sacar el desvanecido de los posts;
3. bajar la frecuencia de la pantalla en las feeds pesadas, a 90 o a 60 Hz (el Moto g84 tiene un modo de 90, según GSMArena; *sin comprobar en el celular*), o limitar los elementos por post.

`vritmo` y `vrapido` quedan apagadas y afuera de esta prueba.

#### Decimosexta prueba de rendimiento (hecha)
**Resultado (27 de diciembre de 2026, `docs/spike-mobile-skia-16.md`):** queda `vfondoc`, que baja la GPU 0,14 ms quieta en Toda extrema y 0,10 al bajar en Varios. `vmesh3` a 250 baja en todos los pares, pero 0,08 ms como mucho. `vnucleo` pinta un 19 % menos de fragmentos con un post en el centro y aun así sube la GPU, porque la profundidad cuesta más de lo que ahorra. `vdesv` la sube 0,2 a 0,3 ms: repintar el Fondo cuesta más de lo que se saltea. `vmesh3` y `vfondoc` juntas dan 0,22 ms como mucho, menos de los 0,3 de la regla de abajo: recortar ya no rinde. Toda extrema queda en 9,49 ms al bajar, con 26,6 % de cuadros perdidos. **Se adoptan `vfondoc` y `vmesh3` a 250** (decisión del usuario; la segunda, aunque sola no llega al mínimo de 0,1 ms): van encendidas por defecto en la app de prueba. **Lo que sigue** (27 de diciembre, con el usuario): los datos crudos mostraron 1,9 ms por cuadro de más al deslizar, fuera de nuestro renderer. Antes de "Lo que queda para después" se mira eso y la transformación del Fondo por pasos: ver "El tiempo de más al deslizar y la transformación por pasos" y "Decimoséptima prueba de rendimiento".

Lo que sigue es la prueba tal como se escribió.

La base es la que quedó adoptada, con `merge`, más `vlhalf`, a 120 Hz y con 160 MB. Unos 60 a 80 minutos de celular (*estimado*).

Objetivo: saber cuánto baja la GPU cada parte de "Pintar menos en los posts: mallas justas, lo tapado y el desvanecido" y cuáles se quedan. **No se espera que Toda extrema llegue a 120 Hz,** así que no se aprueba ni se desaprueba por eso.
- **Alcance:** en la rama `spike/mobile-skia`, solo en Android, con Vulkan. Una fase nueva del corredor (`node tools/t3/run3.mjs p16`) guarda en `results/t16`, con las tablas en `resumen-16.md`.
- **Condiciones:** desenchufado, con más del 50 % de batería y las otras apps cerradas. Se anotan la batería y la temperatura.
- **Antes de medir:**
  1. **Las opciones:** `vmesh3` con su umbral (`vmesh250`, `vmesh1000` y `vmesh4000`), `vnucleo`, `vfondoc` y `vdesv`. `vdesv` funciona también sola, para poder compararla.
  2. **También con la preparación en C++** (`prepcpp`): hoy no cubre los centros opacos. La fuente sigue siendo JavaScript (`mesh.js`).
  3. **En el registro por cuadro:** los fragmentos de la pasada principal (con la consulta que ya existe, que no cambia los shaders), los vértices y pedazos, cuántas mallas interiores taparon, el área del Fondo que se salteó, el área repintada por `vdesv`, las celdas donde se pisan dos posts, y la CPU de cada parte.
  4. **La verificación que ya estaba apagada:** que `occlFramesPct`, o su reemplazo, no dé 0 en Toda extrema con un post en el centro. Es el error que se escapó hasta ahora.
- **Cómo se compara.** Entre corridas la GPU varía de 0,3 a 0,7 ms, más que lo que se espera de cada parte. Por eso:
  - **de a pares:** base y parte, una después de la otra, 4 veces, alternando cuál va primero. Vale la mediana de las 4 diferencias;
  - **dos gestos:** al bajar (15 s), y **quieto en 6 lugares** (4 s cada uno, con las animaciones andando y la misma hora de inicio): 3 con un post en el centro y 3 entre dos posts. Quieto hay menos ruido, porque no hay carga;
  - **los fragmentos y los vértices** dicen si la parte hace lo que tiene que hacer, aunque los ms no se distingan.
- **Pasos:**
  0. **Verificación** (abajo). Si una parte falla, se arregla o queda afuera; las demás siguen.
  1. **El umbral de las mallas:** Toda extrema con `vmesh250`, `vmesh1000` y `vmesh4000`, contra la base. Sigue el que más baja la GPU.
  2. **Cada parte sola:** `vnucleo` y `vfondoc`, en Toda extrema y Varios.
  3. **Las ideas juntas:** el umbral elegido con `vnucleo` o con `vfondoc` (la que más baje; si `vnucleo` gana, `vfondoc` no suma), en Toda extrema y Varios.
  4. **Con el desvanecido:** lo del paso 3 más `vdesv`, contra lo del paso 3, en Toda extrema y Varios.
  5. **Que nada empeore:** lo que haya quedado, contra la base, en Mezclada y los Ejemplos, al bajar y con lanzamientos; y en Toda extrema y Varios con lanzamientos. Una corrida de cada una.
  6. **A ojo, en el celular:** Toda extrema con `vdesv` y sin ella, sin decir cuál es cuál. Se pregunta si se nota el cambio en los posts desvanecidos y cuál se ve mejor.
- **Verificación,** con el tiempo quieto, en los 8 lugares de siempre de Toda extrema, Varios y Mezclada, y en `capas`:
  - `vmesh3`, `vnucleo` y `vfondoc`, contra la base: el criterio del atlas en mosaicos (como mucho el 0,1 % de los píxeles con más de 1 nivel de diferencia, 10 con más de 3 y ninguna recta). El control son dos capturas de la base;
  - `vdesv`, contra el post armado entero en una capa y copiado con su opacidad (solo para verificar; no se mide): como mucho el 0,5 % de los píxeles con más de 3 niveles, sin contar las celdas donde se pisan dos posts, que se cuentan aparte. En los posts sin desvanecer, el criterio de arriba;
  - en la computadora: la malla con menos lados contiene a la de hoy, y la interior cae entera sobre píxeles opacos, para todas las cajas de las cuatro feeds y 80 posts al azar. C++ da lo mismo que `mesh.js`.
- **Se queda una parte** si pasa la verificación, baja la GPU de Toda extrema o de Varios en al menos 3 de los 4 pares, con una mediana de 0,1 ms o más en alguno de los dos gestos, no sube la otra feed más de 0,1 ms y no hace perder más cuadros en ninguna. `vdesv`, además, si el usuario acepta cómo se ve.
- **Cómo leerlo:**

  | Si… | Entonces… |
  |---|---|
  | Con menos vértices la GPU baja | La regla sirve: queda el umbral que más baje. |
  | Bajan los vértices a la mitad y la GPU no cambia | Los vértices no cuestan lo que se suponía: queda la malla de hoy. |
  | Bajan los fragmentos y la GPU no | La profundidad cuesta lo mismo que ahorra: gana `vfondoc`, que no la usa, o ninguna. |
  | `vnucleo` descarta mucho menos de 0,2 pantallas por cuadro en Toda extrema | Tapa menos que en la simulación: mirar cuántas mallas interiores no pasan la comprobación. |
  | Quieto baja y al bajar no | La carga o la CPU se comen la ganancia: mirar la CPU de cada parte. |
  | `vdesv` baja la GPU entre dos posts | Se queda, si se acepta cómo se ve, y se diseña qué hacer con los Fondos nítidos. |
  | `vdesv` no la baja | Repintar el Fondo cuesta lo que ahorra: queda el desvanecido de hoy. |
  | Todo junto baja menos de 0,3 ms | Recortar ya no rinde: se pasa a "Lo que queda para después". |
- **Entregable:** `docs/spike-mobile-skia-16.md` ("Decimosexta prueba") y su fila en el índice: la GPU, los fragmentos y los vértices de cada parte, qué se queda, cuánto falta para 120 Hz y una recomendación.

#### El tiempo de más al deslizar y la transformación por pasos (medido en la decimoséptima prueba)
Sale de revisar los datos crudos de la decimosexta prueba (ver "7. Revisión de los datos crudos" en `docs/spike-mobile-skia-16.md`). No cambia cómo se ven los posts.

##### 1. El tiempo de más al deslizar
- **Qué pasa:** con la GPU al límite y la feed quieta, cada cuadro tarda lo mismo que la GPU de nuestro renderer. Al deslizar tarda unos 1,9 ms más, que esa medición no ve. En una simulación, explica cerca de la mitad de los cuadros perdidos de Toda extrema y Varios.
- **Causa probable, sin confirmar:** la feed se dibuja detrás de una lista transparente (FlashList) con las celdas vacías, que solo sirve para deslizar. Al moverse, Android redibuja su ventana en cada cuadro, con la misma GPU.
- **Cómo se comprueba:** opción `vrecorre`, solo para medir. El renderer repite por su cuenta un recorrido grabado de un scroll normal, con la lista quieta. La carga de los posts sigue esa misma posición.
- **Si se confirma,** se diseña un scroll sin vistas que se muevan: Android lee el dedo y calcula la posición y el impulso, y se los pasa al renderer. *Pendiente de diseñar:* los toques, la accesibilidad y el rebote, que hoy da la lista. No se implementa antes de la prueba.

##### 2. La transformación del Fondo, por pasos (idea del usuario)
- **Opción `vpasos`:** cada figura desenfocada que cambia de forma usa pasos ya desenfocados y guardados, y el shader mezcla los dos más cercanos. Hoy se dibuja y se desenfoca en cada cuadro.
- **El código ya existe,** dentro de `vsoft` (séptima prueba). `vsoft` se descartó por su otra mitad: la fórmula para óvalos y rectángulos, que cuesta mucho por píxel. `vpasos` usa pasos para todas las formas, sin la fórmula.
- **Se guarda** solo la forma. El color, la posición y las animaciones se aplican al dibujar, como hoy.
- **Se arman antes de que empiece la transformación,** como mucho los de una figura por cuadro. Hoy `vsoft` los arma todos juntos en el primer cuadro, y eso haría un pico. Si no llegan a tiempo, esa figura se desenfoca en vivo.
- **Opción `vquieto`:** si la forma no cambió desde el cuadro anterior, no se vuelve a desenfocar. Ya estaba en el diseño ("si no se desliza, no se recalcula nada"), pero en la decimosexta se rehizo en casi todos los cuadros con la feed quieta entre dos posts.
- **Cuánto se espera** (*estimado*): unos 0,6 ms menos en los cuadros con transformación, 0,35 de media al deslizar.

##### Lo que queda para cuando se haga la app
Con la feed quieta, repintar solo la zona que se anima, o nada si no se anima nada. No ayuda a llegar a 120 Hz (esos posts ya cumplen), pero bajaría el gasto de batería. *Sin diseñar.*

#### Decimoséptima prueba de rendimiento (hecha)
**Resultado (29 de diciembre de 2026, `docs/spike-mobile-skia-17.md`):** con la lista quieta (`vrecorre`), lo que sobra baja de 1,9–2,0 ms a 0,47 y 0,98 en Toda extrema y a 0,53 en Varios: según la regla de abajo, las vistas son una parte. La traza muestra que al deslizar se redibujan en cada cuadro la ventana de la lista **y la barra de navegación de Android,** y que `vrecorre` frena también a la barra (de 102 a 42 veces por segundo). `vpasos` con `vquieto` baja la GPU 0,49 ms o más en los cuadros con transformación, en los 3 pares, y con la feed quieta ya no se desenfoca nada: cumplen para quedarse, con una salvedad sobre cuánto cuesta armar los pasos. A 90 Hz, con todo junto, Toda extrema pierde 8,4 % de los cuadros y Varios 7,8 %: no cumplen. **Se adoptan `vpasos` y `vquieto`** (decisión del usuario): van encendidas por defecto en la app de prueba. **Queda por decidir** (modo Claude y usuario): si se prueba con la barra de navegación oculta antes de diseñar el scroll sin vistas, y qué se hace con las feeds pesadas (limitar los elementos o aceptar 60 Hz).
Corta: 20 corridas y 2 trazas, unos 25 minutos de celular (*estimado*). Responde tres preguntas: de dónde sale el tiempo de más al deslizar, cuánto baja la transformación por pasos y si a 90 Hz las feeds pesadas cumplen.
- **Alcance:** en la rama `spike/mobile-skia`, solo en Android, con Vulkan. La base es la de la decimosexta con `vfondoc` y `vmesh3` a 250. Una fase nueva del corredor (`node tools/t3/run3.mjs p17`) guarda en `results/t17`, con las tablas en `resumen-17.md`.
- **Condiciones:** desenchufado, con más del 50 % de batería y las otras apps cerradas. Se anotan la batería y la temperatura.
- **Se agrega a las tablas "lo que sobra":** el tiempo medio entre cuadros menos la GPU media, solo en los tramos de 24 cuadros con la GPU media por encima de lo que dura un cuadro.
- **Pasos,** en Toda extrema y Varios, al bajar 15 s:
  0. **Verificación,** con el tiempo quieto, en 8 lugares a mitad de una transformación. `vpasos` contra la base: 2 niveles de diferencia media como mucho en las zonas desenfocadas, y nada fuera de ellas (el criterio de `vlowm`). `vquieto`: ningún píxel distinto. Si una falla, queda afuera y lo demás sigue.
  1. **El tiempo de más:** el scroll normal contra `vrecorre`, con el mismo recorrido. 2 pares en Toda extrema y 1 en Varios (6 corridas). Aparte, una traza de 5 s de cada uno en Toda extrema, para ver qué ventanas dibujan.
  2. **Los pasos:** `vpasos` con `vquieto`, contra la base. 3 pares en Toda extrema y 1 en Varios (8 corridas), también quieta 4 s en 2 lugares entre dos posts.
  3. **Todo junto y 90 Hz:** lo que haya servido, a 120 y a 90, y la base a 90. Una corrida de cada una por feed (6 corridas). Antes se comprueba que el celular tenga el modo de 90 Hz; si no, se anota y se saltea. Si `vrecorre` sirvió, va incluida: dice hasta dónde se llegaría con el scroll arreglado.
- **Cómo leerlo:**

  | Si… | Entonces… |
  |---|---|
  | Con `vrecorre`, lo que sobra baja de 0,5 ms | Eran las vistas de Android: se diseña el scroll sin vistas. |
  | Baja, pero sigue por encima de 0,5 ms | Las vistas son una parte: buscar el resto en la traza. |
  | No baja | No son las vistas: mirar en la traza qué más usa la GPU al deslizar. |
  | `vpasos` baja la GPU 0,2 ms o más en los cuadros con transformación, en los 3 pares, y no pierde más cuadros | Se queda. |
  | Baja menos, o aparecen picos al armar los pasos | No se queda: sigue el desenfoque en vivo. |
  | `vquieto` pasa la verificación y con la feed quieta casi no se desenfoca | Se queda. |
  | A 90 Hz, las dos feeds pierden menos del 5 % | 90 Hz sirve para las feeds pesadas. Usarlo lo decide el usuario. |
  | A 90 Hz tampoco cumplen | Queda limitar los elementos, o aceptar 60 Hz en esas feeds. |
- **Entregable:** `docs/spike-mobile-skia-17.md` ("Decimoséptima prueba"), corto, y su fila en el índice.
