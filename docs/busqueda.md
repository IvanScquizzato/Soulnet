# Soulnet — Búsqueda

> Parte de la documentación de diseño de Soulnet. El índice, los principios y las reglas para trabajar están en `CLAUDE.md`, en la raíz del repo.

## Búsqueda
> Esta sección **no es borrador**: se puede implementar. Los números marcados como *ajustables* son valores iniciales: van juntos en `apps/api/src/search/config.ts` (los del servidor) y `apps/web/src/search/config.js` (los del cliente).
>
> Lo que esta sección cambia en otras pantallas (la barra inferior con Buscar y los botones nuevos de la hoja de Estilo, Mis estilos y el menú del perfil) se implementa junto con ella, aunque "Interfaz de la aplicación" siga en borrador.

Referencia visual: https://claude.ai/artifact/ML2sFTfQ9N9kzUPBbK89AH (pantallas 14 a 20: Buscar vacío, escribiendo con sugerencias, resultados de posts como feed y en cuadrícula, la hoja de filtros, perfiles y estilos). Si la referencia y este texto no coinciden, gana este texto.

Buscar **posts, perfiles y estilos**, por texto y con muchos filtros, sobre todo **estéticos**: en Soulnet lo que más dice de un post es cómo se ve, así que se tiene que poder buscar por eso (colores, tipografías, formas, movimiento, marco…). Es el lugar donde el usuario sí elige qué ver: la feed sigue sin ajustes (ver "Feed y recomendación").

- **Simple de usar, potente si se quiere.** Escribir y buscar ya da resultados; los filtros están a un toque, se eligen tocando muestras visuales (colores, letras escritas en su fuente, íconos de formas), nunca escribiendo valores.
- **Un solo juego de filtros estéticos para las tres pestañas.** Los mismos filtros de estética valen para posts (su versión de estilo), perfiles (su versión de perfil puesta) y estilos (sus versiones).
- **Buscar no cambia la feed.** El servidor no guarda qué busca cada usuario ni lo usa para recomendar. Lo que se hace con los resultados (me gusta, guardar un estilo…) cuenta como siempre. Los resultados no quedan como mostrados en la feed (`mostradoEn`).
- **No es una sección para explorar.** Sin texto ni filtros, Buscar no muestra contenido recomendado (ver "Buscar vacío").

### Dónde está
- **Barra inferior:** Inicio, **Buscar** (ícono de lupa), Mis estilos y Perfil (cuatro objetivos de 52 px, con 8 px entre ellos) y, aparte, a la derecha, el "+". El elegido va en blanco (la lupa, con el trazo más grueso); los demás, en blanco al 62%. Buscar se usa sin cuenta (ver "Sin cuenta", abajo). Entre las secciones de la barra se desliza hacia el lado de la elegida (ver "Transiciones entre vistas").
- **Pantalla de Buscar** (mobile first, principio 7; todo en px de la referencia de 390 × 844, con las zonas seguras sumadas):
  - **Arriba**, la barra de vidrio de siempre (52 px de alto, a 52 px del borde de arriba, 12 px de margen a los costados): las pestañas **Posts / Perfiles / Estilos** en una pastilla, como "Para vos / Siguiendo" (cada una de 36 px de alto; la elegida, blanca con texto oscuro). En Posts, a la derecha, un botón de 44 px para cambiar la vista (ver "Resultados").
  - **Abajo**, al alcance del pulgar: el **campo de búsqueda**, una pastilla de vidrio de 52 px de alto, con 12 px de margen a los costados y 12 px por encima de la barra inferior (a 106 px del borde de abajo): lupa, el texto ("Buscar en Soulnet" mientras está vacío) y, con texto, un botón "×" de 44 px que lo borra y vuelve a Buscar vacío. Justo encima del campo (12 px), la **fila de filtros** (ver "Filtros").
  - **Fondo:** en Posts, el de siempre (el Fondo del post centrado, como en la feed). En Buscar vacío, mientras se escribe, en Perfiles, en Estilos y en la cuadrícula de Posts, el fondo neutro de la aplicación.
  - Lo que hay en la pantalla se desliza por detrás de las barras, del campo y de la fila de filtros, que quedan fijos; al final del contenido queda espacio suficiente para que lo último se vea entero por encima de ellos.
- **Otras entradas** (abren Buscar ya armado, como una búsqueda nueva):
  - **Hoja de Estilo:** **"Ver posts con este estilo"** (Posts, filtro Estilo = este estilo, todas sus versiones; en una versión de perfil, Perfiles con ese estilo puesto) y **"Buscar parecidos"** (solo en versiones de post: Posts, Parecido a esta versión). Nada más: lo que trae el estilo (tipografías, colores) no se toca para buscar.
  - **Mis estilos:** en cada estilo, la acción "Ver posts con este estilo".
  - **Perfil**, en el menú "…" de la barra superior: **"Buscar en sus posts"** (Posts, De = ese @usuario).

### Escribir
- Tocar el campo (o el texto ya buscado) lo abre para escribir: el campo sube con el teclado, como la barra para escribir un post, y la barra inferior queda detrás del teclado. Lo de atrás se atenúa. Atrás cierra el teclado y vuelve a lo que había, sin buscar.
- **Sugerencias mientras se escribe** (después de 250 ms sin escribir), en una tarjeta de vidrio justo encima del campo, con filas de 48 px:
  1. **"Buscar «texto» en Posts"** (o en Perfiles, o en Estilos: la pestaña actual), resaltada.
  2. **Perfiles**, con su rótulo: hasta 3 (avatar con su forma, nombre visible y @usuario) cuyo @usuario o nombre visible empieza con lo escrito.
  3. **Estilos**, con su rótulo: hasta 3 (un cuadrado con "Aa" en la tipografía y los colores de la versión, el nombre del estilo y "de @autor") cuyo nombre empieza con lo escrito.
  Tocar un perfil abre el perfil; un estilo, su hoja de Estilo; la primera fila o la tecla de buscar del teclado (`enterkeyhint="search"`), la búsqueda completa en la pestaña actual. Un rótulo sin resultados no se muestra.
- **Cómo coincide el texto:** sin distinguir mayúsculas ni acentos; cada palabra tiene que aparecer (la última puede estar a medio escribir: "atar" encuentra "atardecer"); entre comillas, la frase exacta. Hasta 100 caracteres.
  - **Posts:** el texto del post (sus fragmentos juntos). No el de los campos de texto del estilo, que es estilo.
  - **Perfiles:** @usuario, nombre visible y bio. Una "@" al principio se ignora.
  - **Estilos:** el nombre del estilo y los nombres de sus versiones visibles.
- El texto se comparte entre las tres pestañas: cambiar de pestaña repite la búsqueda ahí.

### Filtros
**La fila de filtros** (se desliza de costado, sin barra de desplazamiento; pastillas de 44 px de alto con 6 px entre ellas y 12 px de margen al principio), de izquierda a derecha:
1. **"Filtros"**, de vidrio, con un ícono de controles y, si hay filtros activos, su cantidad en un círculo blanco. Abre la hoja completa.
2. Los **activos**: blancos con texto oscuro, cada uno con su resumen ("Violeta + Rosa", "Fraunces", "Últimos 7 días", "Con movimiento") y un "×" de 36 px adentro que lo quita al instante. Los de colores muestran antes del texto un punto de cada color elegido, encimados.
3. Los **sugeridos** de la pestaña, de vidrio, con una flecha hacia abajo, sin activar:
   - Posts: Orden, Fecha, Tipografía, Tiene, Colores, Movimiento.
   - Perfiles: Orden, Relación, Seguidores, Colores, Tipografía.
   - Estilos: Orden, Tipo, Colores, Tipografía, Formas.
   Un sugerido que se activa pasa a la parte de los activos.

**Hojas de filtros.** Tocar un filtro de la fila abre una hoja chica con solo ese filtro; "Filtros", la hoja completa. Las dos suben desde abajo (con el rebote de siempre) sobre los resultados atenuados.
- **La hoja completa** sube hasta el 85% de la pantalla, con esquinas de 28 px arriba y el agarre de siempre. Arriba: **"Filtros · <pestaña>"** y un "×" de 44 px. Después, las secciones, cada una con su rótulo en mayúsculas chicas, en este orden: **Orden**, **Colores**, **Tipografía**, **Formas**, **Movimiento**, los propios de la pestaña (Posts: Tiene, Tipo, De, Estilo; Perfiles: Relación, Perfil, Seguidores, Crea estilos; Estilos: Tipo, De, Míos, Guardado por), **Fecha** (no en Perfiles) y el resto de los de estética (Luz, Intensidad, Efecto de texto, Elementos, Patrón de textura, Ubicación, Marco y, en Perfiles y Estilos, Perfil). Fija abajo: **"Limpiar"** (quita todos los filtros, no el texto ni el orden) y **"Listo"**, que dice cuántos filtros quedan activos ("Listo · 2 filtros").
- **Los cambios se aplican al cerrar la hoja**, de cualquier forma (Listo, el "×", arrastrando, tocando afuera o con Atrás).
- **Cómo se ven las opciones:**
  - **Orden:** un selector segmentado (una pastilla con una opción por parte; la elegida, blanca).
  - **Colores:** círculos de 32 px dentro de objetivos de 44, en una fila que se desliza de costado. El elegido lleva un anillo blanco separado por un borde del color de la hoja y una tilde (oscura sobre blanco y amarillo, blanca sobre los demás). Debajo, una línea que dice qué se va a buscar: "Tocá uno o varios.", "Posts donde el rojo pesa al menos un 15%.", "Posts que tienen violeta y rosa, todos juntos." o "Posts con cualquiera de estos colores." (con el nombre de la pestaña que corresponda).
  - **Tipografía:** cuadrados de 60 px con "Aa" escrito en cada familia y su nombre debajo, en una fila que se desliza.
  - **Formas:** cuadrados de 48 px con el ícono de cada forma, en una fila que se desliza.
  - **Movimiento, Tiene, Fecha y los demás** con opciones de texto: pastillas de 40 px de alto en filas que se acomodan solas (pasan a la línea siguiente). La elegida, blanca con texto oscuro.
  - Las muestras animadas (íconos de movimiento) se quedan quietas con "reducir movimiento".

**Cómo se combinan:** filtros distintos se suman (tienen que cumplirse todos). Dentro de un filtro con varias opciones elegidas aparece, a la derecha de su rótulo, un selector **"Cualquiera / Todas"**: por defecto **Cualquiera** (alcanza con una), salvo en Colores, que arranca en **Todas** (elegir rojo y negro busca esa paleta). Los filtros de una sola opción (Orden, Fecha, Luz, Intensidad, Tipo, Relación, Perfil, Seguidores, Guardado por) no lo tienen: elegir otra opción reemplaza a la anterior.

**Los filtros se recuerdan por pestaña.** Los de estética valen en las tres y se conservan al cambiar de pestaña; los propios de una pestaña quedan guardados en ella. Un filtro que no aplica a la pestaña actual no se muestra.

#### Estética (Posts, Perfiles y Estilos)
Salen de los **rasgos** de cada versión (ver "Rasgos de un estilo", abajo). Un post coincide según su versión; un perfil, según su versión de perfil puesta (sin una, no coincide con ningún filtro de estética); un estilo, si **alguna** de sus versiones visibles cumple **todos** los filtros de estética a la vez.

| Filtro | Opciones |
|---|---|
| Colores | rojo, naranja, amarillo, verde, cian, azul, violeta, rosa, blanco, gris, negro (muestras: `#e5484d`, `#f2811d`, `#f5d90a`, `#46a758`, `#12b5c9`, `#3e63dd`, `#8e4ec6`, `#e93d82`, `#f5f5f5`, `#8b8d98`, `#0b0b0e`) |
| Luz | Claro / Oscuro (la tarjeta del post o del perfil) |
| Intensidad | Colorido / Apagado |
| Tipografía | las 13 familias (cualquier lugar del estilo: Base, nombre, estilos de texto, pestañas) |
| Efecto de texto | Suave, Duro, Brillo, Contorno, 3D |
| Formas | las 8 (de figuras, texturas e imágenes) |
| Elementos | Figuras, Texturas, Campos de texto, Imágenes, Grupos, Letras rellenas (algo dentro de un campo de texto) |
| Patrón de textura | los 7 |
| Ubicación | Con Fondo de pantalla, Con Alrededor |
| Movimiento | Quieto, Con movimiento, los 9 efectos (Flotar, Vaivén, Órbita, Latir, Estirar, Balanceo, Girar, Parpadear, Arcoíris), Con el tiempo, Al deslizar |
| Marco | Con borde (y su tipo de línea), Con sombra (Suave, Dura, Brillo), Inclinado; Esquinas: Rectas, Redondeadas, Muy redondeadas |
| Perfil (solo Perfiles y estilos de perfil) | Tarjeta (Al costado, Centrada, Avatar grande), Forma del avatar, Botón Seguir (Pastilla, Rectángulo, Contorno), Indicador de pestañas |
| Parecido a | un post o una versión de post, con su mini y un "×"; solo se pone desde "Buscar parecidos". En Posts y Estilos. En la fila de filtros, su resumen es "Parecidos a @usuario" o "Parecidos a <nombre del estilo>" |

#### Posts
| Filtro | Opciones |
|---|---|
| Tipo | **Posts** (por defecto; incluye los que citan) / Respuestas / Todo. Una respuesta se muestra con la línea "Responde a @usuario" arriba, como en el perfil |
| Tiene | Fotos, Videos, Cita a otro post, Solo texto (sin galería ni cita) |
| De | hasta 5 @usuarios (se eligen con las sugerencias de perfiles), o **Cuentas que sigo** |
| Estilo | un estilo (todas sus versiones o una sola, a elegir), o **Mis estilos creados** (estilos cuyo autor original soy, o versiones mías, como la fuente "Tus estilos" de la feed) |
| Fecha | Cualquiera / Últimas 24 h / Últimos 7 días / Últimos 30 días / Último año / Entre dos fechas |
| Orden | **Relevantes** (solo con texto) / **Destacados** (la popularidad de la feed: puntos y edad) / **Recientes** / **Parecidos** (solo con Parecido a) |

#### Perfiles
| Filtro | Opciones |
|---|---|
| Relación | Que sigo / Que no sigo / Que me siguen |
| Perfil | Con estilo de perfil / De vidrio (sin versión de perfil) |
| Seguidores | Más de 10 / 100 / 1.000 / 10.000 |
| Crea estilos | autor original de algún estilo que usa al menos otro usuario en un post |
| Orden | **Relevantes** (solo con texto) / **Más seguidos** / **Recientes** (fecha de alta) |

#### Estilos
| Filtro | Opciones |
|---|---|
| Tipo | Post / Perfil / Los dos (por defecto). Coincide si tiene alguna versión visible de ese tipo |
| De | hasta 5 @usuarios (autor original) |
| Míos | Creados por mí (autor original o de alguna versión) / Que tengo / Que no tengo |
| Guardado por | Más de 10 / 100 / 1.000 usuarios |
| Fecha | de la versión que coincide (cuándo se hizo pública; las privadas propias, cuándo se creó), con las mismas opciones que en Posts |
| Orden | **Relevantes** (solo con texto) / **Más guardados** / **Más usados** (posts que usan alguna de sus versiones) / **Recientes** / **Parecidos** (solo con Parecido a; el estilo mismo no aparece) |

**Orden por defecto:** Parecidos si hay "Parecido a"; si no, Relevantes si hay texto; si no, Destacados (Posts), Más seguidos (Perfiles) o Más guardados (Estilos). En el selector solo aparecen las opciones que valen en ese momento (sin texto no hay Relevantes; sin "Parecido a", no hay Parecidos). El orden es el pedido, tal cual: la búsqueda no reordena por variedad como la feed.

### Resultados
- **Posts, como feed** (la vista por defecto): posts enteros, con su Fondo, lo de Alrededor, el mismo enfoque y transición, el espacio entre posts, "Ver más" y el pie que funciona. **Las palabras que coinciden se resaltan** en el texto del post: el fragmento conserva su estilo de texto y su fuente, con el acento del post detrás (con 3 px de margen a los costados) y, adelante, el color de la tarjeta del post (el de su figura de Dentro del post más grande); si ese par no llega al contraste mínimo, la letra va en negro o en blanco, el que contraste más. Solo se resalta en los resultados de una búsqueda con texto.
- **Posts, en cuadrícula:** el botón de la barra de arriba (ícono de cuatro cuadrados; en la cuadrícula, el de una tarjeta, para volver) cambia de vista. Dos columnas con 10 px entre ellas y 16 px de margen, de posts en miniatura (como la cita: con su tarjeta, sus elementos de Dentro del post, su marco, su encabezado y su texto, sin Fondo, Alrededor ni pie), **cuadrados** (cortados a `1 × el ancho de la mini`, con "…" al final de la última línea que entra, sin "Ver más"), sobre el fondo neutro de la aplicación, para recorrer muchas estéticas rápido. Las animaciones de sus elementos siguen andando. Tocar una mini abre el post (viaja y crece como el post tocado en la feed). La vista elegida se recuerda en el dispositivo.
- **Perfiles:** una lista de **tarjetas** de perfil, del ancho de la pantalla menos 32 px, con 14 px entre ellas, cada una con su versión de perfil (o de vidrio, si no tiene) y todo lo que está en px achicado en proporción a `0.75` (como la cita), sin Fondo, Alrededor ni pestañas: avatar con su forma y su anillo, nombre visible con su estilo, "@usuario · N seguidores" y la bio cortada a 2 líneas con "…", con la disposición de la tarjeta (Al costado, Centrada o Avatar grande). **Seguir** funciona ahí mismo (pasa a "Siguiendo"; sin cuenta, abre la hoja para entrar). Tocar la tarjeta (fuera de Seguir) abre el perfil. Fondo neutro.
- **Estilos:** una **cuadrícula de dos columnas** (16 px entre filas, 10 px entre columnas, 16 px de margen). Cada estilo muestra una **muestra** de 150 px de alto de la versión que coincide (si coinciden varias, la más usada; si empatan, la más nueva) y, debajo, en la fuente de la aplicación: el nombre del estilo (14 px, negrita) y "de @autor · N lo tienen" (12 px; en las de perfil, "· N perfiles"; en las privadas propias, "tuyo · vN sin publicar"). Sobre la muestra, arriba a la izquierda, la marca **"Perfil"** en las de perfil, y arriba a la derecha **"Privada"** (en amarillo, como en Mis estilos) en las privadas propias. Tocar el estilo abre la hoja de Estilo de esa versión (con Guardar, Usar y Ver versiones; guardar desde ahí no registra `desdePost`, porque no es el pie de un post). Fondo neutro.
  - **La muestra** es el post no borrado con más puntos que usa esa versión, en miniatura como en la cuadrícula de Posts, cortada al alto de la muestra. Si ninguno la usa, una muestra armada: la tarjeta del estilo con el nombre del estilo en Base y, debajo, una línea por estilo de texto con su nombre, en ese estilo (hasta 4). En una de perfil, la tarjeta del usuario con más seguidores que la tiene puesta; si nadie, una tarjeta armada con las iniciales del estilo, su nombre como nombre visible, el botón Seguir y sin bio.
- **Sin resultados:** en el centro, "No encontramos nada con esto." y, si hay filtros, un botón **"Quitar filtros"** (los quita todos y deja el texto).
- **Mientras carga:** cajas grises del tamaño de lo que viene, que se funden al llegar (regla de "La vista nueva entra con su contenido").
- Se cargan de a páginas al deslizar, hasta 500 resultados por búsqueda; al final: "Esos son todos los resultados." (o, si se llegó a 500, "Probá con más filtros para ver otros.").

### Buscar vacío
Sin texto ni filtros, la pantalla muestra solo esto, de arriba hacia abajo, con 22 px entre secciones y cada una con su rótulo en mayúsculas chicas:
- **Recientes** (solo con cuenta), con **"Borrar todo"** a la derecha del rótulo: las últimas 10 búsquedas que se hicieron, guardadas **solo en el dispositivo**. Cada una es una fila de 56 px: un ícono de reloj, el texto buscado (o "Sin texto") y debajo su resumen ("Posts · Violeta + Rosa · Con movimiento": la pestaña y los filtros), y un "×" de 44 px que la quita. Tocar una la repite. Sin recientes: "Tus búsquedas aparecen acá. Solo se guardan en este dispositivo." Se borran al cerrar sesión, como lo demás del usuario. Una búsqueda que ya está en la lista sube al principio, sin repetirse.
- **Atajos**, cada uno en una fila que se desliza de costado: **Buscar por color** (los 11 círculos, de 34 px en objetivos de 44), **Buscar por tipografía** (cuadrados de 64 px con "Aa" en cada familia y su nombre), **Buscar por forma** (cuadrados de 52 px con cada forma) y **Buscar por movimiento** (pastillas de 44 px con un ícono y el nombre de cada efecto). Tocar uno busca en la pestaña actual con ese filtro.
Nada más: no hay posts, perfiles ni estilos recomendados.

### Historial y enlaces
- La búsqueda vive en la ruta: `#/buscar?tab=posts&q=…&<filtros>&vista=grilla`, con los mismos nombres que los parámetros de la API (ver abajo). Así **Compartir** una búsqueda es compartir su enlace, y abrir uno la reconstruye.
- Cada búsqueda nueva (con el teclado, una sugerencia, un atajo, una reciente o una de las otras entradas) es un lugar en el historial. Cambiar de pestaña, de vista o de filtros **reemplaza** el lugar actual (Atrás no recorre cada filtro). Al volver de un resultado, la lista está como se dejó, en el mismo lugar.
- Tocar Buscar en la barra inferior estando en Buscar vuelve a Buscar vacío.

### Sin cuenta
Todo funciona sin cuenta, salvo lo que depende de quién mira: **Cuentas que sigo**, **Relación**, **Mis estilos creados** y **Míos**. Se ven igual, y tocarlos abre la hoja para entrar ("Para filtrar por las cuentas que seguís, entrá o creá tu cuenta.", "Para filtrar por tus estilos, entrá o creá tu cuenta."); al entrar se aplica el filtro. Sin cuenta no hay búsquedas recientes: la sección Recientes no aparece (ver "Sin cuenta" en "Cuentas e inicio de sesión").

### Qué se puede encontrar
Lo mismo que se puede ver en el resto de la aplicación: nunca posts borrados; solo versiones públicas y, para su autor, sus privadas (las reglas de "Ver versiones"); un estilo aparece solo si quien busca puede ver alguna de sus versiones. La pestaña Estilos muestra las privadas propias con la marca "Privada".

### Rasgos de un estilo
Cada `VersionDeEstilo` (de post y de perfil) tiene una lista de **rasgos**: etiquetas cortas que dicen qué tiene (`fuente:<familia>`, `color:rojo`, `forma:star`, `anim:spin`…). Las calcula `styleTraits(data)` en `packages/model` (función pura, sin navegador) a partir de sus `DatosDeEstilo` ya pasados por `clean()`. Como una versión no cambia nunca, se calculan **una sola vez**, al crearla, y se guardan (`StyleVersion.traits`), con la versión de la fórmula (`StyleVersion.traitsVersion`): si la fórmula cambia, un script las recalcula todas, como el vector estético. La migración las calcula para las que ya existen.

| Rasgo | Cuándo |
|---|---|
| `tipo:post`, `tipo:perfil` | siempre, uno |
| `fuente:<familia>` | por cada una de las 13 familias que usa: Base, `nameFont`, estilos de texto, `tabFont` (las que dicen `base` o `app` y las fuentes agregadas por usuarios no suman) |
| `efecto:<fx>` | por cada efecto de texto que usa (`textFx` y los de los estilos de texto), salvo none |
| `color:<nombre>` | cada color que pesa al menos el 15% (*ajustable*) del total. Los pesos son los del vector estético (área `w × h` acotada a 1; el acento, 0.25). Con saturación menor que 0.15 es neutro: blanco (luminosidad > 0.85), negro (< 0.15) o gris. Si no, por tono: rojo 345°–15°, naranja 15°–45°, amarillo 45°–70°, verde 70°–165°, cian 165°–195°, azul 195°–255°, violeta 255°–290°, rosa 290°–345° (*ajustables*) |
| `luz:clara`, `luz:oscura` | luminosidad media, con pesos, de los elementos de Dentro del post (o de la tarjeta): ≥ 0.6 clara, ≤ 0.3 oscura (*ajustables*) |
| `colorido`, `apagado` | saturación media con pesos de todos los colores: ≥ 0.5 / ≤ 0.2 (*ajustables*) |
| `forma:<forma>` | por cada forma de una figura, textura o imagen |
| `elemento:<kind>` | por cada tipo de elemento que tiene |
| `letras-rellenas` | algún elemento dentro de un campo de texto |
| `textura:<patrón>` | por cada patrón |
| `lugar:fondo`, `lugar:alrededor` | algún elemento en esa ubicación |
| `animado`, `quieto` | tiene o no alguna animación (las fijas de Fondo y Alrededor no cuentan) |
| `anim:<fx>`, `anim-por:time`, `anim-por:scroll` | por cada efecto; `both` suma los dos `anim-por` ("Con el tiempo" es `anim-por:time`; "Al deslizar", `anim-por:scroll`) |
| `borde:<borderStyle>` | `border` > 0 |
| `sombra:<shadow>` | salvo none |
| `inclinado` | `tilt` ≠ 0 |
| `esquinas:rectas`, `esquinas:redondeadas`, `esquinas:muy-redondeadas` | `radius` 0, 1–16, más de 16 |
| `tarjeta:<layout>`, `avatar:<forma>`, `seguir:<followShape>`, `pestanas:<tabMark>` | solo perfil |

### API
Rutas públicas (se usan sin sesión; los filtros que dependen de quién mira responden 401 `no_session` sin sesión):
- `GET /search/posts`, `GET /search/users`, `GET /search/styles`. Parámetros: `q`, los filtros (los mismos nombres que la ruta de la aplicación; varias opciones separadas por comas; `<filtro>Modo=todas` para "Todas"), `orden`, `like` (la clave de la versión de "Parecido a", o `post:<id>`) y `cursor`.
- Responden como las listas: `{ items, next, versions, files }`, con `X-Known-Versions` y las URLs firmadas de siempre (ver "Tecnología"). En Posts, cada post lleva además `match`: los rangos del texto que coinciden (`[[inicio, fin], …]`, en caracteres del texto plano), para resaltarlos. En Perfiles cada item es el usuario con `profileVersion`, la cantidad de seguidores y, con sesión, si lo sigue. En Estilos, `{ style: { id, name, author, saves }, version: "<clave>", sample }`, donde `sample` es el post de la muestra (con su texto, su galería y su autor) o `null`.
- `GET /search/suggest?q=`: `{ users, styles }`, hasta 3 de cada uno, por prefijo. Cada estilo lleva la clave de su versión más usada (para el "Aa"), que viaja en `versions` como siempre.
- **`cleanSearch(params)`** en `packages/model`, la usan el cliente (para leer y escribir la ruta) y el servidor (para validar): como `clean()`, valida enums, acota el texto a 100 caracteres y 8 palabras, hasta 20 opciones por filtro y 5 @usuarios, fechas válidas y en orden (si vienen al revés, se dan vuelta), y descarta lo desconocido sin error. Un orden que no vale para la búsqueda (Relevantes sin texto, Parecidos sin `like`) pasa al orden por defecto.
- **Páginas:** 20 resultados (24 en Estilos y en la cuadrícula, para llenar las dos columnas). El cursor es opaco (la clave de orden y el id del último). Si los puntos cambian entre páginas puede repetirse alguno: el cliente descarta los repetidos. Hasta 500 resultados por búsqueda (`next` es `null` después).
- **Límite de pedidos:** 60 búsquedas por minuto por usuario (o por IP sin cuenta) y 120 sugerencias; las que pasan responden 429. El cliente cancela el pedido anterior al escribir y al cambiar de filtros.

### Implementación
- **`SearchModule`** en `apps/api`, dentro del monolito. Las búsquedas son consultas de PostgreSQL; el puntaje de relevancia y de "Parecidos" son funciones puras que se prueban sin base.
- **Texto de los posts:** al publicar, el servidor guarda `Post.textoPlano` (los fragmentos juntos) y una columna generada `Post.busqueda` (`tsvector` con la configuración `simple` y sin acentos, con una función inmutable que envuelve `unaccent`; `simple` porque los posts están en cualquier idioma). Cada palabra se busca con prefijo (`palabra:*`), todas juntas con `&`; las frases, con `<->`. Índice GIN. Los rangos de `match` se calculan en el servidor sobre `textoPlano`, sin acentos ni mayúsculas, con la misma regla (palabras que empiezan con cada palabra buscada). La migración llena `textoPlano` en los posts que ya existen.
- **Perfiles:** índices de trigramas (`pg_trgm`) sobre el @usuario y el nombre visible sin acentos y en minúsculas, y un `tsvector` de la bio (como el de los posts). **Estilos:** trigramas sobre el nombre del estilo y los nombres de las versiones.
- **Relevancia** (los pesos son *ajustables*):
  - Posts: `ts_rank_cd × (1 + 0.3 · ln(1 + P))`.
  - Perfiles: primero el @usuario exacto; después `máx(parecido del @usuario, parecido del nombre visible) + 0.5 · rango en la bio`, por `(1 + 0.2 · ln(1 + seguidores))`.
  - Estilos: el mayor parecido entre su nombre y los de sus versiones, por `(1 + 0.2 · ln(1 + guardados))`.
- **Filtros de estética:** `StyleVersion.traits` es `text[]` con índice GIN. "Cualquiera" es `traits && ARRAY[...]` y "Todas", `traits @> ARRAY[...]`. En Estilos, todos los filtros de estética se evalúan sobre la **misma** versión.
- **Contenido de los posts:** `Post.tieneFotos` y `Post.tieneVideos` (booleanos que se guardan al publicar: la galería no cambia; la migración los llena); la cita es `cita` no vacía.
- **Parecidos:** el parecido es el de la feed (coseno entre vectores estéticos). Los vectores de **todas** las versiones públicas de post se guardan en memoria en los worker threads (hoy, solo los de la ventana de la feed; unos 6 MB cada 20.000 versiones) y los renueva el proceso programado. El hilo compara la versión de "Parecido a" con todas y devuelve las 2.000 (*ajustable*) más parecidas con parecido ≥ 0.5 (*ajustable*); la consulta filtra por esas versiones y ordena por su parecido (desempata la popularidad). Cuando haya más de 100.000 versiones públicas, pasar a **pgvector** (ver "Implementación" en "Feed y recomendación").
- **Muestras de Estilos:** `StyleVersion.muestra` (el post con más puntos que la usa) la recalcula el proceso programado junto con los puntos; si el post se borra, se recalcula al servir.
- **Índices:** `Post(busqueda)` (GIN), `Post(usa, publicadoEn)`, `Post(autor, publicadoEn)`, `StyleVersion(traits)` (GIN), y los de trigramas de `User` y de los nombres de estilos y versiones.
- **Observabilidad:** un span por búsqueda, `soulnet.search.posts`, `soulnet.search.users`, `soulnet.search.styles` y `soulnet.search.suggest`, con la cantidad de filtros, si hay texto, el orden, si es de parecidos y cuántos resultados hubo (y la espera y el cálculo del hilo, como en la feed). **Nunca** el texto buscado ni los @usuarios de los filtros. Métrica `soulnet.search.duracion` por pestaña y orden. El dashboard de la API suma la mediana y el p95 por pestaña.
- **Cliente:** `apps/web/src/search/` (pantalla, fila de filtros, hojas y resultados). Las búsquedas recientes, en IndexedDB del dispositivo, solo con cuenta. La cuadrícula y las tarjetas de perfil reusan la mini de la cita (el mismo render achicado en proporción).

### Pendiente de decidir (no implementar hasta que esté definido acá)
- Filtros en negativo ("sin texturas", "sin rojo").
- Buscar parecidos a una versión de perfil (hoy no tienen vector estético).
- Buscar por un color exacto (un hex con tolerancia), además de los 11 nombres.
- Buscar fuentes (las que agregan los usuarios).
- Guardar búsquedas en la cuenta (para tenerlas en todos los dispositivos).
