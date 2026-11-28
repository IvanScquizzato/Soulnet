# CLAUDE.md — Soulnet (título provisional)

> Este archivo lo mantiene el "modo Claude" (diseño/producto). Es la fuente de verdad para implementar.
> Si algo del código contradice este archivo, gana este archivo; si creés que este archivo está mal, avisá antes de desviarte.
> Existe en dos lugares que se mantienen idénticos: la raíz de este repo y el proyecto de Claude (`claude/CLAUDE.md`). Cuando se actualiza uno, se actualiza el otro.

## Qué es Soulnet
Una red social donde cada usuario puede personalizar casi por completo el aspecto (y más adelante la interacción) de sus publicaciones. Al recorrer el feed, la estética de cada post cuenta algo de quien lo publicó. Lo más importante del producto es el **sistema de personalización**: tiene que ser muy simple de usar y muy potente a la vez.

## Principios no negociables
1. **El estilo es datos, no CSS libre.** Cada post guarda un objeto JSON con claves fijas. Nunca se acepta CSS, HTML ni JS escrito por el usuario.
2. **Todo estilo pasa por `clean(style)`** antes de guardarse y antes de renderizarse: valida enums, acota números a su rango, exige colores en hex (`#rrggbb`), descarta claves desconocidas y completa faltantes con valores por defecto.
3. **El texto va separado del estilo.** Un post = `{ text, style }`. Así un estilo se puede reutilizar, compartir o "robar". El texto es una lista de fragmentos `{ t, s }`: `t` es texto plano y `s` es `"base"` o el id de un estilo de texto. El texto nunca guarda formato ni HTML, solo qué estilo usa cada fragmento.
4. **El mismo estilo se ve igual en cualquier plataforma.** El renderer es una función pura `style -> presentación`.
5. **Legibilidad:** chequeo de contraste en vivo que avisa (no bloquea) cuando un post se vuelve difícil de leer.
6. **Posiciones proporcionales.** Toda posición de un elemento dentro del post se guarda como fracción del ancho y del alto actuales del post, nunca en píxeles absolutos. El post se ve en dispositivos con resoluciones distintas, y la composición tiene que conservarse.
   - Formato: `x` e `y` son números en el rango 0–1, con origen en la esquina superior izquierda del post (`x = 0` borde izquierdo, `x = 1` borde derecho; `y = 0` borde superior, `y = 1` borde inferior).
   - Al renderizar: `posición real = fracción × dimensión actual del post` en ese dispositivo (se recalcula si el post cambia de tamaño).
   - `clean()` acota `x` e `y` a 0–1 (en elementos "Alrededor", a −1–2 para que puedan salir del post).
   - Aplica a todo elemento posicionable que se agregue (stickers, decoraciones, botones interactivos, etc.). El modelo v0 todavía no tiene elementos posicionables, así que hoy no cambia nada del prototipo.
   - **Pendiente de decidir (no implementar hasta que esté definido acá):**
     - Qué punto del elemento queda en `(x, y)`: su centro o su esquina superior izquierda. (Los elementos de color y textura ya usan el **centro**; falta confirmarlo para stickers y botones.)
     - Si los **tamaños** de esos elementos también son proporcionales (por ejemplo, ancho del sticker como fracción del ancho del post) o se mantienen en px. (En los elementos de color y textura, tamaño y transición ya son proporcionales.)
     - Si las medidas actuales en px del modelo v0 (`size`, `pad`, `border`, `radius` y la `scale` de las texturas) pasan a ser proporcionales. Por ahora siguen en px: son tamaños, no posiciones.

7. **Mobile first.** Todo se diseña primero para la pantalla de un celular (referencia: 390 × 844) y después se adapta a pantallas más grandes, nunca al revés.
   - Objetivos táctiles de 44 px como mínimo y controles al alcance del pulgar (abajo).
   - Respetar las zonas seguras del dispositivo (`env(safe-area-inset-*)`).
   - Nada depende de pasar el mouse por encima (hover).
   - En pantallas grandes, por ahora, el editor se muestra como una columna centrada de 390 px (el ancho de referencia). Un diseño propio para escritorio queda para más adelante.

### Marco: la capa del borde
- En la pestaña Marco, la subherramienta del borde se llama **Capa** (y la de su color, **Color de la capa**). Tiene grosor, estilo de línea y dónde va: **Debajo** (los elementos del post la tapan), **Encima** (sobre los elementos del post; por defecto) o **Encima de todo** (también sobre lo de Alrededor que va delante).
- El borde sigue ocupando su lugar en la tarjeta (el contenido se corre igual), pero se dibuja en su propia capa.

## Experiencia del editor (tres capas)
1. **Presets y paletas:** un toque cambia todo.
2. **Controles básicos por pestaña:** Texto, Elementos, Marco.
3. **Ajuste fino:** interlineado, espaciado, escala de textura, inclinación.

### Disposición en el celular
- **Barra superior:** deshacer, rehacer y "ver el estilo como datos".
- **Vista previa:** ocupa casi toda la pantalla. Es el feed real, con tu post entre otros, y se centra en tu post al abrir.
- **Panel inferior** (de abajo hacia arriba):
  1. Barra de pestañas: Estilos, Texto, Elementos, Marco y Azar ("Sorpréndeme").
  2. Un solo control a la vez: deslizador, fila de opciones o fila de colores.
  3. Fila de subherramientas (por ejemplo, en Texto: Tipografía, Tamaño, Color, Estilo, Efecto, Ajuste fino).
- Las listas de opciones (estilos, tipografías, texturas, efectos, colores) son filas que se deslizan de costado, no grillas.
- **Minimizar el panel:** arriba del panel hay un asa. Arrastrar el panel hacia abajo (desde el asa, la fila de elección de arriba, las subherramientas o las pestañas) lo pliega y deja solo las pestañas; arrastrar hacia arriba lo despliega. Tocar el asa o la pestaña activa también lo pliega o despliega. Un arrastre nunca cuenta como toque sobre el botón donde empezó.
- **Edición de texto:** solo en la pestaña Texto. Ahí, al tocar el texto del post se esconde el panel, aparece el teclado y un botón "Listo" en la barra superior. En las demás pestañas el texto no se puede editar y tocarlo no hace nada (en Elementos, el toque elige el elemento que está debajo). El rótulo sobre tu post dice "En la pestaña Texto, tocá el texto para escribir."
- **Colores:** una fila de muestras curadas más un selector libre. Debajo se muestra el contraste.
- **Contraste:** si baja de 3 a 1, aparece un aviso flotante sobre la vista previa.

### Elementos: fondo, alrededor y post
Todo lo que decora un post es una lista de **elementos**. Hay cuatro tipos: **colores**, **texturas**, **campos de texto** e **imágenes**. Todos tienen posición (su centro) y tamaño (ancho y alto); colores, texturas e imágenes tienen además forma (rectángulo o círculo) y transición. Cada elemento tiene además una **ubicación**, que se elige por elemento:
- **Post:** dentro del post, recortado por sus bordes. Posición y tamaño en fracciones del post (posición 0–1).
- **Alrededor:** sigue al post al deslizar y puede salir de sus bordes. Va **detrás** del post o, si se elige "Delante del post" (`front: true`), **delante**: tapa lo que tenga debajo, texto incluido. En los dos casos gira con el post si está inclinado. Solo se ven los del post que está al centro: al pasar de un post al siguiente, los elementos alrededor del primero se desvanecen y los del siguiente aparecen, con el mismo avance que la transición del fondo. Mientras se edita un elemento alrededor de tu post, se ve siempre. Posición y tamaño en fracciones del post, con posición de −1 a 2 para poder quedar afuera.
- **Fondo:** fijo en la pantalla de la feed, detrás de todo. Posición y tamaño en fracciones de la pantalla visible. Al deslizar, se transforma en el fondo del post siguiente (ver "Transición del fondo al deslizar").

Detalles comunes:
- **Orden de pintado:** primero todo lo de Fondo, después lo de Alrededor que va detrás, el Post (sus elementos, la capa del borde y el texto) y arriba lo de Alrededor que va delante. Dentro de cada ubicación, los de más adelante tapan a los de atrás. La lista siempre se guarda ordenada así (Fondo, Alrededor, Post).
- **Proporcional** (principio 6): un círculo con el mismo ancho y alto se ve como óvalo si su referencia (post o pantalla) no es cuadrada.
- **Transición:** el elemento es sólido dentro de su forma y se desvanece hacia afuera a lo largo de esa distancia. En un óvalo, la transición crece en proporción a cada radio (la distancia corresponde al radio promedio). Con dos círculos en esquinas opuestas, uno más grande que el otro y con transición, se arma un degradado diagonal.
- **Texturas:** patrón (puntos, cuadrícula, rayas, cuadros, renglones, escaneo, grano), color, intensidad y escala; el patrón llena la forma. Una textura nueva arranca como un rectángulo que cubre todo su espacio.
- **Campos de texto:** una caja rectangular con su propio texto plano (hasta 200 caracteres, con saltos de línea) que usa uno de los estilos de texto del post (Base o uno extra) y una alineación (izquierda, centro, derecha). El texto se centra verticalmente en la caja y se recorta si no entra. No tiene forma ni transición. Uno nuevo arranca como "Texto nuevo", estilo Base, centrado, de 70% × 22%. Sirven, por ejemplo, para un epígrafe Alrededor del post o un texto grande en el Fondo.
- **Imágenes:** una imagen subida desde el dispositivo, con ajuste **Cubrir** (llena la forma y recorta) o **Contener** (entra entera), forma y transición. Al subirla se achica a 900 px de lado como máximo y arranca con su proporción original, al 60% de ancho. El elemento solo guarda el **id** de la imagen (`a1`, `a2`…); los datos van aparte (ver "Imágenes" en el modelo). Si falta la imagen, se ve un recuadro gris.
- Al principio, un post tiene un rectángulo blanco en Post y su fondo de pantalla. Sin cantidad máxima de elementos; siempre queda al menos uno.

**Editor (pestaña Elementos):**
- La fila de arriba del panel (sin rótulo) lista los elementos agrupados por ubicación (rótulos "Fondo", "Alrededor", "Post"), de atrás hacia adelante. Al entrar queda elegido el primer elemento del post.
- El botón "+" (solo el signo, sin la palabra "Nuevo") despliega un menú chico junto al botón con **Color** (círculo con el color de acento), **Textura** (puntos con el color del texto), **Texto** o **Imagen** (abre el selector de archivos del dispositivo). Lo nuevo va al frente de la misma ubicación que el elemento elegido, y queda elegido.
- Subherramientas del elemento elegido:
  - **Color:** Ubicación, Color, Forma, Transición, Orden.
  - **Textura:** Ubicación, Patrón, Color, Intensidad (intensidad y escala), Forma, Transición, Orden.
  - **Texto:** Ubicación, Texto (un cuadro para escribir), Estilo (el estilo de texto y la alineación), Caja (ancho y alto), Orden.
  - **Imagen:** Ubicación, Imagen ("Cambiar imagen" y Cubrir / Contener), Forma, Transición, Orden.
  - En la fila de elementos se llaman "Color N", "Textura N", "Texto N" e "Imagen N"; el texto muestra una "T" con su color y la imagen, una miniatura.
  - **Ubicación:** "Fondo / Alrededor / Post", con una línea que explica cada una. Al cambiarla, el elemento pasa al frente de su nueva ubicación. Si un color o una textura pasa a "Alrededor" y quedaría escondido detrás del post, se agranda un poco (un 12% más que el post) para que asome como un halo. En "Alrededor" aparece además "Detrás del post / Delante del post".
  - **Orden:** "Más atrás" y "Más adelante" (solo dentro de la misma ubicación) y "Eliminar esta capa".
- **Con el panel minimizado**, en la pestaña Elementos sigue visible la fila de elementos encima de las pestañas: se pueden elegir, agregar con "+" (el menú se abre hacia arriba si abajo no hay lugar) y mover arrastrando sus puntos, con el post a la vista.
- **Elegir tocando:** tocar dentro de la forma de un elemento de tu post (Post o Alrededor) lo elige; si hay varios uno encima de otro, el que se ve más adelante (Alrededor-delante, Post, Alrededor-detrás). Los de Post solo cuentan dentro del post; los de Alrededor, solo mientras se ven. Para la forma cuenta el núcleo (sin la transición).
- **Deseleccionar:** un toque donde no hay ningún elemento de Post ni de Alrededor deja todo sin elegir: desaparecen los puntos, las asas y el contorno, y en lugar de las subherramientas aparece "Tocá un elemento de la fila para editarlo, o \"+\" para agregar uno". Arrastrar para deslizar la feed no deselecciona. Con nada elegido, un toque así elige el elemento de Fondo de más adelante en ese punto (los de Fondo cubren toda la pantalla, así que primero se deselecciona y recién el segundo toque los elige). Con nada elegido, "+" agrega en Post.
- **Tamaño arrastrando los bordes:** el elemento elegido muestra cuatro asas en el medio de sus bordes (izquierda, derecha, arriba, abajo). Arrastrar un asa cambia el ancho o el alto dejando fijo el borde opuesto (así también se mueve el centro). Tamaño mínimo 5%. Los deslizadores de Ancho y Alto en Forma siguen disponibles.
- **Posición: solo arrastrando.** No hay controles de posición en el panel. Los elementos de Post y Alrededor aparecen como puntos sobre el post (los de alrededor pueden quedar afuera). Si el elegido es de Fondo, se muestran sus puntos sobre toda la pantalla, se fija el fondo de tu post, los posts se atenúan y la feed se centra en tu post. El elegido muestra el contorno punteado de su forma. Con teclado, las flechas mueven el punto enfocado.
- **Paletas:** pintan el primer color del post con su color principal, los demás colores (post y alrededor) con el secundario y las texturas con su color de textura. No tocan el Fondo, ni los textos ni las imágenes (el texto toma los colores de su estilo).
- **Contraste:** se calcula mezclando solo los elementos de color de Post en varios puntos de la zona del texto y tomando el peor. Si el elegido no está en Post, no se muestra el contraste en el panel.
- **Estilos completos:** cada uno trae sus elementos de Post y de Fondo, y algunos también de Alrededor (Terminal, Diario, Chicle, Neón). Sorpréndeme cambia solo los colores y texturas de Post; los textos y las imágenes se conservan.

### Transición del fondo al deslizar
- El fondo **se mantiene igual mientras el centro de la pantalla está sobre un post** y solo cambia en el paso de un post al siguiente. La transición empieza cuando el centro de la pantalla llega cerca del borde inferior del post (a `min(12% de la pantalla, 25% del alto del post)` del borde) y termina a la misma distancia dentro del borde superior del siguiente, con una curva suave.
- **Elemento por elemento**, contando solo los de Fondo: el 1 de un post se transforma en el 1 del siguiente, el 2 en el 2, etc. Si son compatibles se interpolan centro, ancho, alto, transición y forma (un rectángulo se redondea hasta ser óvalo, y al revés), y además: en colores, el color; en texturas del mismo patrón, color, intensidad y escala; en imágenes iguales, nada más; en textos iguales con la misma tipografía, el tamaño y el color de la letra. Si son de tipos o patrones distintos, uno se desvanece mientras aparece el otro. Si un post tiene más elementos que el otro, los que sobran aparecen o desaparecen gradualmente.
- Antes del primer post y después del último se muestra el fondo de ese post. Al final de la feed hay espacio para que el último post pueda quedar al centro.
- **Render del Fondo** (distinto del de Post y Alrededor, para que las formas se puedan transformar): cada elemento es un rectángulo con esquinas redondeadas (0% = rectángulo, 50% = óvalo) de `(w + soft) × (h + soft)` centrado en `(x, y)`. Los textos y las imágenes no se desenfocan. En los colores, la transición es un desenfoque de `soft × (ancho + alto de la pantalla) / 8` px (aproximación, no idéntica a la del post). Las texturas no se desenfocan.
- Los rótulos sobre la feed ("Tu post…", la nota de ejemplo) van sobre una pastilla oscura para leerse sobre cualquier fondo.

### Estilos de texto
El usuario puede guardar varias configuraciones de letra con nombre (por ejemplo "Título" o "Susurro") y aplicarlas a partes del texto.
- **Base** es el estilo del texto común: lo que ya define la pestaña Texto. Además de Base se pueden crear **todos los estilos de texto extra que se quiera** (sin límite).
- **Herencia:** cada estilo extra hereda de Base todo lo que no cambie. Tipografía y efecto pueden valer "Como Base"; el color puede ser "Como el texto Base", "Acento" o un color propio; el tamaño es un multiplicador del tamaño de Base. Así, al cambiar de preset o de paleta, los estilos extra se adaptan solos.
- Interlineado, alineación y acento son del párrafo entero: solo los define Base.
- **Definirlos:** en la pestaña Texto, una fila arriba del panel (sin rótulo) elige qué estilo se edita (Base o uno extra). Las subherramientas editan el estilo elegido. Los extra tienen además "Nombre" (renombrar o eliminar).
- **Crear un estilo:** el botón "+", fijo a la derecha de esa fila, despliega un menú chico pegado al botón, hacia abajo, sobre las herramientas: nunca tapa el post ni lo que se está escribiendo. Si la lista no entra, se desliza y se desvanece abajo. Se cierra tocando afuera o con Escape. Tiene dos caminos y el estilo creado queda seleccionado para editarlo.
  - **Estilo predeterminado:** hereda de Base, 1.25× de tamaño, negrita y color de acento. Se llama "Estilo N".
  - **Copiar de:** lista Base y todos los estilos extra, cada uno con su tipografía y color. Copiar un estilo extra copia toda su configuración y se llama como el original con un número ("Título 2", "Título 3"…). Copiar Base crea un estilo que hereda todo de Base ("Estilo N").
- **Aplicarlos mientras se escribe:** al tocar el texto del post aparece, arriba del teclado, una barra con todos los estilos.
  - Con texto seleccionado, tocar un estilo se lo aplica a la selección.
  - Sin selección, tocar un estilo hace que lo próximo que se escriba salga con ese estilo.
  - Al seguir escribiendo se continúa el estilo del carácter anterior, también después de un salto de línea.
  - La barra marca el estilo que tiene el texto donde está el cursor.
- Al eliminar un estilo, el texto que lo usaba vuelve a Base.
- Presets y paletas no tocan los estilos extra; Sorpréndeme tampoco.
- El aviso de contraste tiene en cuenta los colores de los estilos que se usan en el texto.

Además: un único **color de acento** (tiñe nombre, avatar, sombra dura, brillo y efectos de texto), deshacer/rehacer, botón "Sorpréndeme" (estilo aleatorio válido) y edición del texto directamente sobre el post.

## Modelo de estilo (v0)
| Grupo | Clave | Tipo / rango |
|---|---|---|
| Texto | `font` | enum de 13 familias |
| | `size` | 12–40 (px) |
| | `bold`, `italic`, `upper` | boolean |
| | `tracking` | −0.05–0.3 (em) |
| | `leading` | 1–2.2 |
| | `align` | left / center / right |
| | `accent` | hex |
| | `textFx` | none / soft / hard / glow / outline / 3d |
| Elementos | `layers` | lista de elementos (colores, texturas, textos e imágenes) con su ubicación (ver abajo) |
| Marco | `border` | 0–8 (px) |
| | `borderStyle` | enum (solid, dashed, dotted, double…) |
| | `borderColor` | hex |
| | `borderLayer` | under (debajo de los elementos del post) / over (encima de ellos, por defecto) / top (encima de todo, también de lo de Alrededor que va delante) |
| | `radius` | 0–40 (px) |
| | `pad` | 12–48 (px) |
| | `shadow` | none / soft / hard / glow |
| | `tilt` | −4–4 (grados) |

**Estilos de texto extra** (`textStyles`, lista sin límite de cantidad):
| Clave | Tipo / rango |
|---|---|
| `id` | `t` + número de hasta 6 cifras (`t1`, `t2`…), único y no reutilizado por el texto existente |
| `name` | texto plano, hasta 18 caracteres |
| `font` | `base` o una de las 13 familias |
| `scale` | 0.6–2.5 (multiplicador del `size` de Base) |
| `color` | `text` / `accent` / hex |
| `bold`, `italic`, `upper` | boolean |
| `tracking` | −0.05–0.3 (em) |
| `fx` | `base` / none / soft / hard / glow / outline / 3d |

**Elementos** (`layers`, lista sin límite, nunca vacía, ordenada: Fondo, Alrededor, Post; dentro de cada grupo, de atrás hacia adelante):
| Clave | Tipo / rango |
|---|---|
| `kind` | color / tex / text / image |
| `space` | feed (Fondo) / around (Alrededor) / post (Post) |
| `front` | solo en `around`: `true` si va delante del post (si falta, va detrás) |
| `shape` | rect / circle |
| `x`, `y` | centro: 0–1 en `post` y `feed`; −1–2 en `around`. Fracciones del post (o de la pantalla, en `feed`) |
| `w`, `h` | 0.02–3: ancho y alto de la forma, en fracciones del post (o de la pantalla) |
| `soft` | 0–1: distancia de transición hacia afuera de la forma |
| `color` | hex (en texturas, el color del patrón) |
| `tex` | solo texturas: dots / grid / stripes / checker / lines / scan / grain |
| `alpha` | solo texturas: 0.02–0.8, intensidad |
| `scale` | solo texturas: 6–60 (px; pendiente decidir si pasa a ser proporcional) |
| `text` | solo campos de texto: texto plano, hasta 200 caracteres (sin caracteres de control salvo el salto de línea) |
| `ts` | solo campos de texto: `base` o id de un estilo de texto (si no existe, se ve como Base) |
| `align` | solo campos de texto: left / center / right |
| `src` | solo imágenes: id de imagen `a` + número (`a1`…) |
| `fit` | solo imágenes: cover / contain |

En los campos de texto, `shape` es siempre `rect` y `soft` es 0. El tamaño de letra viene del estilo de texto (px), no de la caja.

**Imágenes** (aparte del estilo): un post guarda `{ text, style, images }`, donde `images` es un mapa `id → imagen`. En el prototipo cada imagen es un data URL (`data:image/png|jpeg|webp|gif;base64,…`, validado con una expresión estricta, menos de 4 MB); en el producto real serán archivos subidos al servidor y el estilo seguirá guardando solo el id. Solo se guardan las imágenes que algún elemento usa.

Render de referencia de Post y Alrededor, todo en % del post y centrado en `(x, y)`:
- **Rectángulo:** caja de `(w + 2·soft) × (h + 2·soft)`; con transición, una máscara que se desvanece en `soft` por cada lado.
- **Círculo/óvalo:** con `f = 1 + soft / ((w + h) / 4)`, caja de `(w·f) × (h·f)`; el color usa un degradado radial elíptico sólido hasta `1/f`, y la textura una máscara radial igual.

Migración en `clean()`: los estilos viejos con `bg` (→ Post), `feedBg` (→ Fondo), `bg1`/`bg2`/degradado y textura global (`tex`, `texColor`, `texAlpha`, `texScale`) se convierten a `layers`. Las texturas viejas sin forma pasan a ser un rectángulo que cubre todo.

**Texto** (`text`): lista de fragmentos `{ t, s }`, hasta 600 caracteres en total. `s` es `base` o un `id` de `textStyles`; si el id no existe, el fragmento se ve como Base. Se limpia con `cleanRuns()`: quita caracteres de control y une fragmentos contiguos con el mismo estilo.

Toda clave nueva debe agregarse acá, en `clean()` y en sus valores por defecto al mismo tiempo. El objeto de estilo lleva un campo `version` para poder migrar estilos viejos. Toda clave nueva de posición sigue el principio 6 (fracciones del post o de la pantalla).

Referencia visual (prototipo): https://claude.ai/artifact/423i3y1neHxbvKByKATeUT

## Estado
- **Hecho (prototipo):** posts de texto con todo el modelo v0, presets, paletas, contraste, deshacer/rehacer, Sorpréndeme. Editor rediseñado mobile first. Estilos de texto con nombre aplicables a partes del texto. Elementos de color, textura, texto e imagen con posición y tamaño proporcionales, y ubicación por elemento: Fondo (de la pantalla, se transforma al deslizar), Alrededor (sigue al post, por fuera) y Post.
- **Siguiente objetivo:** interacción, es decir botones que disparan eventos visuales. Va a seguir el mismo principio: acciones declarativas de una lista cerrada, sin código de usuario. La posición de los botones dentro del post sigue el principio 6. Esperar la especificación en este archivo antes de implementarla.
- **Más adelante:** subir imágenes al servidor (hoy se guardan en el navegador), stickers/decoraciones, animaciones ambientales, contraste que considere texturas y degradados completos.

## Cómo trabajar en este repo
- Antes de implementar algo de personalización, releé "Principios" y "Modelo de estilo".
- Escribí tests para `clean()` y `cleanRuns()`: `layers` vacía o inválida, `space` inválido, posiciones fuera de rango según la ubicación, que la lista quede ordenada por ubicación, migración de `bg`/`feedBg`/`bg1`/`bg2` y de la textura global, texturas con patrón inválido, textos con caracteres de control o de más de 200 caracteres, `ts` y `src` inválidos, imágenes con data URL inválido o demasiado grande, entradas inválidas, fuera de rango, claves extra, colores mal formados, posiciones fuera de 0–1, muchos estilos de texto, ids repetidos, nombres con caracteres de control y texto de más de 600 caracteres.
- La edición de texto con estilos debe probarse en iOS y Android reales: teclados con autocompletado y corrección (composición) son el caso delicado.
- No inventes funcionalidades de producto que no estén acá; si falta una decisión, dejá un TODO y preguntá.
- Los cambios de diseño entran por este archivo (los actualiza el modo Claude); los cambios de implementación, por el código.
- Cada cambio de diseño o producto se anota en el registro de abajo y en el "Registro de decisiones" del `README.md`.

## Registro de cambios de este archivo
- 2026-11-27 — Versión inicial a partir de `sistema-de-estilos-v0`.
- 2026-11-27 — Nuevo principio 6: las posiciones dentro del post se guardan como fracciones (0–1) de su ancho y alto actuales, no en píxeles, para que la composición se conserve en cualquier resolución. Quedan pendientes el punto de anclaje y si los tamaños también son proporcionales.
- 2026-11-27 — El archivo se agrega a la raíz del repo y se mantiene idéntico a la copia del proyecto de Claude.
- 2026-11-27 — Nuevo principio 7: mobile first. El editor pasa a tener la vista previa a pantalla completa y un panel inferior con pestañas, subherramientas y un solo control a la vez. En escritorio se muestra como una columna centrada de hasta 480 px (luego reducida a 390 px).
- 2026-11-27 — En pantallas grandes, el editor se muestra como una columna de 390 px (antes 480 px), igual al ancho de referencia del celular.
- 2026-11-27 — Estilos de texto: estilos con nombre además de Base (al principio, hasta 4), que heredan de Base lo que no cambian y se aplican a partes del texto desde una barra sobre el teclado. El texto pasa a ser una lista de fragmentos `{ t, s }`.
- 2026-11-27 — Estilos de texto sin límite de cantidad (antes, hasta 4). Nuevo botón "+ Copiar": crea un estilo copiando la configuración del que se está editando.
- 2026-11-27 — El botón "+ Copiar" se reemplaza por "+ Nuevo", que abre un menú para crear un estilo predeterminado o copiar uno existente (Base o cualquier estilo extra).
- 2026-11-27 — El menú de "+ Nuevo" pasa de hoja inferior a un menú chico desplegado junto al botón, hacia abajo, para no tapar el post.
- 2026-11-27 — Fondo por capas de color: "Relleno" y "Color" se unen en un sistema de colores apilados, cada uno con forma (rectángulo o círculo), centro, tamaño y transición, todo en fracciones del post. Se quitan `bgType`, `bg1`, `bg2` y `angle`; se agrega `bg`. Las capas del fondo usan el centro como punto de anclaje.
- 2026-11-27 — Fondo: el círculo tiene ancho y alto propios (óvalo) y su transición crece en proporción a cada radio. Se quita la subherramienta Posición: los colores se mueven solo arrastrando sus puntos sobre el post. Textura pasa a ser su propia pestaña (Patrón, Color, Intensidad). El panel de herramientas se minimiza arrastrándolo hacia abajo y se despliega arrastrándolo hacia arriba.
- 2026-11-27 — Fondo de la feed: cada post define `feedBg` (capas de color proporcionales a la pantalla de la feed). Al deslizar, cada capa se transforma en la del mismo número del post siguiente (color, posición, tamaño, transición y forma); las que sobran aparecen o desaparecen. Se edita en Fondo con el selector Post / Feed.
- 2026-11-27 — Fondo de la feed: la transición es más inmediata. El fondo queda quieto mientras el centro de la pantalla está sobre un post y solo cambia en el paso entre posts (antes se interpolaba entre los centros de los posts).
- 2026-11-27 — Texturas como capas: la textura deja de ser global y pasa a ser un tipo de capa (`kind: "tex"`) dentro de `bg` y `feedBg`, ordenable delante o detrás de los colores; puede haber varias. Se quitan `tex`, `texColor`, `texAlpha` y `texScale` del estilo y la pestaña Textura; las texturas se crean desde "+ Nuevo" en Fondo.
- 2026-11-27 — Elementos con ubicación: `bg` y `feedBg` se unen en una sola lista `layers`. Cada elemento (color o textura) elige si va en el Fondo de la pantalla, Alrededor del post (lo sigue y puede salir de sus bordes, detrás del post) o en el Post. Se quita el selector Post / Feed. Las texturas pasan a tener forma, posición, tamaño y transición.
- 2026-11-27 — Los elementos "Alrededor" también transicionan: al pasar de un post al siguiente, los del primero se desvanecen y los del siguiente aparecen. En Fondo, con el panel minimizado, la fila de elementos sigue visible para elegirlos y moverlos. Se quita el rótulo "Editás".
- 2026-11-27 — La pestaña Fondo pasa a llamarse Elementos. Un toque fuera de los elementos deja todo sin elegir y oculta los puntos. El ancho y el alto se cambian también arrastrando asas en los bordes del elemento elegido (el borde opuesto queda fijo).
- 2026-11-27 — En Elementos, tocar dentro de un elemento lo elige (el de más adelante); tocar donde no hay elementos del post deselecciona, y otro toque ahí elige el de Fondo. El texto solo se edita en la pestaña Texto.
- 2026-11-27 — Nuevos tipos de elemento: campo de texto (texto propio con un estilo de texto del post y alineación) e imagen (subida desde el dispositivo, con forma, transición y ajuste cubrir/contener). Las imágenes se guardan aparte del estilo, que solo guarda su id.
- 2026-11-27 — Los elementos de Alrededor pueden ir delante del post (`front`), tapando lo que tengan debajo; el toque elige primero lo que se ve más adelante. El botón para agregar pasa a ser solo "+". En Marco, la subherramienta Borde pasa a llamarse Capa y suma dónde va la capa del borde (`borderLayer`: debajo o encima de los elementos del post, o encima de todo). El borde se dibuja en su propia capa.
