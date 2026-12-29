# Soulnet — Editor de perfil

> Parte de la documentación de diseño de Soulnet. El índice, los principios y las reglas para trabajar están en `CLAUDE.md`, en la raíz del repo.

## Editor de perfil (borrador)
> **Borrador en revisión: no implementar hasta que el título de esta sección deje de decir "borrador".** Depende del perfil de "Interfaz de la aplicación (borrador)".

Referencia visual: https://claude.ai/artifact/ML2sFTfQ9N9kzUPBbK89AH, pantallas 11 (perfil ajeno con versión de perfil y su hoja de Estilo), 12 (tu perfil) y 13 (el editor; las pestañas Tarjeta y Pestañas cambian la vista previa en vivo).

El perfil se personaliza con el mismo sistema que los posts y con un editor casi igual al de los posts (ver `docs/editor.md`). Se personalizan la **tarjeta** (avatar, nombre visible, @usuario, botón Seguir, bio y datos) y la **barra de pestañas** (Posts, Respuestas, Estilos, Me gusta), además del **Fondo** y lo de **Alrededor** del perfil. Los posts que aparecen debajo conservan su propio estilo. Todo lo que no se cambia acá funciona igual que en el editor de posts.

### Versiones de perfil
- **Un estilo tiene versiones de dos tipos: de post y de perfil** (`VersionDeEstilo.tipo`). Comparten todo lo demás: la numeración dentro del estilo (v1, v2, v3…), el autor, el nombre opcional, privada o pública y `basadaEn`. Por ejemplo, "Dreamcore" puede tener v1 y v2 de post y v3 de perfil.
- Un post solo usa versiones de post. Un perfil usa una versión de perfil (`Usuario.perfil`, 0..1). Sin ninguna, el perfil se ve con el aspecto de la aplicación (tarjeta y pestañas de vidrio oscuro, como en la referencia visual de la interfaz).
- **Pública al ponerla:** una versión de perfil pasa a ser pública cuando se pone en un perfil (igual que una de post al publicar un post), o desde Mis estilos con "Hacer pública". Las reglas de quién ve qué versión son las de siempre (ver "Estilos con versiones").
- **Guardar un estilo** (desde el pie de un post o desde un perfil) guarda el estilo entero, con todas sus versiones visibles de los dos tipos. Así, quien guarda el estilo de un post puede usar su versión de perfil, y al revés.
- **Entre tipos:** una versión de perfil se puede basar en una de post y una de post en una de perfil (`basadaEn` puede apuntar a una versión del otro tipo). Al pasar de un tipo al otro, el estilo se convierte (ver "Convertir entre post y perfil").
- **La feed no usa las versiones de perfil:** no tienen vector estético, no suman puntos a ningún post y guardar un estilo desde un perfil deja `desdePost` vacío.
- **Solo en el perfil:** la versión de perfil se ve en la pantalla del perfil. En la feed, en las respuestas y en las citas, cada post se ve con su propia versión (también su avatar y su nombre).

### Qué se personaliza
#### Tarjeta
- Es la caja del perfil, como la tarjeta de un post: su relleno lo dan sus elementos **Dentro de la tarjeta** (al principio, un rectángulo) y tiene el mismo **marco** que un post (capa del borde, esquinas, margen `pad`, sombra e inclinación).
- **Ancho:** el de la pantalla menos 12 px de cada lado (366 px en el celular de referencia). **Alto:** el de su contenido más `pad`. Sus elementos se posicionan en fracciones de su caja (principio 6).
- **Contenido** (en flujo, no se arrastra): la cabecera (avatar, nombre visible, @usuario y el botón Seguir), la bio y los datos (seguidores, siguiendo y fecha de alta). Se pinta en la capa del contenido, como el texto de un post.
- **Disposición** (`layout`), una lista cerrada:
  - **Al costado** (por defecto): avatar a la izquierda, nombre y @usuario a su derecha, Seguir a la derecha de todo; debajo, la bio y los datos.
  - **Centrada:** avatar arriba al centro; debajo, centrados, el nombre, el @usuario, la bio y los datos, y al final el botón Seguir.
  - **Avatar grande:** avatar arriba a la izquierda y Seguir arriba a la derecha; debajo, el nombre, el @usuario, la bio y los datos.
  - En Al costado y Avatar grande la bio usa la alineación de Base (`align`); en Centrada, siempre al centro.
- **Avatar:** la foto del usuario (contenido, `Usuario.avatar`) o, si no tiene, sus iniciales sobre el color de acento, con el color del texto Base. Del estilo son la **forma** (las ocho formas de los elementos; la foto cubre la forma), el **tamaño** (`avSize`, 40–120 px) y un **anillo** alrededor (`avRing`, 0–6 px, de color `avRingColor`).
- **Nombre visible:** usa un **estilo de texto** de la versión (`nameTs`: Base o uno extra), con su tipografía, tamaño, color y efecto. Reemplaza en el perfil a la tipografía del nombre (`nameFont`), que sigue siendo de los posts.
- **@usuario y datos:** en la fuente de la aplicación, como el @usuario y la fecha en el encabezado de un post, con el color del texto Base (los números en negrita y al 100%, lo demás al 72%).
- **Bio:** texto con estilos, igual que el texto de un post: una lista de fragmentos `{ t, s, f? }` de hasta 300 caracteres, con saltos de línea. Usa los estilos de texto de la versión de perfil; si un fragmento usa un estilo que la versión no tiene, se ve como Base (la regla de siempre). Vacía, no ocupa lugar.
- **Botón Seguir** ("Seguir", "Siguiendo" o, en el perfil propio, "Editar perfil"): en la fuente de la aplicación, 44 px de alto. Forma (`followShape`): **Pastilla** (por defecto), **Rectángulo** (esquinas de 8 px) o **Contorno** (sin relleno, con un borde de 1.5 px). Color (`followColor`): acento (por defecto) u otro. Color del texto (`followText`): **Automático** (blanco o casi negro, el que más contraste dé) u otro. "Siguiendo" se ve como Contorno con el mismo color (o, si la forma ya es Contorno, relleno).

#### Barra de pestañas
- Es otra caja, debajo de la tarjeta, del mismo ancho, a una **separación** de 0–32 px (`tabGap`, por defecto 12). Alto fijo de 52 px: 4 px de margen y botones de 44 px.
- Su relleno lo dan sus elementos **Dentro de las pestañas** (al principio, un rectángulo). Tiene **marco propio**: capa del borde (`tabBorder`, `tabBorderStyle`, `tabBorderColor` y `tabBorderLayer`, con los mismos valores que en un post), esquinas (`tabRadius`, 0–26 px; 26 es una pastilla), sombra (`tabShadow`) e inclinación (`tabTilt`).
- **Los rótulos no cambian:** Posts, Respuestas, Estilos y Me gusta, en ese orden, porque son la navegación del perfil. Del estilo son su **tipografía** (`tabFont`: la de la aplicación, por defecto; "Como Base"; o cualquier otra), **negrita** (`tabBold`) y **mayúsculas** (`tabUpper`). El tamaño es fijo, 13 px, para que entren los cuatro.
- **Indicador de la pestaña elegida** (`tabMark`): **Relleno** (por defecto: una caja detrás del rótulo), **Subrayado** (una línea de 3 px debajo del rótulo), **Contorno** (un borde de 1.5 px) o **Solo color** (solo cambia el color del rótulo). En Relleno y Contorno, esquinas de 0–22 px (`tabMarkRadius`; 22 es una pastilla). Color del indicador (`tabMarkColor`): acento, el del texto Base u otro. Color del rótulo elegido (`tabOn`): Automático u otro. Automático es, con Relleno, el que más contraste dé sobre el indicador (blanco o casi negro); con Subrayado o Contorno, el del texto Base; con Solo color, el color del indicador. Color de los demás (`tabOff`): el del texto Base u otro, dibujado al 72%.
- Al cambiar de pestaña, el indicador se desliza hasta la nueva (sin animación con "reducir movimiento").

#### Fondo y Alrededor del perfil
- El perfil tiene su propio **Fondo** y lo de **Alrededor**, como un post. Lo de Alrededor sigue a la tarjeta: posición y tamaño en fracciones de la caja de la tarjeta (−1 a 2), detrás o delante. Delante tapa también la barra de pestañas, pero nunca los botones.
- **Los botones siempre adelante:** el botón Seguir y los de las pestañas se pintan en una capa propia, encima de todo lo del perfil (como el pie del post). Un toque sobre ellos siempre va al botón.
- **Al recorrer el perfil:** arriba de todo, sin deslizar, se ven enteros el Fondo y lo de Alrededor del perfil. Al deslizar, el Fondo del perfil se transforma en el del primer post y lo de Alrededor se desvanece, con las mismas reglas que entre dos posts (ver "Transición del fondo al deslizar"). Después sigue como en la feed.
  - El **avance del perfil** es `p = desplazamiento / s₁`, donde `s₁` es el desplazamiento con el que el primer post queda centrado: 0 arriba de todo, 1 con el primer post al centro (y sigue creciendo). La transformación del Fondo va de `p = 0` a `p = 1` con la curva suave de siempre.
  - **Enfoque:** la tarjeta y las pestañas se desvanecen con la fórmula de los posts, con `d = p`.
  - Las **animaciones con el scroll** de los elementos del perfil usan este `p`.
  - Si la pestaña elegida no tiene posts, el Fondo del perfil queda fijo.
- **Espacio:** entre la barra superior y la tarjeta, 12 px más lo que sobresalga lo de Alrededor del perfil por arriba. Entre la barra de pestañas y el primer post, 26 px más `máx(lo que sobresale lo de Alrededor del perfil por debajo de la barra de pestañas, lo que sobresale lo de Alrededor del primer post por arriba)`, medido como en "Espacio entre posts".

### Abrir el editor
- En el perfil propio, en lugar de Seguir va **"Editar perfil"**. Abre el editor de perfil, que sube desde abajo (como lo que se apila), con la versión de perfil que está puesta y el avatar, el nombre visible y la bio actuales.
- **Sin versión de perfil**, el editor arranca con la última versión de post con la que el usuario publicó, convertida (ver "Convertir entre post y perfil"), y la barra de arriba dice "Nuevo · a partir de Dreamcore · v2". Si nunca publicó, arranca con Limpio, convertido.
- **Desde Mis estilos**, "Modificar" en una versión de perfil abre el editor de perfil con esa versión, para crear otra sin ponerla en el perfil (ver "Guardar").

### Disposición en el celular
Igual que en el editor de posts (ver "Disposición en el celular"), con estas diferencias:
- **Barra superior:** cerrar (×), deshacer, rehacer, "ver el estilo como datos" y **Guardar**. Debajo, qué se modifica: "Dreamcore · v3 · Perfil" (o "Nuevo estilo").
- **Vista previa:** tu perfil real, con la pestaña Posts elegida y tus primeros posts debajo, para ver cómo convive el perfil con tus posts y cómo pasa su Fondo al del primero. Arranca arriba de todo y se puede deslizar.
- **Pestañas del panel:** **Estilos, Texto, Tarjeta, Pestañas, Elementos, Marco y Animaciones** (no hay Galería). Si no entran, la barra se desliza de costado.
- El botón Seguir y los de las pestañas se ven igual de adelante pero no funcionan: un toque elige lo que está debajo, con la regla de siempre (salvo en las pestañas Tarjeta y Pestañas del panel, ver abajo).

### Pestañas del editor
- **Estilos:** Mis estilos, Estilos completos, Solo colores y Sorpréndeme, como en los posts.
  - **Mis estilos:** las versiones visibles del estilo elegido, de los dos tipos (las de post, con la marca "Post"). Elegir una de perfil la carga tal cual; una de post, convertida. Al guardar, la versión nueva es de ese estilo y se basa en la elegida.
  - **Estilos completos:** cada uno se aplica convertido a perfil.
  - **Solo colores:** las paletas pintan como en un post y, además, la primera figura de las pestañas con el color principal y las demás figuras de las pestañas con el secundario. El indicador, el anillo del avatar y el botón Seguir siguen al acento solo si están en "Acento".
  - **Sorpréndeme:** además de lo de siempre (tipografía, colores, marco y las figuras y texturas de la tarjeta), elige al azar la disposición, la forma del avatar, la del botón Seguir, el indicador de las pestañas y las figuras y texturas de las pestañas. No toca el contenido (avatar, nombre visible, bio) ni lo de Fondo y Alrededor.
- **Texto:** igual que en los posts: la fila de estilos de texto (Base y los extra, con "+") y sus subherramientas. En lugar de "Tipografía del nombre", Base tiene **"Estilo del nombre"**: una fila con Base y los estilos extra, y el nombre usa el elegido.
  - Al tocar la **bio** se edita, igual que el texto de un post (teclado, botón "Listo" y la barra de estilos sobre el teclado, sin "Galería acá"). Vacía, en el editor se ve "Tocá para escribir tu bio" en la fuente de la aplicación, al 50%.
  - Al tocar el **nombre** se edita el nombre visible: texto plano de hasta 50 caracteres, sin barra de estilos (todo el nombre usa su estilo). Si se deja vacío, se usa el @usuario.
  - El @usuario no se edita acá (ver "Pendiente de decidir" en "Cuentas e inicio de sesión").
- **Tarjeta:** subherramientas **Disposición** (Al costado, Centrada y Avatar grande, cada una con un dibujito), **Avatar** y **Botón**.
  - **Avatar:** "Cambiar foto" (abre el selector del dispositivo; la foto se achica a 512 px de lado), "Quitar foto" (vuelven las iniciales), la fila de las ocho formas, el deslizador de Tamaño y el Anillo (grosor y color). La foto es contenido del perfil, no del estilo: no viaja con la versión.
  - **Botón:** la forma (Pastilla, Rectángulo, Contorno), el color y el color del texto (con "Automático" primero).
  - En esta pestaña, tocar el avatar abre Avatar y tocar el botón abre Botón.
- **Pestañas:** subherramientas **Rótulos** (tipografía, con "Aplicación" y "Como Base" primero; negrita; mayúsculas), **Indicador** (Relleno, Subrayado, Contorno o Solo color, y sus esquinas), **Colores** (del indicador, del rótulo elegido y de los demás), **Marco** (la capa: grosor, estilo, dónde va y color; esquinas; sombra; inclinación) y **Separación** (de la tarjeta). En esta pestaña, tocar un rótulo en la vista previa cambia cuál se ve elegido, para probar el indicador; los posts de abajo no cambian.
- **Elementos:** igual que en los posts. En Ubicación, "Dentro de" ofrece **La tarjeta**, **Las pestañas** y los demás elementos. La fila agrupa por ubicación con los rótulos "Fondo", "Alrededor", "Tarjeta" y "Pestañas". Al elegir tocando, lo de las pestañas cuenta solo dentro de la barra, como lo del post dentro del post. Al principio hay un rectángulo dentro de la tarjeta y otro dentro de las pestañas; un perfil siempre tiene al menos un elemento.
- **Marco:** el de la tarjeta, igual que el de un post (Capa, Color de la capa, esquinas, margen, sombra e inclinación).
- **Animaciones:** igual que en los posts. Las fijas: lo de Fondo se transforma en el Fondo del primer post ("Transformarse") y lo de Alrededor se desvanece ("Desvanecerse").
- **Contraste:** el aviso (por debajo de 3 a 1) mira la bio y el nombre sobre las figuras de la tarjeta (como el texto de un post), los rótulos sobre las figuras de las pestañas (el elegido sobre el indicador, si es Relleno) y el texto del botón Seguir sobre su color.

### Guardar
- **Desde "Editar perfil":** Guardar guarda el contenido (avatar, nombre visible y bio) y, si cambió el estilo, crea una **versión de perfil nueva** del estilo que se modifica (pide su nombre, opcional) y la pone en el perfil. Si la versión era privada o es nueva, antes avisa: "Al guardar, esta versión pasa a ser pública." Si solo cambió el contenido, no se crea ninguna versión.
  - Si en Mis estilos se eligió una versión de perfil existente y no se cambió, se pone esa, sin crear otra.
  - Si se eligió "Nuevo estilo", se piden el nombre del estilo (prellenado "Mi estilo N") y el de la versión: se crea el estilo con su v1, de perfil.
  - Después se vuelve al perfil, con un aviso "Se guardó tu perfil." El editor no queda en el historial ("Atrás nunca vuelve a un formulario ya completado").
- **Desde Mis estilos ("Modificar"):** Guardar crea una versión de perfil nueva, privada, sin ponerla en el perfil, y vuelve a Mis estilos. En ese modo la vista previa muestra tu avatar, tu nombre y tu bio para probar, pero no se editan.
- **Cerrar (×)** sin guardar: si hubo cambios, pregunta "¿Descartar los cambios?" (Descartar / Seguir editando). Atrás del sistema hace lo mismo.

### Convertir entre post y perfil
- **Se copian tal cual:** el texto Base (`font`, `size`, `bold`, `italic`, `upper`, `tracking`, `leading`, `align`, `text`, `accent`, `textFx`), los estilos de texto extra, el marco (el del post pasa a la tarjeta y al revés) y los elementos de Fondo y de Alrededor, con lo que tienen dentro y sus animaciones.
- **De post a perfil:**
  - Lo de Dentro del post pasa a Dentro de la tarjeta, con los mismos valores. La caja cambia de proporción, así que se ve distinto, salvo lo que mantiene su forma.
  - `nameFont` se vuelve un estilo de texto "Nombre" (esa tipografía, o Como Base; 1.4×, negrita, color acento y el efecto de Base) y `nameTs` apunta a él. Si ya hay un estilo de texto idéntico salvo el nombre, se reusa.
  - Se descartan las claves de la galería.
  - Lo demás arranca con sus valores por defecto: tarjeta Al costado, avatar círculo de 64 px sin anillo, Seguir en Pastilla con el acento y, en las pestañas, un rectángulo del color de la primera figura del post, indicador Relleno con el acento y rótulos en la fuente de la aplicación.
- **De perfil a post:** lo de Dentro de la tarjeta pasa a Dentro del post; lo de Dentro de las pestañas se descarta, con lo que tiene dentro; `nameFont` toma la tipografía del estilo de `nameTs` (`base` si es Base o Como Base); se descartan las claves propias del perfil, y las de la galería toman sus valores por defecto.
- En **Mis estilos**, cada versión ofrece además **"Crear versión de perfil"** (en las de post) o **"Crear versión de post"** (en las de perfil): abre la pantalla de creación que corresponde con la versión convertida. Al guardar se crea la versión nueva, privada, basada en la de origen.

### Pendiente de decidir (no implementar hasta que esté definido acá)
- Si la barra de pestañas queda fija arriba al deslizar el perfil.
- Si los estilos completos traen una versión de perfil propia (hoy se convierten).
- Si el avatar del perfil (forma y anillo) se usa también en el encabezado de los posts.
