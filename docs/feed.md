# Soulnet — Feed y recomendación

> Parte de la documentación de diseño de Soulnet. El índice, los principios y las reglas para trabajar están en `CLAUDE.md`, en la raíz del repo.

## Feed y recomendación
> Esta sección **no es borrador**: se puede implementar. Los números marcados como *ajustables* son valores iniciales: van juntos en un solo archivo del servidor (`apps/api/src/feed/config.ts`), así se pueden probar otros sin tocar el resto.

Hay tres feeds:

| Feed | Para quién | Cómo se arma |
|---|---|---|
| **Para vos** | con cuenta | personalizada: ver "Para vos (con cuenta)" |
| **Para vos** | sin cuenta | la misma para todos, por popularidad: ver "Para vos (sin cuenta)" |
| **Siguiendo** | con cuenta | cronológica, sin algoritmo: ver "Siguiendo" |

- **Ninguna feed tiene respuestas** (ver "Modelo de dominio") ni posts borrados. Si un post se borra después de quedar en un lote ya armado, el servidor lo saltea al servir la página.
- **Los estilos son lo que más se premia.** Guardar el estilo de un post o usarlo para publicar es la interacción que más suma: el algoritmo favorece los posts que hacen que otros quieran expresarse con su estilo, no solo los que reciben más me gusta.
- **Variedad ante todo.** La feed tiene que mostrar muchas estéticas distintas. El parecido con lo que le gusta al usuario suma poco, y el reordenamiento castiga poner seguidos posts que se parecen.
- **El usuario no controla el algoritmo:** no hay "No me interesa", ni "Por qué veo esto", ni ajustes de la feed. Filtrar por estilos se hace en la búsqueda (ver "Búsqueda"), que no cambia la feed.

### Puntos de un post
Cada post tiene **puntos** (`P`): la suma, con pesos, de los usuarios distintos que interactuaron con él. **El autor no cuenta**, y cada usuario cuenta una vez por tipo de interacción (cinco respuestas de la misma persona suman como una).

| Interacción | Peso (ajustable) | Qué se cuenta |
|---|---|---|
| Me gusta | 1 | usuarios con un `MeGusta` en el post |
| Respuesta | 2 | usuarios con al menos una respuesta directa no borrada |
| Cita | 2 | usuarios con al menos un post no borrado que lo cita |
| Guardar el estilo desde este post | 8 | usuarios con un `EstiloGuardado` cuyo `desdePost` es este post. Si después lo dejan de tener, deja de contar |
| Usar el estilo de este post | 12 | usuarios con al menos un post no borrado cuyo `estiloDesde` es este post |

- **Desde qué post se guardó un estilo** (`EstiloGuardado.desdePost`, nuevo, 0..1): al tocar Guardar en la hoja de Estilo abierta desde el pie de un post, se registra ese post. Queda vacío si se guarda desde otro lugar, si el usuario ya tenía el estilo (no cambia) o si el post es del propio usuario.
- **De qué post vino el estilo** (`Post.estiloDesde`, nuevo, 0..1): al publicar, si el usuario tiene guardado el estilo de la versión que usa y ese `EstiloGuardado` tiene `desdePost`, el post nuevo lo copia. Así, usar un estilo que guardaste desde un post le suma a ese post aunque lo uses días después desde Mis estilos, y también si publicás con una versión nueva que creaste de ese estilo (es el mismo estilo). Vale igual para respuestas y posts que citan.
- `Post.puntos` lo recalcula cada 5 minutos (*ajustable*) un proceso programado, para los posts publicados en los últimos 30 días; los más viejos conservan el último valor.

### Popularidad
Cuánto vale un post para todos, sin importar quién mira. Baja con la edad, como en Hacker News:

`popularidad = (1 + P)^0.8 / (horas + 2)^1.5`

`horas` es el tiempo desde que se publicó. Los dos exponentes son *ajustables*. El `1 +` le da una chance a un post recién publicado que todavía no tiene interacciones.

### Vector estético
Cada `VersionDeEstilo` de post tiene un **vector estético** (las de perfil no lo tienen: la feed no las usa): una lista de números entre 0 y 1 que resume cómo se ve. Lo calcula `styleVector(data)` en `packages/model` (función pura, sin navegador) a partir de sus `DatosDeEstilo` ya pasados por `clean()`. Como una versión no cambia nunca, se calcula **una sola vez**, al crearla, y se guarda (`StyleVersion.vector`); la migración lo calcula para las que ya existen. Se guarda también qué fórmula lo calculó (`StyleVersion.vectorVersion`): si la fórmula cambia, un script recalcula todos.

El vector junta cinco grupos. Cada grupo se normaliza a largo 1 por separado y después se juntan, así ninguno pesa más que otro por tener más números. Un grupo sin nada (por ejemplo, sin animaciones) queda en ceros.
1. **Tipografía:** la familia de Base (una posición por cada una de las 13; con una fuente agregada por un usuario, todas en 0), `bold`, `italic`, `upper`, `size` y `tracking` llevados a 0–1 según su rango, y `textFx` (una posición por cada efecto).
2. **Color:** el acento y los colores de las figuras y texturas. Cada color pesa según su área (`w × h`, con `w` y `h` acotados a 1; el acento pesa 0.25). Se calculan la luminosidad media, la saturación media y cómo se reparte el tono en 6 sectores de 60° (cada color suma a su sector su peso × su saturación, así los grises no cuentan como tono).
3. **Composición:** cantidad de elementos (`mín(1, n / 20)`), y la proporción de cada tipo (fig, tex, text, image, group), de cada ubicación (Fondo, Alrededor, Dentro del post), de cada forma (las 8) y de cada patrón de textura (los 7), y la transición media (`soft`).
4. **Movimiento:** cantidad de animaciones (`mín(1, n / 10)`), la proporción de cada efecto (los 9) y la de animaciones en función del tiempo, del scroll y de los dos.
5. **Marco:** `border`, `radius`, `pad` y `|tilt|` llevados a 0–1 según su rango, y `shadow` (una posición por cada valor).

Las imágenes de decoración y la galería no cuentan: su contenido no es parte de la estética del estilo.

- **Parecido** entre dos versiones: la similitud coseno de sus vectores. Va de 0 a 1, porque todos los números son positivos. Dos posts con la misma versión tienen parecido 1.
- **Gusto del usuario:** la suma de los vectores de las versiones de los posts con los que interactuó en los últimos 90 días, cada uno con el peso de la tabla de puntos, normalizada. Con menos de 5 interacciones el usuario todavía no tiene gusto: su parecido con cualquier post es 0 y la fuente "Estética parecida" no trae nada. Se calcula al armar cada lote.

### Para vos (con cuenta)
Se arma por **lotes** en cuatro pasos: juntar candidatos, puntuarlos, reordenarlos y guardarlos.

**1. Candidatos.** Posts publicados en los últimos 7 días, sin respuestas, sin borrados, sin los del propio usuario y sin los que ya se le mostraron en las últimas 72 h. Vienen de cinco fuentes (un post puede venir de varias; se guarda una vez, con todas sus fuentes):

| Fuente | Qué trae | Hasta (*ajustable*) |
|---|---|---|
| Seguidos | los más recientes de las cuentas que sigue | 300 |
| Tus estilos | posts de otros que usan una versión de un estilo cuyo autor original es el usuario, o una versión de la que el usuario es autor | 200 |
| Populares | los de mayor popularidad | 300 |
| Estética parecida | los de mayor parecido con el gusto del usuario | 100 |
| Nuevos | publicados en las últimas 48 h con menos de 5 puntos, los más recientes | 100 |

Si entre todas las fuentes hay menos de 200 candidatos, la ventana se amplía a 30 días y, si siguen faltando, a todos los posts. Si aun así hay menos de 20, se aceptan también los mostrados hace más de 24 h. Los demás ya vistos solo vuelven con la última feed, cuando se terminan los nuevos (ver "Cuando no quedan posts nuevos", en el paso 4).

**2. Puntaje.**

`puntaje = popularidad × (1 + 1.0 · sigue + 0.5 · afinidad + 3.0 · tuEstilo + 0.3 · parecido)`

(los cuatro pesos son *ajustables*)
- `sigue`: 1 si el usuario sigue al autor; si no, 0.
- `afinidad`: cuánto interactuó el usuario con posts de ese autor en los últimos 30 días: los puntos que le dio (con la tabla de puntos) / 10, como mucho 1.
- `tuEstilo`: 1 si el post usa una versión de un estilo cuyo autor original es el usuario, o una versión de la que el usuario es autor; si no, 0. Es el que más pesa: ver que otros usan lo que creaste es lo más valioso de la feed.
- `parecido`: el parecido del post con el gusto del usuario. Pesa poco a propósito: la feed tiene que mostrar mucha variedad.

**3. Reordenamiento (variedad).** La lista se arma de a un lugar, de arriba hacia abajo. En cada lugar va el candidato con mayor **puntaje ajustado** que cumple las reglas:
- `puntaje ajustado = puntaje × (1 − 0.6 × el mayor parecido con los últimos 3 elegidos)` (*ajustable*). Así, lo que se parece a lo que se acaba de ver baja.
- **Reglas:**
  - no es del mismo autor que el anterior, y no hay más de 2 del mismo autor cada 20 lugares;
  - no usa el mismo estilo (cualquier versión) que el anterior, y no hay más de 2 del mismo estilo cada 20 lugares;
  - su parecido con el anterior es menor que 0.9;
  - los que vienen **solo** de Estética parecida ocupan como mucho 1 de cada 5 lugares.
- Si ningún candidato cumple todas, se van relajando en este orden hasta que alguno cumpla: el parecido con el anterior, el límite de Estética parecida, las del estilo y las del autor.
- **Exploración:** uno de cada 6 lugares (el 6.º, el 12.º…) es para el candidato de Nuevos con mayor puntaje ajustado que cumpla las reglas. Si no hay, ese lugar sigue el criterio de siempre. Así, un post de alguien sin seguidores también llega a la gente.

**4. Lotes y páginas.**
- Un lote tiene hasta 200 posts (*ajustable*) y se guarda en `ItemDeFeed` (ver "Modelo de dominio"): posición, número de lote, fuentes y cuándo se mostró.
- `GET /feed` **sin cursor** arma un lote nuevo, salvo que el último se haya armado hace menos de 2 minutos: entonces sirve la última feed desde el principio. La **última feed** es el último lote pedido sin cursor más los que le siguieron al deslizar (`Feed.primerLote` dice con cuál empezó).
- **Con cursor** (`<lote>:<posición>`) sirve la página siguiente del mismo lote (y, en la última feed, de los que le siguen). Al servir una página, sus posts quedan **mostrados** (`mostradoEn`): eso es lo que los saca de los candidatos de las próximas 72 h.
- Cuando el lote se termina, el pedido siguiente arma otro a continuación (sin los ya mostrados ni los de la última feed). Si no queda ningún candidato, `next` es `null`.
- **Cuando no quedan posts nuevos**, un pedido **sin cursor** vuelve a mostrar la última feed desde el principio y en el mismo orden, sin armar otro lote. Si hay posts nuevos pero son menos de 200, van primero y el lote se completa hasta 200 con los de la última feed, en su orden, sin repetir ninguno y guardados sin fuentes. Los borrados no vuelven. El lote que sigue a otro que se terminó no se completa: quien está deslizando los acaba de ver, y la feed no terminaría nunca.
- El proceso programado borra los `ItemDeFeed` de más de 7 días.

### Para vos (sin cuenta)
La misma para todos, ordenada por popularidad. La arma el proceso programado cada 5 minutos (*ajustable*) y reemplaza a la feed sin cuenta provisoria (ver "Cuentas e inicio de sesión"):
- **Candidatos:** posts de los últimos 7 días, sin respuestas ni borrados, con la misma ampliación de la ventana.
- **Puntaje:** la popularidad.
- **Reordenamiento:** el mismo, con las reglas de autor, estilo y parecido y la exploración (no hay Estética parecida ni gusto).
- **Instantánea:** se guarda una lista de hasta 500 posts (`FeedGlobal`: instantánea, posición, post). El cursor es `<instantánea>:<posición>`. Se conservan las instantáneas de la última hora, así quien está deslizando no ve saltos; con el cursor de una instantánea que ya no existe, se sigue con la actual, sin repetir los posts que ese cliente ya recibió en la página anterior.

### Siguiendo
Cronológica, sin algoritmo: los posts (sin respuestas ni borrados) de las cuentas que sigue el usuario, del más nuevo al más viejo. El cursor es el id del último post recibido.

### Implementación
- **Dentro del monolito.** Se evaluó un microservicio aparte, con su propia base y los cambios enviados con un outbox transaccional (con broker o pedidos del servicio), y se descartó por ahora: armar un lote necesita casi todo el dominio (posts, me gusta, estilos guardados, seguimientos, autores de estilos y versiones, borrados), así que habría que copiar todo eso a otra base, con eventos que llegan desordenados o tarde. Medido, el cálculo entra cómodo en el monolito si sale del hilo principal (ver abajo). Se vuelve a evaluar si la base de datos o el despliegue lo piden; si se separa, el servicio devuelve solo ids de posts y el monolito los completa.
- **`FeedModule`** en `apps/api`. Las fuentes, el puntaje y el reordenamiento son funciones puras (se prueban sin base de datos); las consultas van aparte.
- **Fuera del hilo principal.** Node atiende todos los pedidos con un solo hilo: un cálculo de decenas de milisegundos ahí frena a todos los demás pedidos de esa instancia. Por eso el puntaje y el reordenamiento corren en un grupo de *worker threads* (con `piscina`), con tantos hilos como núcleos menos uno. El hilo principal hace las consultas, le pasa al hilo los candidatos (ids, números y vectores en `Float32Array`, transferidos sin copiar) y recibe los ids ordenados con sus fuentes. Más carga se cubre con más núcleos o más instancias de la API.
- **Cálculo obligatorio del reordenamiento** (da exactamente el mismo orden que aplicar las reglas tal como están escritas, pero unas 7 veces más rápido: medido, 31 ms de mediana y 39 ms de p95 por lote con 1000 candidatos, contra 164 y 196 ms):
  - Los vectores se guardan normalizados, así el parecido es el producto punto.
  - Los candidatos se ordenan una vez por puntaje. Como el puntaje ajustado nunca supera al puntaje, la búsqueda de cada lugar se corta en el primer candidato cuyo puntaje no supera al mejor ajustado encontrado.
  - Cada candidato guarda su parecido con los últimos 3 elegidos (3 números). Al elegir un post, se calcula un solo producto punto por candidato y reemplaza al más viejo; el parecido con el anterior es uno de esos tres.
  - Cuántos posts hay de cada autor y de cada estilo entre los últimos 19 elegidos se lleva en dos mapas que se actualizan al elegir, sin volver a contar.
- **Estética parecida:** los vectores de las versiones que usan los posts de la ventana se guardan en memoria en cada hilo (unos 6 MB con 20.000 versiones) y los renueva el proceso programado; no se leen de la base en cada lote. Los 100 más parecidos se eligen sin ordenar la lista entera.
- **Límite de pedidos:** con cuenta, hasta 30 pedidos a `GET /feed` por minuto por usuario; los que pasan responden 429. Con la reutilización del lote (2 minutos), recargar seguido no arma lotes nuevos.
- **Medición:** cada lote es un span con sus pasos (consultas, espera del hilo, cálculo y guardado) y una métrica por paso, para ver la mediana y el p95 (ver "Observabilidad" en "Tecnología").
- **Proceso programado** con `@nestjs/schedule`, cada 5 minutos: recalcula los puntos, arma la instantánea sin cuenta y borra los `ItemDeFeed` viejos. Toma un lock de PostgreSQL (`pg_try_advisory_lock`) para que, si algún día hay varias instancias del servidor, corra en una sola.
- **El vector estético** se guarda como lista de números (`Float[]` en Prisma, `real[]` en PostgreSQL). Los parecidos se calculan en el servidor sobre los candidatos, que son cientos. Para "Estética parecida", el gusto se compara con los vectores de las versiones que usan los posts de la ventana (una vez por versión, no por post).
- **Índices:** `Post(publicadoEn)`, `Post(estiloDesde)`, `EstiloGuardado(desdePost)` e `ItemDeFeed(usuario, mostradoEn)`.
- El seed deja de llenar la feed de cada usuario: se arma sola con el algoritmo.
- **Más adelante:** si la cantidad de posts lo pide, pasar el vector a **pgvector** (extensión de PostgreSQL para buscar vectores parecidos, con un índice HNSW). Hace falta una imagen de PostgreSQL que la traiga (`pgvector/pgvector`) y en Prisma se usa como tipo no soportado con consultas SQL.
