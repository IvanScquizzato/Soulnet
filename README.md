# Soulnet

Red social donde cada usuario puede personalizar casi por completo el aspecto (y más adelante la interacción) de sus publicaciones.

Las decisiones de diseño y producto viven en `CLAUDE.md` del proyecto de Claude; acá se registra cada cambio.

Prototipo del editor de posts: https://claude.ai/artifact/2H9nkvHuCUwXJSqq64x4wB (versión anterior, sin galería: https://claude.ai/artifact/423i3y1neHxbvKByKATeUT)

## Cómo correrlo
Monorepo con workspaces de npm. Necesita Node 20.19 o más nuevo (mejor 22: el SDK de S3 deja de dar soporte a Node 20 en 2027) y Docker para la base y el almacenamiento.

```
npm install          # también compila los tipos de packages/model
npm run dev          # editor en http://localhost:5173
npm test             # tests del modelo y del servidor (el servidor necesita npm run db:up)
npm run build        # modelo, editor (apps/web/dist) y servidor (apps/api/dist)
```

Servidor:
```
npm run db:up                         # PostgreSQL (5432) y MinIO (9000; consola en 9001) con Docker
cp apps/api/.env.example apps/api/.env
npm run db:migrate                    # crea las tablas
npm run db:seed                       # usuarios, estilos y posts de ejemplo (imprime sus X-User-Id)
npm run dev:api                       # API en http://localhost:3000
```

Estructura:
- `packages/model/` (`@soulnet/model`): el modelo de datos compartido por el cliente y el servidor. `clean.js` (`clean()`, `cleanRuns()`, `cleanAssets()`, `cleanGallery()`), listas cerradas, formas (`shapes.js`), el árbol de elementos dentro de otros (`tree.js`), color y contraste, presets, paletas y posts de ejemplo. Sin dependencias del navegador ni de React. El cliente lo importa por archivo (`@soulnet/model/clean`) y el servidor entero (`@soulnet/model`).
- `apps/web/` (`@soulnet/web`): el editor (React + Vite).
  - `src/render/`: el renderer. `look.js`: funciones puras de estilo a presentación (post y alrededor, con formas y recortes); `feed.js`: el fondo de la feed y su transformación al deslizar; `anim.js`: las animaciones (efecto en función del tiempo y del scroll); `letters.js`: la máscara de letras de los campos de texto que tienen elementos dentro; `gallery.js`: la caja y el recorte de la galería y la reproducción de sus videos según el scroll.
  - `src/components/`: el post, los elementos (con lo que tienen dentro), la galería (`Gallery.jsx`) y los puntos y asas para mover y redimensionar.
  - `src/editor/`: el panel (pestañas, subherramientas, controles), la edición de texto con estilos (con la galería como un párrafo más), el menú "+" y la subida de fotos y videos (`media.js`).
  - `src/App.jsx`: estado del post, historial (deshacer/rehacer), feed y gestos.
- `apps/api/` (`@soulnet/api`): el servidor (NestJS + Prisma + PostgreSQL), ver abajo.

Por ahora el editor no usa el servidor: el post se guarda en el navegador (`localStorage`), igual que en el prototipo, y las fotos y videos de la galería van en IndexedDB (no entran en `localStorage`); el post guarda solo sus ids.

## Servidor (`apps/api`)
Implementa el "Modelo de dominio" de `CLAUDE.md`. Valida todo estilo, texto y galería con `clean()`, `cleanRuns()` y `cleanGallery()` de `@soulnet/model` antes de guardarlo (guarda la versión limpia; nunca confía en lo que manda el cliente).

- `prisma/schema.prisma`: usuarios, seguimientos, posts (con respuestas y borrado marcado), me gusta, feed, estilos con versiones, estilos guardados, fuentes y archivos. Los datos del estilo, el texto y la galería se guardan como JSON; las imágenes de decoración (`a1`…) y los elementos de la galería (`m1`…) se unen a sus archivos en tablas aparte (`StyleImage`, `GalleryItem`).
- La migración inicial agrega reglas que la base hace cumplir sola: nadie se sigue a sí mismo; una versión de estilo no se modifica nunca y una pública no vuelve a ser privada; no se borran estilos, versiones, sus imágenes ni posts.
- Archivos: el cliente pide `POST /files` (tipo y tamaño), sube directo a MinIO/S3 con la URL firmada (firma el tipo y el tamaño) y confirma con `POST /files/:id/complete` (medidas y duración). `GET /files/:id` redirige a una URL firmada de descarga. El bucket se crea solo al arrancar.
- Las imágenes oficiales de MinIO ya no están en Docker Hub; `docker-compose.yml` usa la de Chainguard (`cgr.dev/chainguard/minio`), compilada del código oficial.
- Tests (`apps/api/test`, Vitest): de punta a punta contra Postgres y MinIO reales, con una base (`soulnet_test`) y un bucket (`soulnet-test`) aparte.

Rutas (`X-User-Id` identifica al usuario; las marcadas con · se pueden usar sin identificarse):
| | |
|---|---|
| Usuarios | `POST /users`· · `GET /me` · `PATCH /me` · `GET /users/:username`· · `GET /users/:username/posts`· |
| Seguimientos | `PUT`/`DELETE /users/:username/follow` · `GET /users/:username/followers`· · `GET /users/:username/following`· |
| Estilos | `POST /styles` (versión 1, privada) · `GET /styles/:id`· · `GET /me/styles` · `PUT`/`DELETE /me/styles/:id` (guardar / dejar de tener) |
| Versiones | `GET /styles/:id/versions/:n`· · `POST /styles/:id/versions` (modificar: versión nueva basada en otra) · `POST /styles/:id/versions/:n/publish` · `GET /styles/:id/versions/:n/posts`· |
| Posts | `POST /posts` (con `replyToId` es una respuesta) · `GET /posts/:id`· · `DELETE /posts/:id` · `GET /posts/:id/replies`· · `PUT`/`DELETE /posts/:id/like` · `GET /posts/:id/likes`· |
| Feed | `GET /feed` |
| Fuentes | `GET /fonts`· · `POST /fonts` · `GET /me/fonts` · `PUT`/`DELETE /me/fonts/:id` |
| Archivos | `POST /files` · `POST /files/:id/complete` · `GET /files/:id`· |

Pendiente (marcado con `TODO(producto)` en el código, hasta que se defina en `CLAUDE.md`):
- **Registro e inicio de sesión.** Hoy `POST /users` crea un usuario sin contraseña y cada pedido dice quién es con el encabezado `X-User-Id`. Es solo para desarrollo.
- **El algoritmo de la feed.** `GET /feed` lee la feed guardada; solo el seed la llena (con todos los posts).
- **Cómo un estilo usa una fuente agregada por un usuario.** `font` sigue siendo una lista cerrada de 13 familias en `clean()`.
- Límites provisorios que `CLAUDE.md` no fija: nombre de usuario (3–30 letras, números o `_`), nombre visible (50), bio (300), nombres de estilos, versiones y fuentes (40), imágenes (8 MB), fuentes (10 MB).
- El proveedor de almacenamiento en producción.
- El editor todavía no publica en el servidor.

## Registro de decisiones
- 2026-11-27 — Sistema de estilos v0: el estilo de un post es un objeto de datos validado por `clean()`, nunca CSS libre; el texto va separado del estilo.
- 2026-11-27 — Las posiciones dentro del post se guardan como fracciones (0–1) de su ancho y alto actuales, no en píxeles, para que la composición se conserve en cualquier resolución. Pendiente: punto de anclaje y si los tamaños también son proporcionales.
- 2026-11-27 — Mobile first: todo se diseña primero para celular. El editor tiene la vista previa a pantalla completa y un panel inferior con pestañas, subherramientas y un solo control a la vez.
- 2026-11-27 — En pantallas grandes, el editor se muestra como una columna de 390 px (antes 480 px), igual al ancho de referencia del celular.
- 2026-11-27 — Estilos de texto: el usuario guarda hasta 4 configuraciones de letra con nombre (además de Base) y las aplica a partes del texto mientras escribe. Heredan de Base lo que no cambian. El texto se guarda como fragmentos `{ t, s }`, sin formato.
- 2026-11-27 — Los estilos de texto no tienen límite de cantidad, y un estilo nuevo se crea copiando la configuración del que se está editando.
- 2026-11-27 — Crear un estilo de texto: el botón "+ Nuevo" abre un menú para elegir entre un estilo predeterminado o copiar uno existente.
- 2026-11-27 — El menú para crear estilos de texto es un desplegable chico junto al botón "+ Nuevo" que no tapa el post.
- 2026-11-27 — Fondo por capas de color: el fondo es una pila de colores, cada uno con forma (rectángulo o círculo), posición, tamaño y distancia de transición, todo proporcional al post. Reemplaza al relleno sólido o degradado.
- 2026-11-27 — Fondo: los círculos se pueden estirar en óvalo; la posición de cada color se cambia solo arrastrándolo sobre el post; Textura pasa a ser una pestaña aparte; el panel se minimiza arrastrándolo hacia abajo.
- 2026-11-27 — Fondo de la feed: cada post tiene un fondo para toda la pantalla que, al deslizar, se transforma capa por capa en el del post siguiente. Se edita en Fondo eligiendo "Feed".
- 2026-11-27 — El fondo de la feed se mantiene igual mientras un post está en el centro y cambia solo al pasar al siguiente.
- 2026-11-27 — Texturas como capas: se agregan desde "+ Nuevo" en Fondo, se pueden poner delante o detrás de cualquier color y funcionan también en el fondo de la feed. La pestaña Textura se integra en Fondo.
- 2026-11-27 — Elementos con ubicación: cada color o textura puede ir en el fondo de la pantalla, alrededor del post (lo sigue por fuera) o dentro del post. Reemplaza al selector Post / Feed.
- 2026-11-27 — Los elementos alrededor del post se desvanecen al pasar al siguiente post. Con el panel minimizado en Fondo, la fila de elementos queda visible para elegirlos y moverlos.
- 2026-11-27 — La pestaña Fondo se llama Elementos. Tocar afuera deselecciona y oculta los controles sobre el post; el tamaño de un elemento se cambia arrastrando sus bordes.
- 2026-11-27 — Los elementos se eligen tocándolos sobre el post. El texto del post solo se edita desde la pestaña Texto.
- 2026-11-27 — Nuevos elementos: campo de texto e imagen, con ubicación, posición y tamaño como los demás. Las imágenes se guardan aparte y el estilo solo las nombra.
- 2026-11-27 — Los elementos de alrededor pueden ir delante del post (tapando lo de debajo). El botón para agregar elementos es solo "+". En Marco, el borde pasa a ser una capa ("Capa") que puede ir debajo o encima de los elementos del post, o encima de todo.
- 2026-11-28 — El elemento "Color" se llama Figura. Nuevas formas para figuras, texturas e imágenes: triángulo, rombo, pentágono, hexágono, estrella y corazón. En el fondo, cualquier forma se transforma en otra al deslizar.
- 2026-11-28 — Ubicación Fondo / Alrededor / Dentro: un elemento puede ir dentro del post o dentro de otro elemento, que lo recorta con su forma (en un campo de texto, con sus letras). Lo de adentro hereda la ubicación y la capa del contenedor, tiene su propio orden y lo acompaña al moverse; hasta 3 niveles.
- 2026-11-28 — Cualquier elemento puede contener otros: figuras, texturas, imágenes y campos de texto (en estos, lo de adentro rellena las letras).
- 2026-11-28 — Se quita la pestaña Azar ("Sorpréndeme" pasa a Estilos) y se agrega la pestaña Animaciones: cada elemento puede tener hasta 4 animaciones predefinidas (qué cambia y en función del tiempo, del scroll o de los dos). Los elementos de fondo y de alrededor tienen una animación fija que no se puede quitar (transformarse / desvanecerse al pasar al siguiente post).
- 2026-11-28 — Nuevo elemento Grupo: no se ve ni recorta; lo de adentro hereda su ubicación, capa, caja y animaciones, y puede tomar su color, forma, transición y estilo de texto ("Del grupo") o tener los suyos.
- 2026-11-28 — La fila de elementos se pliega: lo que está dentro de un contenedor solo aparece al elegirlo. "Mostrar solo" (primera opción de las subherramientas) atenúa temporalmente todo menos ese contenedor y lo de adentro.
- 2026-11-28 — Posts de ejemplo rediseñados con las herramientas nuevas y dos nuevos (Dreamcore y Frutiger Aero), que también se suman a Estilos completos. Al aplicar un estilo completo se agregan los estilos de texto que usan sus campos de texto.
- 2026-11-28 — Enfoque en la feed: los posts que se alejan del centro se desvanecen. Más espacio al final de la feed para apreciar el último post.
- 2026-11-29 — Galería de fotos y videos adjuntos: hasta 16 por post, en un bloque que se desliza de costado y que el usuario ubica en el texto (arriba, abajo o entre párrafos). Los videos se reproducen solos y sin sonido mientras el post está centrado. Se edita en la nueva pestaña Galería. Son contenido, aparte de las imágenes de decoración.
- 2026-11-29 — El prototipo suma la galería de fotos y videos (nuevo enlace). Falta implementarla en el repo.
- 2026-11-29 — Modelo de dominio (sección "Modelo de dominio" de `CLAUDE.md`, con diagrama de clases): usuarios, estilos, posts, me gusta, seguimientos y feed. Las tipografías son un catálogo global de fuentes. No hay comentarios aparte: una respuesta es un post que apunta al que responde, con todo lo que tiene un post, y se puede responder a respuestas sin límite.
- 2026-11-29 — Estilos con versiones: modificar un estilo crea una versión nueva y cada post usa una versión concreta, así los posts viejos no cambian y se sabe qué posts usa cada versión. Las versiones nuevas del autor original son privadas hasta que las publica (con un post o desde un menú). Un estilo puede estar guardado por muchos usuarios: copiar el estilo de un post es guardarlo, no crear otro, y se puede contar cuántos lo tienen. Nadie elimina un estilo, solo deja de tenerlo. Las respuestas se ven debajo del post que responden, con un botón, y no aparecen en la feed. El algoritmo de la feed queda pendiente.
- 2026-11-29 — Versiones de estilo con autor y nombre: una versión no se modifica nunca, registra su autor y puede tener un nombre propio. Cualquier usuario que tenga un estilo puede modificarlo creando una versión nueva del mismo estilo, privada hasta que su autor la hace pública; una versión pública no vuelve a ser privada. Al publicar, el usuario elige qué versión usa. Los posts se pueden borrar: quedan marcados como borrados y sus respuestas siguen apuntando a ellos.
- 2026-11-29 — Un post borrado conserva todos sus datos y solo muestra un mensaje de que fue borrado. Cada usuario tiene fuentes guardadas, aparte de las que usan sus estilos, y puede usarlas en cualquier estilo; las fuentes no tienen versiones.
- 2026-11-29 — Los usuarios pueden agregar fuentes nuevas además de las del catálogo inicial, sin que se registre quién las agregó.
- 2026-11-29 — Tecnología: monolito con cliente pesado; backend en NestJS con TypeScript y base de datos PostgreSQL. El servidor reutiliza el código del modelo para validar todo antes de guardarlo.
- 2026-11-29 — ORM: Prisma.
- 2026-11-29 — Monorepo con workspaces (`apps/web`, `apps/api`, `packages/model`) para compartir el modelo entre cliente y servidor. Archivos subidos en almacenamiento compatible con S3, con MinIO en desarrollo y subida directa con URL firmada; el proveedor de producción queda pendiente.
