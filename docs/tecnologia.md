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
- **Lo que se cachea** de una versión es solo lo que no cambia nunca: `key`, `id`, `styleId`, `number`, `type` (post o perfil), `name`, `data` e `images` (el mapa `a1 → id de archivo` de las imágenes de decoración; sus URLs vencen, así que viajan aparte: ver "Archivos: URLs firmadas que viajan con los datos"). Lo que sí cambia no se cachea ni viaja con los posts: el nombre del estilo, el autor original y el autor de la versión (su nombre visible y su avatar pueden cambiar), cuántos posts usan la versión, cuántos tienen guardado el estilo y si la versión es pública. La hoja de Estilo lo pide al abrirse.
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
