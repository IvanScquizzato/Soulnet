# CLAUDE.md — Soulnet (título provisional)

> Este archivo lo mantiene el "modo Claude" (diseño/producto). Es la fuente de verdad para implementar.
> Si algo del código contradice este archivo, gana este archivo; si creés que este archivo está mal, avisá antes de desviarte.
> Existe en dos lugares que se mantienen idénticos: la raíz de este repo y el proyecto de Claude (`claude/CLAUDE.md`). Cuando se actualiza uno, se actualiza el otro.

## Qué es Soulnet
Una red social donde cada usuario puede personalizar casi por completo el aspecto (y más adelante la interacción) de sus publicaciones. Al recorrer el feed, la estética de cada post cuenta algo de quien lo publicó. Lo más importante del producto es el **sistema de personalización**: tiene que ser muy simple de usar y muy potente a la vez.

## Principios no negociables
1. **El estilo es datos, no CSS libre.** Cada post guarda un objeto JSON con claves fijas. Nunca se acepta CSS, HTML ni JS escrito por el usuario.
2. **Todo estilo pasa por `clean(style)`** antes de guardarse y antes de renderizarse: valida enums, acota números a su rango, exige colores en hex (`#rrggbb`), descarta claves desconocidas y completa faltantes con valores por defecto.
3. **El texto va separado del estilo.** Un post = `{ text, style }` (más sus archivos aparte: las imágenes de decoración y la galería). Así un estilo se puede reutilizar, compartir o "robar". El texto es una lista de fragmentos `{ t, s, f? }`: `t` es texto plano, `s` es `"base"` o el id de un estilo de texto y `f` (opcional) es el id de una fuente del catálogo que el fragmento usa en lugar de la de su estilo de texto. El texto nunca guarda formato ni HTML, solo qué estilo (y, si tiene, qué fuente) usa cada fragmento.
4. **El mismo estilo se ve igual en cualquier plataforma.** El renderer es una función pura `style -> presentación`.
5. **Legibilidad:** chequeo de contraste en vivo que avisa (no bloquea) cuando un post se vuelve difícil de leer.
6. **Posiciones proporcionales.** Toda posición de un elemento dentro del post se guarda como fracción del ancho y del alto actuales del post, nunca en píxeles absolutos. El post se ve en dispositivos con resoluciones distintas, y la composición tiene que conservarse.
   - Formato: `x` e `y` son números en el rango 0–1, con origen en la esquina superior izquierda del post (`x = 0` borde izquierdo, `x = 1` borde derecho; `y = 0` borde superior, `y = 1` borde inferior).
   - Al renderizar: `posición real = fracción × dimensión actual del post` en ese dispositivo (se recalcula si el post cambia de tamaño).
   - `clean()` acota `x` e `y` a 0–1 (en elementos "Alrededor", a −1–2 para que puedan salir del post).
   - Un elemento **dentro de otro elemento** usa como referencia la caja (ancho × alto) de su contenedor, no la del post: `x = 0` es el borde izquierdo de la caja del contenedor, `x = 1` el derecho, y su ancho y alto son fracciones de los del contenedor. Así, al mover o agrandar el contenedor, lo de adentro se mueve y escala con él.
   - Aplica a todo elemento posicionable que se agregue (stickers, decoraciones, botones interactivos, etc.).
   - **Pendiente de decidir (no implementar hasta que esté definido acá):**
     - Qué punto del elemento queda en `(x, y)`: su centro o su esquina superior izquierda. (Los elementos ya usan el **centro**; falta confirmarlo para stickers y botones.)
     - Si los **tamaños** de esos elementos también son proporcionales (por ejemplo, ancho del sticker como fracción del ancho del post) o se mantienen en px. (En los elementos ya está definido: tamaño y transición son proporcionales y cada elemento puede **mantener su forma**, ver "Mantener la forma" en Elementos.)
     - Si las medidas actuales en px del modelo v0 (`size`, `pad`, `border`, `radius` y la `scale` de las texturas) pasan a ser proporcionales. Por ahora siguen en px: son tamaños, no posiciones.

7. **Mobile first.** Todo se diseña primero para la pantalla de un celular (referencia: 390 × 844) y después se adapta a pantallas más grandes, nunca al revés.
   - Objetivos táctiles de 44 px como mínimo y controles al alcance del pulgar (abajo).
   - Respetar las zonas seguras del dispositivo (`env(safe-area-inset-*)`).
   - Nada depende de pasar el mouse por encima (hover).
   - En pantallas grandes, por ahora, el editor se muestra como una columna centrada de 390 px (el ancho de referencia). Un diseño propio para escritorio queda para más adelante.

## Experiencia del editor (tres capas)
1. **Presets y paletas:** un toque cambia todo.
2. **Controles básicos por pestaña:** Texto, Galería, Elementos, Marco, Animaciones.
3. **Ajuste fino:** interlineado, espaciado, escala de textura, inclinación.

### Disposición en el celular
- **Barra superior:** deshacer, rehacer y "ver el estilo como datos".
- **Vista previa:** ocupa casi toda la pantalla. Es el feed real, con tu post entre otros, y se centra en tu post al abrir.
- **Panel inferior** (de abajo hacia arriba):
  1. Barra de pestañas: Estilos, Texto, Galería, Elementos, Marco y Animaciones. (La antigua pestaña Azar ya no existe: "Sorpréndeme" es una subherramienta de Estilos.)
  2. Un solo control a la vez: deslizador, fila de opciones o fila de colores.
  3. Fila de subherramientas (por ejemplo, en Texto: Tipografía, Tamaño, Color, Estilo, Efecto, Ajuste fino).
- Las listas de opciones (estilos, tipografías, texturas, formas, efectos, colores) son filas que se deslizan de costado, no grillas.
- **Minimizar el panel:** arriba del panel hay un asa. Arrastrar el panel hacia abajo (desde el asa, la fila de elección de arriba, las subherramientas o las pestañas) lo pliega y deja solo las pestañas; arrastrar hacia arriba lo despliega. Tocar el asa o la pestaña activa también lo pliega o despliega. Un arrastre nunca cuenta como toque sobre el botón donde empezó.
- **Edición de texto:** solo en la pestaña Texto. Ahí, al tocar el texto del post se esconde el panel, aparece el teclado y un botón "Listo" en la barra superior. En las demás pestañas el texto no se puede editar y tocarlo no hace nada (en Elementos, el toque elige el elemento que está debajo). El rótulo sobre tu post dice "En la pestaña Texto, tocá el texto para escribir."
- **Colores:** una fila de muestras curadas más un selector libre. Debajo se muestra el contraste.
- **Contraste:** si baja de 3 a 1, aparece un aviso flotante sobre la vista previa.

### Elementos: fondo, alrededor y dentro
Todo lo que decora un post es una lista de **elementos**. Hay cinco tipos: **figuras** (formas rellenas de un color; antes se llamaban "colores"), **texturas**, **campos de texto**, **imágenes** y **grupos** (ver "Grupos"). Todos tienen posición (su centro) y tamaño (ancho y alto); figuras, texturas e imágenes tienen además forma y transición.

**Formas** (figuras, texturas e imágenes): **rectángulo, círculo, triángulo, rombo, pentágono, hexágono, estrella y corazón**. Toda forma llena la caja de ancho × alto del elemento y se estira con ella (un hexágono con ancho y alto distintos se ve estirado, igual que el círculo se vuelve óvalo). Las formas no giran: el triángulo apunta hacia arriba y la estrella tiene una punta arriba.

Cada elemento tiene una **ubicación**, que se elige por elemento entre **Fondo**, **Alrededor** y **Dentro**:
- **Fondo:** fijo en la pantalla de la feed, detrás de todo. Posición y tamaño en fracciones de la pantalla visible. Al deslizar, se transforma en el fondo del post siguiente (ver "Transición del fondo al deslizar").
- **Alrededor:** sigue al post al deslizar y puede salir de sus bordes. Va **detrás** del post o, si se elige "Delante del post" (`front: true`), **delante**: tapa lo que tenga debajo, texto incluido. En los dos casos gira con el post si está inclinado. Solo se ven los del post que está al centro: al pasar de un post al siguiente, los elementos alrededor del primero se desvanecen y los del siguiente aparecen, con el mismo avance que la transición del fondo. Mientras se edita un elemento alrededor de tu post, se ve siempre. Posición y tamaño en fracciones del post, con posición de −1 a 2 para poder quedar afuera.
- **Dentro:** al elegirla se elige además **dentro de qué**: **del post** (recortado por los bordes del post, como el antiguo "Post"; posición y tamaño en fracciones del post, posición 0–1) o **de otro elemento** (figura, textura, campo de texto o imagen) de cualquier ubicación (ver abajo).

#### Dentro de otro elemento
- Cualquier elemento puede ir dentro de cualquier otro elemento: el **contenedor**.
- **Recorte:**
  - Un **grupo** no recorta (ver "Grupos").
  - En figuras, texturas e imágenes, los bordes del contenedor cortan lo que tiene dentro. Recorta el **núcleo** de la forma (sin su transición): un hexágono con elementos dentro los recorta con forma de hexágono.
  - En un **campo de texto**, lo de adentro **solo se ve dentro de sus letras**: sirve para rellenar el texto con figuras, texturas o imágenes. Donde no hay nada dentro, las letras conservan su color y su efecto. Lo de adentro se pinta encima de las letras, recortado por ellas (los efectos de texto, como sombra o contorno, no recortan).
- **Herencia:** lo de adentro hereda la **ubicación** del contenedor (Fondo, Alrededor detrás, Alrededor delante o Post) y su **capa**: se pinta inmediatamente encima del contenedor, en el mismo lugar del orden de pintado que él. Dentro del contenedor, los elementos tienen **su propio orden** (los de más adelante tapan a los de atrás).
- **Posición y tamaño** en fracciones de la caja del contenedor (principio 6), con posición 0–1. Al mover, agrandar o transformar el contenedor, lo de adentro lo acompaña.
- **Anidado:** un elemento que está dentro de otro también puede tener elementos dentro, hasta **3 niveles**. Un elemento no puede quedar dentro de sí mismo ni de algo que tiene dentro.
- **Al meter un elemento en otro** (que no sea un grupo), queda centrado en él: una textura lo llena entera (100% × 100%); lo demás conserva su proporción y ocupa el 60% del contenedor en su lado más largo. Pasa al frente de lo que el contenedor ya tenía dentro.
- **Al sacarlo** (eligiendo Fondo, Alrededor o "Dentro del post"), conserva su lugar y tamaño en pantalla dentro de la misma ubicación; si además cambia de ubicación, sus valores se reinterpretan en la nueva referencia, como cualquier cambio de ubicación.
- **Al eliminar un contenedor**, lo que tenía dentro **no se borra**: pasa a donde estaba él (su ubicación, o el elemento que lo contenía) y conserva su lugar en pantalla.
- **Al cambiar de ubicación un contenedor**, lo que tiene dentro se va con él.
- **Render de las letras como recorte:** se mide dónde cae cada letra del campo de texto tal como se ve (en una copia sin girar, así sirve aunque el post esté inclinado), se dibujan las letras con la misma tipografía en una imagen y esa imagen se usa como máscara de lo de adentro. Se vuelve a medir cuando cambian el texto, el estilo de texto o el tamaño de la caja, y cuando terminan de cargar las tipografías.

#### Grupos
Un grupo sirve para organizar varios elementos: los junta, hace que se muevan juntos y les da propiedades que pueden heredar.
- **No se ve.** Es una caja (centro, ancho y alto) que lleva lo que tiene dentro. **No recorta**: lo de adentro puede salir de su caja (posición de −1 a 2 en fracciones de la caja del grupo).
- **Lo que hereda siempre** lo de adentro: la **ubicación** y la **capa** del grupo (como en cualquier contenedor), su **caja** (al mover o agrandar el grupo, lo de adentro se mueve y se escala con él) y sus **animaciones** (se suman a las propias; Arcoíris en un grupo tiñe todo lo de adentro).
- **Propiedades que pueden heredar**, cada una elegible por elemento entre **"Del grupo"** o propia (igual que los estilos de texto heredan de Base):
  | Propiedad del grupo | La pueden tomar |
  |---|---|
  | Color | figuras, texturas y grupos de adentro |
  | Forma | figuras, texturas, imágenes y grupos de adentro |
  | Transición | figuras, texturas, imágenes y grupos de adentro |
  | Estilo de texto | campos de texto y grupos de adentro |
- Hereda del **grupo más cercano** que lo contenga, aunque haya otros contenedores en el medio (por ejemplo, una textura dentro de una figura dentro de un grupo puede tomar el color del grupo). Un grupo dentro de otro también puede tomar sus propiedades y pasarlas hacia adentro.
- Si un elemento deja de estar dentro de un grupo, lo heredado pasa a ser propio con el último valor que tenía.
- **Valores de un grupo nuevo:** caja que ocupa toda su referencia (centro 0.5, ancho y alto 100%), color de acento, rectángulo, sin transición, estilo de texto Base.
- **Al meter un elemento en un grupo**, conserva su lugar y su tamaño en pantalla (no se centra) y pasa al frente de lo que el grupo ya tenía. Sus propiedades siguen siendo propias: se pasan a "Del grupo" a mano.
- **Lo nuevo dentro de un grupo** (con "+") toma del grupo el color (figuras y texturas) o el estilo de texto (campos de texto); lo demás es propio.
- **Desagrupar:** eliminar un grupo no borra lo de adentro: queda donde estaba el grupo, en su mismo lugar en pantalla (regla general de los contenedores).
- **Elegir tocando:** el grupo en sí no se elige tocando (no se ve); se tocan los elementos de adentro, que no están recortados. El grupo se elige desde la fila de elementos.
- **Paletas:** pintan los grupos con el color secundario (nunca cuentan como "la primera figura").
- **Sorpréndeme** no toca los grupos ni lo que tienen dentro.
- **Fondo:** dos grupos son compatibles para la transformación entre posts (se interpolan su caja y lo de adentro).

Detalles comunes:
- **Orden de pintado:** primero todo lo de Fondo, después lo de Alrededor que va detrás, el Post (sus elementos, la capa del borde y el contenido: texto y galería) y arriba lo de Alrededor que va delante. Encima de todo, siempre, van los botones del pie del post (ver "Interfaz de la aplicación"). Dentro de cada ubicación, los de más adelante tapan a los de atrás. Cada elemento se pinta y enseguida, encima y recortado por él, lo que tiene dentro. La lista siempre se guarda ordenada así: por ubicación (Fondo, Alrededor, Post) y cada elemento seguido de lo que tiene dentro.
- **Proporcional** (principio 6): un círculo con el mismo ancho y alto se ve como óvalo si su referencia (post, pantalla o figura) no es cuadrada.
- **Mantener la forma** (`keep`): por defecto el ancho y el alto de un elemento son fracciones del ancho y del alto de su referencia, así que si el post se alarga (por ejemplo, con más texto) el elemento se estira con él. Cada elemento puede elegir **Mantiene su forma**: su ancho sigue siendo una fracción del ancho de su referencia, pero su alto se guarda en fracciones del **ancho** de la referencia (no de su alto), así no se estira cuando la referencia cambia de alto y crece o se achica junto con el ancho, como en cualquier dispositivo (principio 6). Vale en las tres ubicaciones (la referencia es el post, la pantalla visible o la caja del contenedor) y para todos los tipos de elemento. La posición no cambia: sigue en fracciones del ancho y del alto. La transición sigue en fracciones de cada eje. Lo que está dentro de un elemento que mantiene su forma tampoco se estira, porque su caja no se estira. Antes de dibujar (y de elegir tocando, medir el espacio entre posts, el contraste y las asas) el alto se convierte al alto real de la referencia. Por ejemplo, el ojo del estilo Dreamcore mantiene su forma.
- **Transición:** el elemento es sólido dentro de su forma y se desvanece hacia afuera a lo largo de esa distancia. En un óvalo, la transición crece en proporción a cada radio (la distancia corresponde al radio promedio). En las demás formas, el borde se desvanece a lo largo de esa distancia por cada eje (en fracciones del ancho y del alto de la referencia). Con dos círculos en esquinas opuestas, uno más grande que el otro y con transición, se arma un degradado diagonal.
- **Texturas:** patrón (puntos, cuadrícula, rayas, cuadros, renglones, escaneo, grano), color, intensidad y escala; el patrón llena la forma. Una textura nueva arranca como un rectángulo que cubre todo su espacio (o todo su contenedor, si va dentro de otro elemento).
- **Campos de texto:** una caja rectangular con su propio texto plano (hasta 200 caracteres, con saltos de línea) que usa uno de los estilos de texto del post (Base o uno extra) y una alineación (izquierda, centro, derecha). El texto se centra verticalmente en la caja y se recorta si no entra. No tiene forma ni transición. Uno nuevo arranca como "Texto nuevo", estilo Base, centrado, de 70% × 22%. Sirven, por ejemplo, para un epígrafe Alrededor del post, un texto grande en el Fondo o una palabra dentro de una estrella; si tiene elementos dentro, se ven solo dentro de sus letras.
- **Imágenes:** una imagen subida desde el dispositivo, con ajuste **Cubrir** (llena la forma y recorta) o **Contener** (entra entera), forma y transición. Al subirla se achica a 900 px de lado como máximo y arranca con su proporción original, al 60% de ancho de su referencia. El elemento solo guarda el **id** de la imagen (`a1`, `a2`…); los datos van aparte (ver "Imágenes" en el modelo). Si falta la imagen, se ve un recuadro gris.
- Al principio, un post tiene un rectángulo blanco dentro del post y su fondo de pantalla. Sin cantidad máxima de elementos; siempre queda al menos uno.

**Editor (pestaña Elementos):**
- La fila de arriba del panel (sin rótulo) lista los elementos agrupados por ubicación (rótulos "Fondo", "Alrededor", "Post"), de atrás hacia adelante. Al entrar queda elegido el primer elemento del post.
- **Fila plegada:** para que la fila no se llene, lo que está dentro de otro elemento (de un grupo o de cualquier contenedor) **no aparece** salvo que esté elegido ese contenedor o algo de adentro. Entonces su contenido aparece **justo a su derecha**, con una flecha "↳" (con más sangría cuanto más adentro); se abren todos los contenedores del elegido, de afuera hacia adentro. Cada contenedor muestra en su ficha cuántos elementos tiene dentro (una pastilla con el número, oscura si está abierto). Al elegir un contenedor, la fila se desliza para dejarlo a la izquierda y que se vea lo que aparece a su derecha. Los puntos sobre el post siguen la misma regla: solo se ven los de los elementos que se ven en la fila.
- **Mostrar solo:** si el elegido tiene algo dentro, aparece un botón con un ojo, **"Mostrar solo"**, como **primera opción de la fila de subherramientas** (antes de Ubicación, o de las animaciones en la pestaña Animaciones). Con línea punteada cuando está apagado; oscuro y relleno cuando está activo. Mientras está activo sigue ahí aunque se elija algo de adentro del contenedor, para poder apagarlo. Activado, todo lo demás se vuelve casi transparente (12% de opacidad): los demás elementos de las tres ubicaciones, el post (encabezado, texto, pie, capa del borde y sombra), los otros posts y los rótulos. Queda visible solo ese contenedor y lo que tiene dentro (en un grupo, que no se ve, solo lo de adentro; de los contenedores que lo rodean se atenúa su propio dibujo, pero no lo de adentro). Mientras está activo, el fondo de tu post queda fijo, la feed se centra en tu post, se oculta el aviso de contraste, el toque solo elige elementos aislados y solo se ven sus puntos. Es una vista temporal del editor (no se guarda) y se apaga al tocar de nuevo el botón, al elegir un elemento de afuera, al cambiar a una pestaña que no sea Elementos o Animaciones, o si el contenedor se queda sin nada dentro. Funciona igual en la pestaña Animaciones.
- El botón "+" (solo el signo) despliega un menú chico junto al botón con **Figura** (círculo con el color de acento), **Textura** (puntos con el color del texto), **Texto**, **Imagen** (abre el selector de archivos del dispositivo) o **Grupo** (un cuadrado punteado). Lo nuevo va al frente de la misma ubicación que el elemento elegido; si el elegido está dentro de otro elemento, lo nuevo va dentro de ese mismo contenedor; si el elegido es un grupo, lo nuevo va dentro del grupo. Queda elegido.
- Subherramientas del elemento elegido:
  - **Figura:** Ubicación, Color, Forma, Transición, Orden, Eliminar.
  - **Textura:** Ubicación, Patrón, Color, Intensidad (intensidad y escala), Forma, Transición, Orden, Eliminar.
  - **Texto:** Ubicación, Texto (un cuadro para escribir), Estilo (el estilo de texto y la alineación), Caja (ancho y alto), Orden, Eliminar.
  - **Imagen:** Ubicación, Imagen ("Cambiar imagen" y Cubrir / Contener), Forma, Transición, Orden, Eliminar.
  - **Grupo:** Ubicación, Color, Forma, Transición, Estilo de texto, Caja (ancho y alto), Orden, Eliminar. Color, Forma, Transición y Estilo de texto explican que los toman los elementos del grupo que los tienen en "Del grupo". El color del grupo no muestra contraste.
  - **"Del grupo":** si el elemento está dentro de un grupo, los controles de Color, Forma, Transición y Estilo de texto (los que valen para su tipo) muestran arriba un botón **"Del grupo"** (presionado si la toma del grupo) y una línea: "Lo toma de Grupo N." o "Propio. Tocá "Del grupo" para tomarlo de Grupo N.". Con "Del grupo" activo, el control muestra el valor del grupo; elegir otro valor en el control lo vuelve propio.
  - En la fila de elementos se llaman "Figura N", "Textura N", "Texto N", "Imagen N" y "Grupo N"; la figura muestra una muestra chica con su forma y su color, el texto una "T" con su color, la imagen una miniatura y el grupo un cuadrado punteado de su color.
  - **Forma:** una fila deslizable con las ocho formas (cada una con su dibujo y su nombre), los deslizadores de Ancho y Alto y "Si cambia el alto de el post (la pantalla, o el elemento que lo contiene): **Se estira / Mantiene su forma**", con una línea que explica la elegida. Al cambiar de una a la otra el elemento se ve igual (su alto se pasa a la otra medida). En los campos de texto y los grupos, la misma opción va en Caja.
  - **Ubicación:** "Fondo / Alrededor / Dentro", con una línea que explica la elegida.
    - En "Alrededor" (de primer nivel) aparece además "Detrás del post / Delante del post".
    - En "Dentro" aparece la fila **"Dentro de"**: "El post" y todos los demás elementos de la lista, cada uno con su muestra (con su ubicación si no es el post, por ejemplo "Figura 2 · Fondo" o "Texto 1 · Fondo"). Los que no se pueden elegir (algo que el elemento tiene dentro, o que pasarían de 3 niveles) se ven atenuados. Si está dentro de otro elemento, la línea explica qué lo recorta (sus bordes, o sus letras si es un campo de texto) y que hereda su ubicación y su capa.
    - Al cambiar de ubicación, el elemento pasa al frente de su nueva ubicación (o de lo que tiene dentro el contenedor elegido). Si una figura o una textura pasa a "Alrededor" y quedaría escondida detrás del post, se agranda un poco (un 12% más que el post) para que asome como un halo.
  - **Orden:** "Más atrás" y "Más adelante" (solo entre los que comparten ubicación y contenedor: los de primer nivel de la misma ubicación, o los que están dentro del mismo elemento; un contenedor se mueve con todo lo que tiene dentro).
  - **Eliminar:** la última opción de la fila de subherramientas de cualquier elemento elegido, con un ícono de tacho y en rojo. Un toque lo elimina enseguida, sin preguntar (lo que tenía dentro no se borra: ver "Al eliminar un contenedor"), y aparece un aviso "Se eliminó Figura 2." con un botón **Deshacer**. Si es el único elemento del post, se ve desactivado y explica "Un post siempre tiene al menos un elemento." Con teclado, Supr o Retroceso eliminan el elegido (si no se está escribiendo).
- **Con el panel minimizado**, en la pestaña Elementos sigue visible la fila de elementos encima de las pestañas: se pueden elegir, agregar con "+" (el menú se abre hacia arriba si abajo no hay lugar) y mover arrastrando sus puntos, con el post a la vista.
- **Elegir tocando:** tocar dentro de la forma de un elemento de tu post (Post o Alrededor) lo elige; si hay varios uno encima de otro, el que se ve más adelante (Alrededor-delante, Post, Alrededor-detrás). En un grupo cuenta solo lo que tiene dentro. Dentro de otro contenedor, primero cuenta lo que tiene dentro (de adelante hacia atrás, solo dentro del núcleo del contenedor; en un campo de texto cuenta toda su caja, no solo las letras) y después el contenedor mismo. Los de Post solo cuentan dentro del post; los de Alrededor, solo mientras se ven. Para la forma cuenta el núcleo (sin la transición).
- **Deseleccionar:** un toque donde no hay ningún elemento de Post ni de Alrededor deja todo sin elegir: desaparecen los puntos, las asas y el contorno, y en lugar de las subherramientas aparece "Tocá un elemento de la fila para editarlo, o \"+\" para agregar uno". Arrastrar para deslizar la feed no deselecciona. Con nada elegido, un toque así elige el elemento de Fondo de más adelante en ese punto (los de Fondo cubren toda la pantalla, así que primero se deselecciona y recién el segundo toque los elige). Con nada elegido, "+" agrega dentro del post.
- **Tamaño arrastrando los bordes:** el elemento elegido muestra cuatro asas en el medio de sus bordes (izquierda, derecha, arriba, abajo). Arrastrar un asa cambia el ancho o el alto dejando fijo el borde opuesto (así también se mueve el centro). Tamaño mínimo 5% de su referencia. Los deslizadores de Ancho y Alto en Forma siguen disponibles.
- **Posición: solo arrastrando.** No hay controles de posición en el panel. Los elementos de Post y Alrededor aparecen como puntos sobre el post (los de alrededor pueden quedar afuera); los que están dentro de otro elemento, en su lugar real en pantalla, con el borde del punto punteado. Arrastrar un elemento que está dentro de otro lo mueve dentro de la caja de su contenedor (no puede salir de ella arrastrando; para sacarlo se usa Ubicación). Si el elegido es de Fondo, se muestran sus puntos sobre toda la pantalla, se fija el fondo de tu post, los posts se atenúan y la feed se centra en tu post. El elegido muestra el contorno punteado de su forma (también de triángulos, estrellas, etc.). Con teclado, las flechas mueven el punto enfocado.
- **Paletas:** pintan la primera figura del post (en el orden de la lista) con su color principal, las demás figuras (post y alrededor, también las que están dentro de otras) con el secundario y las texturas con su color de textura. No tocan el Fondo, ni los textos ni las imágenes (el texto toma los colores de su estilo).
- **Contraste:** se calcula mezclando solo las figuras de Post (también las que están dentro de figuras, texturas o imágenes del post, solo dentro del núcleo de su contenedor; las que están dentro de campos de texto no cuentan, porque tiñen letras) en varios puntos de la zona del texto y tomando el peor. En las formas que no son rectángulo ni círculo, la transición se aproxima. Si el elegido no está en Post, no se muestra el contraste en el panel.
- **Estilos completos:** Limpio, Terminal, Fanzine, Y2K, Arcade, Diario, Brutal, Editorial, Chicle, Neón, Dreamcore y Frutiger Aero. Cada uno trae sus elementos de Post y de Fondo, y muchos también de Alrededor. Terminal, Diario, Brutal, Y2K, Dreamcore y Frutiger Aero son los mismos estilos que los posts de ejemplo de la feed, con formas, elementos dentro de otros, letras rellenas, grupos y animaciones. Algunos traen animaciones: Terminal (el círculo de alrededor late), Diario (la hoja de atrás se mece con el scroll), Brutal (los cuadrados del fondo giran con el scroll), Chicle (los círculos de alrededor flotan) y Neón (un círculo del fondo da vueltas despacio). Sorpréndeme cambia solo las figuras y texturas de Post (a veces usa hexágonos, estrellas o rombos), con lo que tienen dentro; los textos y las imágenes del post se conservan con lo que tienen dentro, y si su contenedor se reemplaza quedan sueltos en el post, en su mismo lugar.

### Estilos
- Subherramientas: **Estilos completos** (presets), **Solo colores** (paletas) y **Sorpréndeme**.
- **Mis estilos** (va primera): una fila con los estilos del usuario y, debajo, las versiones que puede ver del elegido (las privadas, marcadas). Elegir un estilo y una versión la carga en la pantalla de creación para modificarla (se descartan los cambios que hubiera; se puede deshacer). La barra de arriba muestra qué se modifica ("Dreamcore · v1", o "Nuevo estilo"). Al guardar se crea una **versión nueva de ese estilo**, basada en la elegida, y se pide su nombre (opcional); si no se eligió ninguno, se crea un estilo nuevo y se piden su nombre y el de la versión.
- **Sorpréndeme** muestra un botón grande "Sorpréndeme" y una línea que explica qué cambia: tipografía, colores, marco y las figuras y texturas del post, al azar. Se conservan los textos, las imágenes, los estilos de texto, lo de Fondo y Alrededor, y las animaciones de lo que se conserva. Después queda elegido el primer elemento del post.

### Animaciones
Cada elemento puede tener **animaciones**. Por ahora se arman con opciones predefinidas: se elige **qué cambia** (un efecto sobre una propiedad del elemento) y **en función de qué** (tiempo, scroll o los dos). Más adelante habrá un editor de animaciones libre.

**Animaciones fijas (no se pueden quitar).** Todo lo de Fondo y Alrededor tiene que desaparecer al pasar al post siguiente, así que tiene una animación fija, que va con el scroll:
- **Fondo: "Transformarse".** Al pasar al siguiente post, se transforma en el elemento del mismo número del fondo del siguiente, o se desvanece si no hay uno compatible (ver "Transición del fondo al deslizar").
- **Alrededor: "Desvanecerse".** Al pasar al siguiente post, se desvanece mientras aparece lo de alrededor del siguiente.
- Lo que está dentro de otro elemento de Fondo o de Alrededor hace lo mismo junto con su contenedor.
- Los elementos que están dentro del post no tienen animación fija.
- Las animaciones fijas no se guardan en los datos: salen de la ubicación. Las que agrega el usuario se suman a ellas.

**Efectos ("Qué cambia"), agrupados por propiedad:**
| Propiedad | Efecto | Qué hace (con intensidad `amt` de 0 a 1 y una onda `S = sen(2π·v)`, `C = cos(2π·v)`) |
|---|---|---|
| Posición | Flotar (`float`) | sube y baja: `dy = −S · amt · 0.15` |
| | Vaivén (`sway`) | va de un lado a otro: `dx = S · amt · 0.15` |
| | Órbita (`orbit`) | da vueltas en círculo pasando por su lugar: `dx = S · amt · 0.12`, `dy = −(1 − C) · amt · 0.12` |
| Tamaño | Latir (`pulse`) | crece y se achica: escala `1 + S · amt · 0.3` |
| | Estirar (`stretch`) | se estira a lo ancho mientras se achata a lo alto, y al revés: `1 + S · amt · 0.3` por `1 − S · amt · 0.3` |
| Giro | Balanceo (`rock`) | se mece: `S · amt · 30°` |
| | Girar (`spin`) | da vueltas completas: `360° · v` (sin intensidad) |
| Opacidad | Parpadear (`blink`) | se apaga y se prende: opacidad `× (1 − amt · (1 − C) / 2)` |
| Color | Arcoíris (`rainbow`) | rota el tono de sus colores: `360° · v` (sin intensidad) |

- `dx` y `dy` son fracciones de la referencia del elemento (post, pantalla o caja del contenedor), como toda posición (principio 6).
- Las animaciones mueven, escalan, giran o desvanecen al elemento **junto con lo que tiene dentro**. El cambio de color afecta solo al elemento.
- El giro y la escala son alrededor del centro del elemento. El elemento no cambia en los datos: la animación es solo visual (los puntos de edición, el toque para elegir y el contraste usan el elemento sin animar).
- Varias animaciones en el mismo elemento se suman (desplazamientos, giros y tonos se suman; escalas y opacidades se multiplican).

**En función de qué** (cada animación da una fase `v`, en ciclos; con `v = 0` el elemento está en su lugar):
- **Tiempo:** `v = t / duración`. Se repite sola. Duración de un ciclo (`per`): 0.5–20 s.
- **Scroll:** `v = p · ciclos / 2`, donde `p` es el avance del post en la pantalla: −1 cuando entra por abajo, 0 con el post al centro y 1 cuando sale por arriba. "Con el scroll" (`cyc`, 0.1–4) es cuántos ciclos hace mientras el post cruza la pantalla. Con pocos ciclos sirve como paralaje (por ejemplo, Flotar con 0.5 ciclos sube a medida que el post pasa).
- **Tiempo y scroll:** la suma de las dos: se repite sola y el scroll la adelanta o la atrasa.
- En los elementos de Fondo, `p` es el del post al que pertenece ese fondo. Durante la transformación entre dos posts, las animaciones de los dos elementos se mezclan con el mismo avance que la transformación.
- Con "reducir movimiento" activado en el sistema, las animaciones que agrega el usuario no se reproducen (los elementos quedan en su lugar). Las fijas siguen funcionando, porque son el paso de un post al siguiente.

**Editor (pestaña Animaciones):**
- Arriba, la misma fila de elementos que en Elementos (agrupada por ubicación, plegada y con "Mostrar solo"), sin el botón "+": en esta pestaña no se agregan elementos. Tocar un elemento de tu post también lo elige; un toque donde no hay nada deja todo sin elegir y aparece "Tocá un elemento de la fila (o de tu post) para animarlo." No hay puntos ni asas para mover: los elementos se ven animándose.
- Las **subherramientas** son las animaciones del elemento elegido: primero la fija (con un candado: "Transformarse" o "Desvanecerse"), después cada animación agregada ("Flotar · tiempo", "Balanceo · tiempo y scroll"…) y al final "+ Animación". Hasta **4** animaciones por elemento; con 4, "+ Animación" se ve desactivado.
- Al elegir un elemento queda elegida su primera animación; si no tiene, la fija; si tampoco tiene fija, aparece "Este elemento no tiene animaciones. Tocá "+ Animación" para agregarle una."
- **La fija** muestra solo una explicación de qué hace y por qué no se puede quitar.
- **Una animación agregada** muestra, de arriba hacia abajo:
  1. **Qué cambia:** una fila deslizable con los efectos agrupados por propiedad (rótulos "Posición", "Tamaño", "Giro", "Opacidad", "Color").
  2. **En función de:** "Tiempo / Scroll / Tiempo y scroll".
  3. En una sola fila, los deslizadores que corresponden: **Intensidad** (salvo en Girar y Arcoíris), **Duración** (con tiempo) y **Con el scroll** (con scroll).
  4. Una línea que explica cómo avanza y el botón **Quitar**.
- "+ Animación" agrega Flotar, con tiempo, intensidad 50%, duración 3 s y 0.5 ciclos con el scroll, y la deja elegida.

### Marco: la capa del borde
- En la pestaña Marco, la subherramienta del borde se llama **Capa** (y la de su color, **Color de la capa**). Tiene grosor, estilo de línea y dónde va: **Debajo** (los elementos del post la tapan), **Encima** (sobre los elementos del post; por defecto) o **Encima de todo** (también sobre lo de Alrededor que va delante).
- El borde sigue ocupando su lugar en la tarjeta (el contenido se corre igual), pero se dibuja en su propia capa.

### Transición del fondo al deslizar
- **Enfoque:** cada post se desvanece según qué tan lejos está del centro de la pantalla. Con `d = |p|` (el avance del post: 0 al centro, 1 cuando ya salió; ver Animaciones), la opacidad del post es `1 − 0.75 · suave((d − 0.15) / 0.45)`, con `suave` = curva suave acotada a 0–1: entero hasta `d = 0.15` y 25% desde `d = 0.6`. Así, con un post al centro, los de arriba y abajo quedan apagados, y al deslizar uno se apaga mientras el otro se enciende. Lo de Alrededor de cada post se desvanece con él; el Fondo no. Mientras se edita un elemento de Fondo o se usa "Mostrar solo", mandan las atenuaciones del editor.
- El fondo **se mantiene igual mientras el centro de la pantalla está sobre un post** y solo cambia en el paso de un post al siguiente. La transición empieza cuando el centro de la pantalla llega cerca del borde inferior del post (a `min(12% de la pantalla, 25% del alto del post)` del borde) y termina a la misma distancia dentro del borde superior del siguiente, con una curva suave.
- **Elemento por elemento**, contando solo los de primer nivel del Fondo: el 1 de un post se transforma en el 1 del siguiente, el 2 en el 2, etc. Si son compatibles se interpolan centro, ancho, alto, transición y **forma** (cualquier forma se transforma en cualquier otra: un rectángulo se vuelve hexágono, una estrella se vuelve corazón), y además: en figuras, el color; en texturas del mismo patrón, color, intensidad y escala; en imágenes iguales, nada más; en textos iguales con la misma tipografía, el tamaño y el color de la letra. Lo que tienen **dentro** dos elementos compatibles se transforma con la misma regla (el 1 de adentro en el 1 de adentro, etc.). Si son de tipos o patrones distintos, uno se desvanece (con todo lo que tiene dentro) mientras aparece el otro. Si un post tiene más elementos que el otro, los que sobran aparecen o desaparecen gradualmente.
- Antes del primer post y después del último se muestra el fondo de ese post. Al final de la feed hay espacio para que el último post pueda quedar al centro y, además, un 40% de pantalla más, para seguir deslizando y apreciar el último post y su fondo.
- **Render del Fondo** (distinto del de Post y Alrededor, para que las formas se puedan transformar): toda forma se describe con **64 puntos** repartidos a igual distancia a lo largo de su borde, en sentido horario y empezando arriba al centro; transformar una forma en otra es interpolar punto a punto. Cada elemento es ese polígono en una caja de `(w + soft) × (h + soft)` centrada en `(x, y)`. Los textos no tienen forma y no se desenfocan; las imágenes y las texturas tampoco se desenfocan. En las figuras, la transición es un desenfoque de `soft × (ancho + alto de su referencia) / 8` px (la referencia es la pantalla, o la caja del elemento que la contiene; aproximación, no idéntica a la del post). Lo que está dentro de un elemento del Fondo se recorta con el polígono del contenedor en su caja de `w × h` (en un campo de texto, con sus letras).
- Los rótulos sobre la feed ("Tu post…", la nota de ejemplo) van sobre una pastilla oscura para leerse sobre cualquier fondo.

### Galería: fotos y videos del post
Además de las imágenes de decoración (elementos), un post puede tener **fotos y videos adjuntos**: son contenido, como el texto, no decoración.
- **Una galería por post**, con **hasta 16** fotos y videos en total, en el orden que elija el usuario. Se ve como un solo bloque que se navega **deslizando de costado**.
- **Va en el flujo del texto**, como un párrafo más: el usuario elige si va **arriba del texto, abajo del texto o entre dos párrafos** (un párrafo es cada línea separada por un salto de línea). El post se alarga para que entre: su alto es el del encabezado, el texto, la galería y el pie. No se arrastra ni tiene posición libre (por eso no es un elemento ni está en `layers`).
- **Capa:** se pinta junto con el texto (encima de los elementos del post y de la capa del borde en "Debajo" o "Encima"; debajo de lo de Alrededor que va delante y de la capa del borde en "Encima de todo"). Los elementos del post se siguen posicionando en fracciones de la caja del post, que ahora incluye a la galería.
- **Navegar:** un arrastre que empieza sobre la galería se decide en los primeros 8 px: si es más horizontal que vertical, desliza la galería (sigue al dedo y se acomoda en el elemento más cercano; un gesto rápido pasa al siguiente; en el primero y el último hay resistencia); si no, desliza la feed. Con teclado, las flechas izquierda y derecha cuando la galería tiene el foco. Nada depende de hover (principio 7). Al recargar o volver a ver el post, la galería arranca en el primero.
- **Indicador** (si hay más de uno): **Puntos** (abajo, sobre una pastilla oscura translúcida; el actual blanco y los demás blancos al 50%; se ven hasta 7 y, si hay más, los de los extremos se achican y la fila se corre), **Número** (una pastilla "3/16" arriba a la derecha) o **Nada**.
- **Videos:** se reproducen solos, **sin sonido y en bucle**, mientras su post está centrado (`|p| < 0.15`) y el video es el que se ve en la galería; se pausan al salir. Un botón con un parlante en la esquina inferior derecha (44 px) activa o desactiva el sonido; al activarlo en un video, se silencia cualquier otro. Con "reducir movimiento" activado no se reproducen solos: muestran su primer cuadro con un botón de reproducir en el centro, y un toque los reproduce. Hasta que carga, se ve el primer cuadro.
- **Proporción:** todos los elementos de la galería comparten la caja. Se elige **Original** (la del primero, acotada entre 9:16 y 2:1), 1:1, 4:5, 3:4, 2:3, 9:16, 3:2 o 16:9. **Ajuste:** Cubrir (llena la caja y recorta) o Contener (entra entero; lo que sobra es transparente y deja ver el post).
- **Ancho:** **Con margen** (el ancho del texto, respetando `pad`) o **Al ras** (todo el ancho de la tarjeta dentro del borde, sin `pad` a los lados).
- **Forma:** las ocho formas de los elementos (recorta toda la galería; el indicador y el botón de sonido van encima, dentro de su caja, y no se recortan) y, en el rectángulo, **Esquinas** (0–40 px).
- **Subir:** se aceptan imágenes (JPEG, PNG, WebP, GIF, HEIC si el navegador lo lee) y videos (MP4, WebM, MOV si el navegador lo reproduce; si no, aviso "Este navegador no puede reproducir ese video"). Las imágenes se achican a 1600 px de lado como máximo (mismo criterio de formato que las imágenes de decoración); los GIF animados de menos de 8 MB se guardan tal cual. Videos de hasta **60 s** y **100 MB**; si se pasa, no se agrega y se avisa. Si se eligen más de los que entran, se agregan los primeros hasta llegar a 16 y se avisa: "Se agregaron N. El máximo es 16."
- **Estilos completos** traen valores de galería acordes a su estética (por ejemplo, Brutal: rectángulo sin esquinas y al ras; Chicle: esquinas muy redondeadas). Ni los estilos completos, ni las paletas, ni Sorpréndeme tocan el contenido de la galería ni su lugar en el texto; las paletas y Sorpréndeme tampoco cambian su estilo.
- **Contraste:** la galería no cuenta (no va debajo del texto).

**Editor (pestaña Galería, entre Texto y Elementos):**
- **Sin galería:** el panel muestra un botón grande **"Agregar fotos o videos"** (abre el selector del dispositivo, con selección múltiple) y la línea "Hasta 16. Se ven en un bloque del post que se desliza de costado." La galería nueva va abajo del texto y la vista se centra en tu post.
- **Con galería**, subherramientas:
  - **Contenido:** una fila deslizable con las miniaturas en orden (los videos con su duración en una esquina) y al final "+" (agregar más; desactivado con 16). Tocar una miniatura la elige y la galería del post se desliza hasta ella. Debajo, para la elegida: "Antes" y "Después" (la mueven un lugar) y "Quitar". Quitar el último elemento quita la galería (se puede deshacer).
  - **Lugar:** "Arriba del texto / Abajo del texto / Entre párrafos". En "Entre párrafos", "Subir" y "Bajar" la mueven un párrafo, con una línea "Después del párrafo 2 de 4" (la opción no aparece si el texto tiene un solo párrafo). Debajo, el **Ancho**: "Con margen / Al ras".
  - **Proporción:** la fila de proporciones y "Cubrir / Contener".
  - **Forma:** la fila de las ocho formas y, en el rectángulo, el deslizador de Esquinas.
  - **Indicador:** "Puntos / Número / Nada".
- **En la pestaña Texto**, la galería se ve en su lugar mientras se escribe, pero no se edita ahí (tocarla no abre el teclado). La barra de estilos sobre el teclado suma, al final, un botón **"Galería acá"**: pone la galería después del párrafo donde está el cursor (o, si no hay galería, abre el selector y la crea ahí).
- Si al editar el texto desaparecen párrafos, la galería queda después del último que exista (su lugar se acota).
- En las pestañas Elementos y Animaciones, la galería se puede deslizar pero no se elige tocándola: un toque sobre ella elige el elemento del post que está debajo (aunque la galería lo tape), con la regla de siempre.

### Estilos de texto
El usuario puede guardar varias configuraciones de letra con nombre (por ejemplo "Título" o "Susurro") y aplicarlas a partes del texto.
- **Base** es el estilo del texto común: lo que ya define la pestaña Texto. Además de Base se pueden crear **todos los estilos de texto extra que se quiera** (sin límite).
- **Herencia:** cada estilo extra hereda de Base todo lo que no cambie. Tipografía y efecto pueden valer "Como Base"; el color puede ser "Como el texto Base", "Acento" o un color propio; el tamaño es un multiplicador del tamaño de Base. Así, al cambiar de preset o de paleta, los estilos extra se adaptan solos.
- Interlineado, alineación y acento son del párrafo entero: solo los define Base.
- **Tipografía del nombre** (`nameFont`): el nombre visible del encabezado del post tiene su propia tipografía, elegida aparte de la del texto. Solo la define Base: con Base elegido, la pestaña Texto suma la subherramienta **"Tipografía del nombre"**, una fila de tipografías que empieza con "Como Base". El color del nombre sigue siendo el de acento.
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
- Presets y paletas no cambian ni borran los estilos extra; Sorpréndeme tampoco. Excepción: si un estilo completo tiene campos de texto (o grupos) que usan estilos de texto propios del preset, al aplicarlo **se agregan** esos estilos a los tuyos (si ya tenés uno idéntico salvo el nombre, se reusa; si el nombre ya está ocupado, se numera: "Susurro 2"). Para marcar qué estilo completo está aplicado no cuentan los estilos de texto.
- El aviso de contraste tiene en cuenta los colores de los estilos que se usan en el texto.

Además: un único **color de acento** (tiñe nombre, avatar, sombra dura, brillo y efectos de texto), deshacer/rehacer, "Sorpréndeme" (estilo aleatorio válido, en Estilos) y edición del texto directamente sobre el post.

## Interfaz de la aplicación (borrador)
> **Borrador en revisión: no implementar hasta que el título de esta sección deje de decir "borrador".**

Referencia visual: https://claude.ai/artifact/ML2sFTfQ9N9kzUPBbK89AH (pantallas de 390 × 844). La estructura se parece a la de Twitter, adaptada a Soulnet.

- **La interfaz no compite con los posts.** Las barras flotan arriba y abajo como pastillas de vidrio oscuro translúcido, con texto blanco. El fondo de la pantalla siempre es el Fondo del post que está al centro.
- **Fuente de la aplicación: Inter.** Todo lo que no pertenece al post va en la fuente de la aplicación: barras, rótulos, menús y hojas, y dentro del post el @usuario, la fecha, los contadores y las acciones del pie y las iniciales del avatar (con los colores del post). Del post son el texto (con sus estilos de texto), los campos de texto y el nombre visible, que usa la tipografía del nombre (`nameFont`).
- **Filas que se deslizan de costado** (estilos, versiones, tipografías, miniaturas…): en toda la aplicación, sin barra de desplazamiento visible.
- **Barra inferior:** Inicio, Mis estilos y Perfil y, aparte, a la derecha, el botón **"+"** para publicar. No hay sección para explorar.
- **Inicio:** la feed, con "Para vos / Siguiendo" en la barra de arriba (el algoritmo de la feed sigue pendiente). Al abrirla, el primer post aparece centrado verticalmente en la pantalla.
- **Pie del post:** siempre las mismas acciones, en el mismo orden: **Respuestas** (con la cantidad; abre las respuestas), **Citar** (con la cantidad de posts que lo citan; empieza un post nuevo que lo cita, ver "Citar un post"), **Me gusta** (con la cantidad), **Estilo** (abre la hoja del estilo) y **Compartir** (comparte el enlace al post; no cambia el dominio).
- **Los botones del pie siempre adelante:** se pintan en una capa propia, encima de todo lo del post: sus elementos, la capa del borde (también en "Encima de todo") y lo de Alrededor que va delante. Un toque sobre ellos siempre va al botón. En el editor se ven igual (los mismos íconos que en la feed: Respuestas, Citar, Me gusta, Estilo y Compartir) y igual de adelante, pero no funcionan: un toque ahí elige el elemento que está debajo, con la regla de siempre.
- **Espacio entre posts** (feed, respuestas, perfil y la vista previa del editor): lo de Alrededor del post centrado nunca tapa a los posts de al lado. Entre un post A y el siguiente, B, el espacio es `64 px + máx(cuánto sobresale lo de Alrededor de A por debajo, cuánto sobresale lo de Alrededor de B por arriba)` (0 si no sobresale). Para medirlo se usa la caja de cada elemento de Alrededor de primer nivel, con su transición, lo que tiene dentro y el recorrido máximo de sus animaciones (Flotar, Vaivén, Órbita, Latir y Estirar; si gira, el círculo que encierra su caja). Se recalcula cuando cambia un estilo o el ancho de la pantalla. Entre lo que va arriba de los posts (la cabecera del perfil, un rótulo) y el primer post hay 26 px más lo que sobresalga lo de Alrededor del primer post por arriba; esa cabecera va por encima de lo de Alrededor.
- **Posts largos: "Ver más".** En la feed, en el perfil y en la lista de respuestas, si el contenido de un post (su texto y su galería, en su orden; sin contar la cita) es más alto que `1.25 × el ancho del post`, se muestra cortado a ese alto. Si lo que sobra es poco (hasta un 20% de ese alto), se muestra entero. Pasa igual cite a otro post o no.
  - **Cómo se corta** (la misma regla que en la cita): el texto llega hasta la última línea que entra completa y termina en "…", con el estilo del fragmento donde se corta (si hace falta, se quitan las últimas letras de esa línea para que entren los puntos). La galería entra entera o no entra: si no entra en lo que queda, no se muestra y los "…" van al final de la última línea mostrada. Si la galería va primero y es más alta que el máximo, su caja se acota a ese alto (con Cubrir se recorta, centrada; con Contener entra entera).
  - Debajo del corte va **"Ver más"**, en la fuente de la aplicación y con el color de acento del post, con un objetivo táctil de 44 px. Después siguen, como siempre, la cita (si cita a otro post; siempre a la vista, no queda dentro del corte) y el pie.
  - Tocar "Ver más" despliega el post ahí mismo: el alto crece con una animación corta (sin animación con "reducir movimiento") y el borde de arriba del post se queda donde estaba, así la vista no salta. Queda desplegado mientras no se salga de esa vista; no hay "Ver menos". Tocar cualquier otra parte del post hace lo de siempre (abre sus respuestas).
  - La caja del post es la que se ve (cortada o desplegada): sus elementos se posicionan en fracciones de ella (principio 6; los que mantienen su forma no se estiran), así que acompañan el despliegue. Al desplegar se recalculan el espacio entre posts y la transición del Fondo.
  - **Nunca se corta:** el post de arriba de su pantalla de respuestas (ahí se ve entero), tu post mientras lo escribís (Nuevo post, responder o citar) y la vista previa de la pantalla de creación.
- **Citar un post:** un post puede citar a otro, parecido a Twitter.
  - **Citar:** cualquier post publicado y no borrado se puede citar, también una respuesta o un post propio. Al tocar **Citar** en el pie se abre Nuevo post (sube desde abajo, como al tocar "+") directamente en el paso de **escribir**, con el último estilo y la última versión que usó el usuario (si no tiene ningún estilo, arranca eligiendo). Atrás lleva a elegir el estilo, con lo escrito y con la cita, y Atrás otra vez lo cierra. En los dos pasos, y en la pantalla de creación si se elige "Nuevo", tu post muestra la cita al final, con un botón **"×"** (44 px) en su esquina superior derecha para quitarla: el post pasa a ser un post común. Al publicar valen las mismas reglas que en Nuevo post (se ve el post publicado y Atrás lleva a donde estaba el usuario antes de tocar Citar). Un post que cita no es una respuesta: aparece en la feed como cualquier post.
  - **Dónde va:** como un post chiquito al final del contenido del post que cita, después del texto y de la galería (esté donde esté la galería), antes del pie, 12 px debajo de lo anterior. Su ancho es el del texto (respeta `pad`). Se pinta en la capa del contenido, como el texto y la galería (ver "Galería" → Capa). El post se alarga para que entre y sus elementos se siguen posicionando en fracciones de su caja, que ahora la incluye.
  - **Es el post citado en miniatura, con su estilo:** su tarjeta con sus elementos de Dentro del post (con lo que tienen dentro), su marco (capa del borde, esquinas, sombra e inclinación), su encabezado (avatar, nombre visible con su `nameFont`, @usuario y fecha), su texto con sus estilos de texto y fuentes, su galería y las animaciones de sus elementos (de tiempo y de scroll; para el scroll, `p` es el del post que cita). **No tiene** lo de Fondo ni lo de Alrededor (tampoco lo que está dentro de esos elementos, aunque quede sobre el post), ni pie. Tampoco muestra su propia cita: si el citado cita a otro post, al final de la mini va una línea en la fuente de la aplicación, "Cita un post de @usuario".
  - **Escala:** la mini se arma igual que el post citado en esa pantalla (con el ancho que tendría ahí un post) y se achica entera, en proporción, hasta el ancho de la cita: `k = ancho de la cita / ancho de un post`. Así todo lo que está en px (letra, `pad`, borde, esquinas, sombra, escala de las texturas, esquinas de la galería) se achica junto y la composición se conserva (principio 4).
  - **Corte:** el contenido de la mini (texto y galería, en su orden) tiene un alto máximo de `0.75 × el ancho de un post` (medido antes de achicarla). Si no entra, se corta con la misma regla que los posts largos ("…" al final de la última línea completa; la galería entera o no), pero sin "Ver más": para leerlo entero se toca la mini. La caja del post de la mini es la ya cortada: sus elementos se posicionan en fracciones de esa caja (principio 6). En la mini la galería no se desliza: muestra su primer elemento con su indicador, y los videos muestran su primer cuadro (no se reproducen ni tienen botón de sonido).
  - **Tocarla** abre el post citado (su pantalla de respuestas): la mini viaja y crece desde su lugar hasta arriba de las respuestas, como el post tocado en la feed (ver "Transiciones entre vistas"). Mientras se escribe el post, tocarla no hace nada (salvo el "×"); en la pantalla de creación, un toque sobre ella elige el elemento del post que está debajo, con la regla de siempre (como la galería).
  - **Citado borrado:** si el post citado se borra, la mini muestra solo el mensaje de que fue borrado, en la fuente y con los colores de la aplicación, en una caja chica con esquinas redondeadas; tocarla abre su pantalla (sus respuestas se siguen viendo). Un post borrado no se puede citar. Si se borra el post que cita, no se ve nada de él, tampoco la cita.
  - La cita no cuenta para el contraste, no cambia el Fondo de la pantalla (manda el del post que cita) y no suma al espacio entre posts (va dentro de la tarjeta). Los estilos completos, las paletas y Sorpréndeme no la tocan.
- **Respuestas:** se recorren como una feed. Cada respuesta es un post, así que al quedar centrada cambian el Fondo y lo de Alrededor, con el mismo enfoque y la misma transición que en la feed. Arriba de todo queda el post respondido, y un rótulo con la cantidad de respuestas. Entre un post y otro va el mismo espacio que en la feed (ver "Espacio entre posts"). Una respuesta a una respuesta va con **más sangría**, unida a la anterior por una línea. Debajo del post respondido (después de lo que sobresalga de lo de Alrededor) hay un botón para responder, "Respondé a @usuario", con tu avatar; no dice con qué estilo se responde.
- **Responder en el lugar:** responder no lleva a otra pantalla. Al tocar el botón para responder se abre ahí mismo el paso de **escribir** (el mismo de Nuevo post): tu respuesta aparece como un post justo debajo del post que respondés (antes de las demás respuestas, con la sangría que le toca), la vista se centra en ella y abajo aparece la barra para escribir. Deslizando hacia arriba se ve el post que respondés, que no se edita. La respuesta arranca con el último estilo y la última versión que usó el usuario; Atrás lleva a elegir el estilo (con lo escrito, y con "Nuevo" para crear uno), y Atrás otra vez cierra la respuesta. Si el usuario no tiene ningún estilo, arranca eligiendo. Al publicar, la respuesta queda en su lugar, ya publicada.
- **Hoja de Estilo** (desde el pie): nombre del estilo, versión (número y nombre), autor original, qué trae (tipografías del texto y del nombre, colores, estilos de texto, elementos), cuántos lo tienen guardado y cuántos posts usan esa versión. Botones: **Guardar estilo**, **Usar en un post** y **Ver versiones**.
- **Mis estilos:** pestañas Estilos / Fuentes. La lista se desliza por debajo de las barras, que quedan fijas en la pantalla. Cada estilo muestra sus versiones visibles (las públicas y las privadas propias), con autor y cantidad de posts. Acciones: **Usar en un post**, **Modificar** (abre la pantalla de creación; al guardar se crea una versión nueva), **Hacer pública** (en las privadas propias) y **Dejar de tener**.
- **Perfil:** avatar, nombre visible, @usuario, bio, fecha de alta, seguidores y seguidos, y Seguir. Pestañas Posts / Respuestas / Estilos / Me gusta, con aire entre ellas y la tarjeta del nombre. El fondo es el del post centrado.
- **Nuevo post:** **una cosa es postear y otra crear un estilo.** Se publica en dos pasos:
  1. **Elegir el estilo:** al tocar "+" se elige entre los estilos que el usuario puede usar y, para cada uno, entre sus versiones visibles; si la versión es privada, se avisa que al publicar pasa a ser pública. Arriba se ve tu post con ese estilo ("Tocá acá para escribir…", o lo que ya hayas escrito); tocarlo lleva al paso 2. Si se elige **"Nuevo"**, se va a la **pantalla de creación de estilo**, donde además se puede escribir texto en el post y agregarle fotos y videos para ver cómo queda. Al guardar se pide el nombre del estilo (prellenado "Mi estilo N"), se crea el estilo con su versión 1 (privada) y la aplicación vuelve al paso 2 con ese estilo elegido: todo el texto y los elementos de la galería que se pusieron para probar pasan al post. Al cancelar se vuelve al paso 1, también con lo escrito. Al lado de las versiones del estilo elegido hay un **"+"**: lleva a la pantalla de creación con ese estilo y esa versión, para modificarla; al guardar se pide el nombre de la versión (opcional), se crea una versión nueva de ese estilo (privada) y se vuelve al paso 2 con ella elegida y con lo escrito. En la pantalla de creación también se puede elegir otro estilo y otra versión (Estilos → Mis estilos).
  2. **Escribir:** tu post con el teclado. Abajo, una barra con solo dos cosas: la **tipografía** (una fila: primero las del estilo, Base y sus estilos de texto, y después las fuentes guardadas del usuario; con texto elegido se le aplica, sin elegir, lo próximo que se escriba sale con ella) y, debajo, **"Agregar fotos o videos"** (la galería va después del párrafo donde está el cursor). Nada más: no hay pestañas, ni botón "Listo", ni se puede modificar el estilo. Una fuente guardada se aplica al fragmento (`f`): el estilo y su versión no cambian. Arriba, **Publicar** publica directamente y la flecha de Atrás vuelve al paso 1 sin perder lo escrito.
  - Al publicar, el post usa la versión elegida (si era privada, pasa a ser pública).
- **Atrás nunca vuelve a un formulario ya completado.** Los formularios (Nuevo post, la pantalla de creación, guardar un estilo) no quedan en el historial: al publicar, guardar o cancelar, se reemplazan por la pantalla a la que se llega. Después de publicar un post nuevo se ve ese post (su pantalla de respuestas), y Atrás lleva a donde estaba el usuario antes de tocar "+". Después de responder se sigue en la misma pantalla de respuestas. Después de guardar una versión desde Mis estilos, se vuelve a Mis estilos. Cada paso de Nuevo post tiene su lugar en el historial: Atrás desde escribir vuelve a elegir el estilo (con lo escrito). Después de crear un estilo mientras se postea se vuelve a escribir, y Atrás desde ahí vuelve a elegir el estilo, no a la pantalla de creación. Vale igual para el botón Atrás de la aplicación y para el gesto o el botón Atrás del sistema.
- **Transiciones entre vistas:** cada cambio de vista se anima según para dónde se va (sin depender de hover, principio 7, y sin animación con "reducir movimiento" activado).
  - **Avanzar o volver:** la vista nueva entra de costado (desde la derecha al avanzar, desde la izquierda al volver) mientras la vieja sale para el otro lado, con un leve desenfoque. Entre las secciones de la barra de abajo (Inicio, Mis estilos, Perfil) y entre las pestañas ("Para vos / Siguiendo", las del perfil) se desliza hacia el lado de la elegida.
  - **Abrir o cerrar algo que se apila** (Nuevo post, la pantalla de creación, responder): la vista nueva sube desde abajo mientras la de atrás se achica y se oscurece; al cerrarla, baja.
  - **Lo que está en las dos vistas no se va y vuelve:** las barras de vidrio, el Fondo de la pantalla (se funde de uno al otro, como al recorrer la feed), tu post mientras se publica (de elegir el estilo a escribir y a la pantalla de creación) y el panel de abajo, que pasa de la elección de estilo a la barra para escribir.
  - **El post que se toca para ver sus respuestas** viaja desde su lugar en la feed hasta arriba de sus respuestas (y de vuelta al volver), y se ve enseguida mientras cargan las respuestas.
  - Las hojas suben desde abajo con un rebote apenas, y los avisos aparecen desde arriba.
  - **La vista nueva entra con su contenido:** la transición espera (un momento corto, como máximo un tercio de segundo) a que la vista tenga lo que va a mostrar, así no entra vacía. Lo que igual llega después entra con un fundido, nunca de golpe.
- **Post borrado** (en la feed, entre las respuestas o en un perfil): no muestra nada del post, ni su Fondo, ni lo de Alrededor, ni su encabezado o su pie. Solo un mensaje de que fue borrado, en la fuente y con los colores de la aplicación; mientras está al centro, la pantalla tiene el fondo neutro de la aplicación. Sus respuestas se siguen viendo.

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
| | `nameFont` | `base` o una de las 13 familias: tipografía del nombre visible en el encabezado del post (por defecto `base`: la del texto Base) |
| Elementos | `layers` | lista de elementos (figuras, texturas, textos e imágenes) con su ubicación (ver abajo) |
| Galería | `galShape` | rect / circle / tri / diamond / pent / hex / star / heart (por defecto rect) |
| | `galRadius` | 0–40 (px; solo en rect; por defecto 12) |
| | `galRatio` | orig / 1:1 / 4:5 / 3:4 / 2:3 / 9:16 / 3:2 / 16:9 (por defecto orig) |
| | `galFit` | cover / contain (por defecto cover) |
| | `galWide` | boolean: `true` al ras, `false` con margen (por defecto) |
| | `galDots` | dots / count / none (por defecto dots) |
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

**Elementos** (`layers`, lista sin límite, nunca vacía, ordenada por ubicación —Fondo, Alrededor, Post— y, dentro de cada una, de atrás hacia adelante, con cada elemento seguido de lo que tiene dentro):
| Clave | Tipo / rango |
|---|---|
| `id` | `e` + número de hasta 6 cifras (`e1`, `e2`…), único. `clean()` le asigna uno nuevo al que no tiene o lo repite |
| `in` | opcional: id del elemento que lo contiene (de cualquier tipo). Solo puede apuntar a un elemento que exista, sin ciclos y con hasta 3 niveles; si no, `clean()` lo quita y el elemento queda de primer nivel |
| `kind` | fig (figura) / tex / text / image / group |
| `space` | feed (Fondo) / around (Alrededor) / post (Dentro del post). En los que están dentro de otro elemento, `clean()` lo iguala al del contenedor de primer nivel |
| `front` | solo en `around` de primer nivel: `true` si va delante del post (si falta, va detrás). Los que están dentro de otro elemento no lo tienen: lo heredan |
| `shape` | rect / circle / tri / diamond / pent / hex / star / heart |
| `x`, `y` | centro: 0–1 en `post`, en `feed` y dentro de otro elemento; −1–2 en `around` de primer nivel y dentro de un grupo. Fracciones del post, de la pantalla (en `feed`) o de la caja del elemento que lo contiene |
| `w`, `h` | 0.02–3: ancho y alto de la forma, en fracciones de la misma referencia (con `keep`, `h` es una fracción del **ancho** de la referencia) |
| `keep` | opcional: `true` si mantiene su forma (su alto no sigue al alto de la referencia; ver "Mantener la forma"). Si falta, se estira con su referencia |
| `soft` | 0–1: distancia de transición hacia afuera de la forma |
| `color` | hex (en texturas, el color del patrón) |
| `tex` | solo texturas: dots / grid / stripes / checker / lines / scan / grain |
| `alpha` | solo texturas: 0.02–0.8, intensidad |
| `scale` | solo texturas: 6–60 (px; pendiente decidir si pasa a ser proporcional) |
| `text` | solo campos de texto: texto plano, hasta 200 caracteres (sin caracteres de control salvo el salto de línea) |
| `ts` | campos de texto y grupos: `base` o id de un estilo de texto (si no existe, se ve como Base) |
| `align` | solo campos de texto: left / center / right |
| `src` | solo imágenes: id de imagen `a` + número (`a1`…) |
| `fit` | solo imágenes: cover / contain |
| `anims` | opcional: lista de hasta 4 animaciones (ver abajo). Si está vacía, no se guarda |
| `inh` | opcional: lista de propiedades que toma del grupo más cercano que lo contiene: `color`, `shape`, `soft`, `ts`, solo las que valen para su tipo (fig y tex: color, shape, soft; image: shape, soft; text: ts; group: las cuatro). `clean()` copia en esas claves el valor del grupo (así el renderer siempre ve valores concretos) y quita `inh` si no hay grupo |

**Animaciones** (`anims` de cada elemento; las fijas de Fondo y Alrededor no se guardan):
| Clave | Tipo / rango |
|---|---|
| `fx` | float / sway / orbit / pulse / stretch / rock / spin / blink / rainbow |
| `by` | time / scroll / both |
| `amt` | 0–1: intensidad (no se usa en spin ni rainbow) |
| `per` | 0.5–20 (s): duración de un ciclo, con `time` o `both` |
| `cyc` | 0.1–4: ciclos mientras el post cruza la pantalla, con `scroll` o `both` |

En los campos de texto, `shape` es siempre `rect` y `soft` es 0. El tamaño de letra viene del estilo de texto (px), no de la caja. Los grupos tienen `color`, `shape`, `soft` y `ts` solo para que los hereden los de adentro: el grupo en sí no se dibuja.

**Formas** (todas dentro de la caja 0–1 del elemento, estiradas a su ancho y alto): `tri` = (0.5, 0), (1, 1), (0, 1); `diamond` = (0.5, 0), (1, 0.5), (0.5, 1), (0, 0.5); `hex` = (0.5, 0), (1, 0.25), (1, 0.75), (0.5, 1), (0, 0.75), (0, 0.25); `pent` = pentágono regular con una punta arriba, ajustado a la caja; `star` = estrella de 5 puntas con radio interior 0.45 del exterior, una punta arriba, ajustada a la caja; `heart` = la curva `x = 16 sen³t`, `y = −(13 cos t − 5 cos 2t − 2 cos 3t − cos 4t)` con 44 puntos, ajustada a la caja.

**Imágenes** (aparte del estilo): un post guarda `{ text, style, images, gallery }`, donde `images` es un mapa `id → imagen`. En el prototipo cada imagen es un data URL (`data:image/png|jpeg|webp|gif;base64,…`, validado con una expresión estricta, menos de 4 MB); en el producto real serán archivos subidos al servidor y el estilo seguirá guardando solo el id. Solo se guardan las imágenes que algún elemento usa.

**Galería** (`gallery`, aparte del estilo, porque es contenido; se limpia con `cleanGallery(gallery, text)`): `null` o un objeto `{ at, items }`.
| Clave | Tipo / rango |
|---|---|
| `at` | entero: cuántos párrafos del texto van antes de la galería (0 = arriba del texto). Se acota a la cantidad de párrafos (saltos de línea + 1) |
| `items` | lista de 1 a 16 (las que sobran se descartan; si queda vacía, `gallery` pasa a `null`) |
| `items[].id` | `m` + número de hasta 6 cifras (`m1`…), único; los repetidos o mal formados se descartan |
| `items[].type` | image / video |
| `items[].ar` | 0.2–5: proporción ancho / alto del archivo (se usa para "Original" y para reservar la caja antes de que cargue) |
| `items[].dur` | solo videos: 0–60 (s) |

Los archivos van aparte, por id. En el prototipo se guardan en **IndexedDB** (16 fotos y videos no entran en `localStorage`); en el producto real serán archivos subidos al servidor y el post seguirá guardando solo los ids. Si falta un archivo, ese lugar de la galería se ve como un recuadro gris con un ícono de imagen rota.

Render de referencia de Post y Alrededor, todo en % de la referencia (post, o caja del elemento contenedor) y centrado en `(x, y)`:
- **Rectángulo:** caja de `(w + 2·soft) × (h + 2·soft)`; con transición, una máscara que se desvanece en `soft` por cada lado.
- **Círculo/óvalo:** con `f = 1 + soft / ((w + h) / 4)`, caja de `(w·f) × (h·f)`; la figura usa un degradado radial elíptico sólido hasta `1/f`, y la textura una máscara radial igual.
- **Las demás formas:** caja de `(w + 2·soft) × (h + 2·soft)`. Sin transición, se recortan con el polígono. Con transición, una máscara: el polígono con un trazo de `soft` de grosor (esquinas redondeadas) desenfocado con un desvío de `soft / 4`, así queda sólido dentro de la forma y se desvanece hacia afuera.
- **Lo que está dentro de otro elemento** se pinta en una caja de `w × h` en el lugar del núcleo del contenedor, recortada con su forma (rectángulo, elipse o polígono) o, en un campo de texto, con la máscara de sus letras, justo encima del contenedor.

Migración en `clean()`: los estilos viejos con `bg` (→ Post), `feedBg` (→ Fondo), `bg1`/`bg2`/degradado y textura global (`tex`, `texColor`, `texAlpha`, `texScale`) se convierten a `layers`. Las texturas viejas sin forma pasan a ser un rectángulo que cubre todo. Los elementos con `kind: "color"` (o sin `kind`) pasan a `kind: "fig"`. Los elementos sin `id` reciben uno.

**Texto** (`text`): lista de fragmentos `{ t, s, f? }`, hasta 600 caracteres en total. `s` es `base` o un `id` de `textStyles`; si el id no existe, el fragmento se ve como Base. `f` (opcional) es el id de una fuente del catálogo (letras, números, `_` o `-`, hasta 40): el fragmento usa esa tipografía en lugar de la de su estilo de texto (el resto del estilo de texto se conserva); el servidor quita las que no existen. Se limpia con `cleanRuns()`: quita caracteres de control, descarta `f` mal formados y une fragmentos contiguos con el mismo estilo y la misma fuente.

Toda clave nueva debe agregarse acá, en `clean()` y en sus valores por defecto al mismo tiempo. El objeto de estilo lleva un campo `version` para poder migrar estilos viejos. Toda clave nueva de posición sigue el principio 6 (fracciones del post, de la pantalla o del elemento contenedor).

Referencia visual (prototipo): https://claude.ai/artifact/2H9nkvHuCUwXJSqq64x4wB (versión con galería; la anterior, sin galería: https://claude.ai/artifact/423i3y1neHxbvKByKATeUT)

Los posts de ejemplo del prototipo (Lucía, Martina, Rami, Sofía, Ámbar y Tomás) son de muestra y sirven de referencia de qué se puede armar: cada uno usa formas, elementos dentro de otros, letras rellenas, grupos con herencia y animaciones de los tres tipos. Implementación: las letras de un campo de texto se miden con el post ya puesto en pantalla, y se vuelven a medir cuando cargan las tipografías.

## Modelo de dominio
Las entidades de la red social y cómo se relacionan. `DatosDeEstilo` es el objeto del "Modelo de estilo (v0)" (con `textStyles` y `layers`); `Fragmento`, `Galeria` e `ItemDeGaleria` son `text` y `gallery` del post.

```mermaid
classDiagram
  class Usuario {
    +id
    +nombreDeUsuario
    +nombreVisible
    +avatar
    +bio
    +creadoEn
  }
  class Seguimiento {
    +fecha
  }
  class Post {
    +id
    +publicadoEn
    +borradoEn
  }
  class MeGusta {
    +fecha
  }
  class Feed {
    +actualizadoEn
  }
  class EstiloGuardado {
    +guardadoEn
  }
  class Estilo {
    +id
    +nombre
    +creadoEn
  }
  class VersionDeEstilo {
    +numero
    +nombre
    +creadaEn
    +publica
    +publicadaEn
  }
  class DatosDeEstilo {
    +version
    +textoBase
    +acento
    +marco
    +estiloDeGaleria
  }
  class EstiloDeTexto {
    +id
    +nombre
    +escala
    +color
    +efecto
  }
  class Tipografia {
    +id
    +nombre
    +familia
  }
  class Elemento {
    +id
    +tipo
    +ubicacion
    +x, y, w, h
    +forma
    +transicion
  }
  class Animacion {
    +efecto
    +enFuncionDe
    +intensidad
    +duracion
    +ciclos
  }
  class Fragmento {
    +t
    +f
  }
  class Galeria {
    +lugar
  }
  class ItemDeGaleria {
    +orden
  }
  class Archivo {
    +id
    +tipo
    +url
    +ancho, alto
    +duracion
  }

  %% Social
  Usuario "1" *-- "0..*" Post : publica
  Usuario "1" *-- "1" Feed : ve
  Seguimiento "0..*" --> "1" Usuario : seguidor
  Seguimiento "0..*" --> "1" Usuario : seguido
  Post "0..*" --> "0..1" Post : respondeA
  Post "0..*" --> "0..1" Post : cita
  Post "1" *-- "0..*" MeGusta : recibe
  MeGusta "0..*" --> "1" Usuario : dadoPor
  Feed "0..*" o-- "0..*" Post : muestra

  %% Estilos
  Usuario "0..*" --> "0..*" Tipografia : fuentesGuardadas
  EstiloGuardado "0..*" --> "1" Usuario : usuario
  EstiloGuardado "0..*" --> "1" Estilo : estilo
  Estilo "0..*" --> "1" Usuario : autorOriginal
  Estilo "1" *-- "1..*" VersionDeEstilo : versiones
  VersionDeEstilo "0..*" --> "1" Usuario : autor
  VersionDeEstilo "0..*" --> "0..1" VersionDeEstilo : basadaEn
  VersionDeEstilo "1" *-- "1" DatosDeEstilo : datos
  Post "0..*" --> "1" VersionDeEstilo : usa
  DatosDeEstilo "0..*" --> "1" Tipografia : base
  DatosDeEstilo "0..*" --> "0..1" Tipografia : nombre (vacia es Base)
  DatosDeEstilo "1" *-- "0..*" EstiloDeTexto : extras
  EstiloDeTexto "0..*" --> "0..1" Tipografia : vacia es Base
  DatosDeEstilo "1" *-- "1..*" Elemento : elementos
  Elemento "0..1" o-- "0..*" Elemento : dentro de
  Elemento "1" *-- "0..4" Animacion
  Elemento "0..*" --> "0..1" Archivo : imagen deco

  %% Contenido
  Post "1" *-- "1..*" Fragmento : texto
  Fragmento "0..*" --> "0..1" EstiloDeTexto : vacio es Base
  Fragmento "0..*" --> "0..1" Tipografia : fuente propia
  Post "1" *-- "0..1" Galeria
  Galeria "1" *-- "1..16" ItemDeGaleria
  ItemDeGaleria "0..*" --> "1" Archivo
```

- **Estilos con versiones:** un `Estilo` es un conjunto de versiones (`VersionDeEstilo`, numeradas desde 1 dentro del estilo), cada una con sus `DatosDeEstilo`. **Una versión no se puede modificar nunca.** Una versión puede tener un **nombre propio** (opcional).
- **Modificar un estilo es crear una versión:** cualquier usuario que tenga un estilo puede modificarlo, y al guardar se crea una versión nueva **del mismo estilo**, con el número siguiente, con ese usuario como **autor** (`VersionDeEstilo.autor`) y con `basadaEn` apuntando a la versión de la que partió. Los posts que usaron otras versiones no cambian. **Toda modificación de un estilo crea una versión nueva**, y un estilo solo se modifica en la **pantalla de creación**: abierta desde Mis estilos (Modificar) o, al postear, desde "Nuevo" o el "+" de las versiones; ahí se elige qué estilo y qué versión se modifica (Estilos → Mis estilos), y al guardar se crea la versión. El paso de escribir un post no modifica ningún estilo. Ninguna otra pantalla cambia un estilo.
- **Autor original:** `Estilo.autorOriginal` es quien creó el estilo, el autor de su versión 1. Cada versión registra además su propio autor.
- **Versiones privadas y públicas:** una versión nueva es **privada** (solo su autor la ve y la usa) hasta que su autor la hace **pública**, de una de dos formas: publicando un post con esa versión (al publicarlo, la versión pasa a pública) o marcándola como pública desde un menú. **Una versión pública nunca vuelve a ser privada**, aunque se borren los posts que la usan.
- **Ver versiones:** cualquier usuario puede ver las versiones públicas de un estilo y, además, las privadas de las que es autor.
- **Posts y versiones:** al publicar, el usuario elige qué versión de qué estilo usa, entre las que puede ver. Cada post usa una versión concreta (`Post.usa`), y cada versión sabe qué posts la usan.
- **Tener un estilo:** `EstiloGuardado` une usuarios y estilos, con la fecha. Un estilo puede estar guardado por muchos usuarios y un usuario puede tener muchos estilos. Copiar el estilo del post de otro usuario es guardar ese mismo estilo: no se crea uno nuevo, así que el autor original queda registrado. Quien crea un estilo lo tiene guardado desde el principio.
- **Nadie elimina un estilo:** un usuario solo puede dejar de tenerlo (se borra su `EstiloGuardado`). El estilo y sus versiones siguen existiendo, porque hay posts que las usan; esto vale también para el autor.
- **Métricas:** cuántos usuarios tienen guardado un estilo (la cantidad de sus `EstiloGuardado`) y qué posts usa cada versión (`VersionDeEstilo` → posts).
- **Tipografías:** catálogo global de fuentes (hoy, las 13 familias); no pertenecen a ningún estilo, así que cualquier estilo puede usar cualquiera. Un estilo usa varias: la del texto Base, la del nombre (vacía = "Como Base") y las de sus estilos de texto extra (vacía = "Como Base"). Además, cada usuario tiene sus **fuentes guardadas** (`Usuario.fuentesGuardadas`), aparte de las que usan sus estilos, y puede usar cualquiera en cualquier estilo. Al escribir un post también puede aplicar sus fuentes guardadas a partes del texto: queda en el fragmento (`f`), no en el estilo. Un usuario puede agregar fuentes nuevas, además de las del catálogo inicial. Las fuentes no tienen versiones, autor ni historial (no se registra quién agregó cada una): guardarlas o dejar de tenerlas solo cambia esa lista.
- **Respuestas:** no hay comentarios aparte. Una respuesta es un `Post` con `respondeA` apuntando al post que responde, y tiene todo lo que tiene cualquier post (estilo, texto, elementos, galería, me gusta y sus propias respuestas). Se puede responder a una respuesta, sin límite de profundidad. Un post que no responde a nada tiene `respondeA` vacío. `respondeA` no puede formar ciclos (un post solo puede responder a uno publicado antes). Las respuestas **no aparecen en la feed**: se ven solo debajo del post que responden, al tocar un botón en ese post.
- **Citas:** un post puede citar a otro (`Post.cita`, 0..1). Solo puede citar a un post publicado antes, que no esté borrado al citarlo, y nunca a sí mismo (así no hay ciclos). Cualquier post puede citar y ser citado, también las respuestas (hoy la interfaz solo cita desde un post nuevo, no desde una respuesta). Si el citado se borra después, la cita se conserva y muestra que fue borrado. La cantidad de citas de un post es la de posts no borrados que lo citan. Al servir un post que cita, el servidor manda también el post citado (con su versión de estilo, su texto y su galería) y, si el citado cita a otro, solo el @usuario de ese otro.
- **Borrar posts:** un post se puede borrar. Sus datos se conservan todos (texto, versión de estilo, galería, me gusta): solo queda **marcado como borrado** (`Post.borradoEn`) y, en lugar de su contenido, se muestra un mensaje que dice que fue borrado. No se muestra nada más del post: ni su Fondo ni lo de Alrededor. Sus respuestas no se eliminan y siguen apuntando a él.
- **Adjuntos y decoración:** las fotos y videos adjuntos son contenido del post (`Galeria`, hasta 16, imágenes y videos mezclados); las imágenes de decoración son elementos del estilo. Las dos apuntan a un `Archivo` (imagen o video subido), que se comparte por id.
- **Me gusta:** clase propia con fecha; único por usuario + post. Así el post sabe quiénes le dieron me gusta y cuándo.
- **Seguimiento:** clase propia con fecha; único por seguidor + seguido, y nadie se sigue a sí mismo.
- **Feed:** una por usuario, la lista ordenada de posts que se le van a mostrar (sin respuestas). Los posts siguen siendo de sus autores (agregación, no composición).
- **Pendiente de decidir (no implementar hasta que esté definido acá):**
  - El algoritmo que arma la feed.

## Tecnología
- **Arquitectura:** un monolito con cliente pesado. El cliente (React + Vite, el editor y la feed) hace el render y la edición; el servidor guarda, valida y sirve los datos.
- **Backend:** NestJS con TypeScript.
- **Base de datos:** PostgreSQL, con **Prisma** como ORM.
- **Validación compartida:** el servidor usa el mismo código del modelo que el cliente (`src/model/`: `clean()`, `cleanRuns()`, `cleanGallery()`) y valida todo estilo, texto y galería antes de guardarlo (principio 2). Nunca confía en lo que manda el cliente. Ese código no puede depender del navegador.
- **Organización del repo:** monorepo con workspaces. `apps/web` es el cliente (React + Vite), `apps/api` el servidor (NestJS + Prisma) y `packages/model` el modelo compartido (`@soulnet/model`: `clean()`, formas, listas cerradas…), que importan los dos. `packages/model` no depende del navegador ni de React. Sigue siendo un monolito: el backend es una sola aplicación desplegada.
- **Archivos subidos** (imágenes, videos y fuentes): almacenamiento de objetos compatible con S3. En desarrollo, **MinIO** (corre local con Docker). El código usa solo la API de S3, así que pasar a producción es cambiar la configuración. El cliente sube directo al almacenamiento con una URL firmada que le da el servidor (los archivos no pasan por NestJS); la base guarda solo el id y los metadatos de cada `Archivo`.
- **Pendiente de decidir:** el proveedor de almacenamiento en producción (S3, Cloudflare R2 u otro compatible con S3).

## Estado
- **Hecho (prototipo):** posts de texto con todo el modelo v0, presets, paletas, contraste, deshacer/rehacer, Sorpréndeme (en Estilos). Grupos con herencia de propiedades. Animaciones por elemento con efectos predefinidos, en función del tiempo, del scroll o de los dos, además de las fijas de Fondo y Alrededor. Editor rediseñado mobile first. Estilos de texto con nombre aplicables a partes del texto. Elementos (figuras, texturas, textos e imágenes) con posición y tamaño proporcionales, ocho formas y ubicación por elemento: Fondo (de la pantalla, se transforma al deslizar), Alrededor (sigue al post, por fuera) y Dentro (del post o de otro elemento, que lo recorta con su forma o con sus letras, hasta 3 niveles).
- **Hecho en el prototipo, falta en el repo:** galería de fotos y videos del post (sección "Galería" y `gallery` en el modelo). El prototipo trae además un post de ejemplo con galería (Sofía, entre sus dos párrafos).
- **Definido, sin implementar:** citas de posts y "Ver más" en los posts largos (ver "Citar un post" y "Posts largos" en "Interfaz de la aplicación"). Modelo de dominio (usuarios, estilos con versiones y autor original, posts y respuestas, me gusta, seguimientos y feed). Ver "Modelo de dominio". Tipografía del nombre (`nameFont`).
- **En diseño:** la interfaz de la aplicación (ver "Interfaz de la aplicación (borrador)").
- **Siguiente objetivo:** interacción, es decir botones que disparan eventos visuales. Va a seguir el mismo principio: acciones declarativas de una lista cerrada, sin código de usuario. La posición de los botones dentro del post sigue el principio 6. Esperar la especificación en este archivo antes de implementarla.
- **Más adelante:** ver la galería en pantalla completa al tocarla, texto alternativo (descripción) por foto o video, recortar videos al subirlos, editor de animaciones libre (elegir cualquier propiedad y armar su curva), subir imágenes al servidor (hoy se guardan en el navegador), stickers/decoraciones, animaciones ambientales, contraste que considere texturas y degradados completos, girar formas.

## Cómo trabajar en este repo
- Antes de implementar algo de personalización, releé "Principios" y "Modelo de estilo".
- Escribí tests para `clean()` y `cleanRuns()`: `layers` vacía o inválida, `space` inválido, posiciones fuera de rango según la ubicación, que la lista quede ordenada por ubicación y con cada figura seguida de lo que tiene dentro, migración de `bg`/`feedBg`/`bg1`/`bg2`, de la textura global y de `kind: "color"`, formas inválidas, ids faltantes, repetidos o mal formados, `in` que apunta a algo que no existe, `in` que apunta a sí mismo, ciclos de `in`, más de 3 niveles, que lo de adentro herede `space` y pierda `front`, posiciones de lo de adentro fuera de 0–1, `inh` con propiedades que no valen para el tipo o sin grupo arriba, que lo heredado copie el valor del grupo más cercano (también a través de otros contenedores y de grupos anidados), posiciones dentro de un grupo de −1 a 2, `anims` que no es lista, con más de 4, con `fx` o `by` inválidos o con números fuera de rango, texturas con patrón inválido, textos con caracteres de control o de más de 200 caracteres, `ts` y `src` inválidos, imágenes con data URL inválido o demasiado grande, entradas inválidas, fuera de rango, claves extra, colores mal formados, posiciones fuera de 0–1, muchos estilos de texto, ids repetidos, nombres con caracteres de control y texto de más de 600 caracteres. Para `cleanGallery()`: `gallery` que no es objeto, `items` que no es lista, vacía o con más de 16, ids mal formados o repetidos, `type` inválido, `ar` y `dur` fuera de rango, `dur` en imágenes, `at` negativo, no entero o mayor que la cantidad de párrafos. Para el estilo: `galShape`, `galRatio`, `galFit` y `galDots` inválidos, `galRadius` fuera de rango y `galWide` que no es boolean.
- Para las citas (servidor): citar un post que no existe, que está borrado, que se publicó después o a sí mismo; que la cantidad de citas no cuente los posts borrados.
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
- 2026-11-28 — El elemento "Color" pasa a llamarse **Figura** (`kind: "fig"`; `"color"` se migra). Nuevas formas para figuras, texturas e imágenes: triángulo, rombo, pentágono, hexágono, estrella y corazón (además de rectángulo y círculo), elegidas desde una fila de formas; en el Fondo, cualquier forma se transforma en otra al deslizar. La ubicación pasa a ser **Fondo / Alrededor / Dentro**: "Dentro" puede ser del post o de una figura de cualquier ubicación, cuyos bordes recortan lo de adentro. Lo de adentro hereda la ubicación y la capa de la figura, tiene su propio orden dentro de ella, se posiciona en fracciones de su caja y la acompaña al moverse; hasta 3 niveles. Los elementos tienen `id` y, si están dentro de una figura, `in`. Al eliminar una figura, lo de adentro se conserva.
- 2026-11-28 — Cualquier elemento puede ser contenedor, no solo las figuras: también texturas, imágenes y campos de texto. Texturas e imágenes recortan lo de adentro con su forma; en un campo de texto, lo de adentro solo se ve dentro de sus letras (rellena el texto con figuras, texturas o imágenes). `in` puede apuntar a un elemento de cualquier tipo.
- 2026-11-28 — Se quita la pestaña Azar: "Sorpréndeme" pasa a ser una subherramienta de Estilos. En su lugar, nueva pestaña **Animaciones**: cada elemento puede tener hasta 4 animaciones (`anims`) armadas con opciones predefinidas: qué cambia (Flotar, Vaivén, Órbita, Latir, Estirar, Balanceo, Girar, Parpadear, Arcoíris) y en función de qué (tiempo, scroll o los dos). Los elementos de Fondo (transformarse en los del post siguiente) y de Alrededor (desvanecerse) tienen una animación fija que no se puede quitar, porque tienen que desaparecer al pasar al siguiente post. El editor de animaciones libre queda para más adelante.
- 2026-11-28 — Nuevo elemento **Grupo**: no se ve ni recorta; junta elementos que heredan su ubicación, capa, caja y animaciones, y que pueden tomar su color, forma, transición y estilo de texto eligiendo "Del grupo" en cada control (`inh`), o tener los suyos. Al meter algo en un grupo conserva su lugar; lo nuevo creado dentro toma el color o el estilo de texto del grupo. Eliminar un grupo lo desagrupa.
- 2026-11-28 — La fila de elementos se pliega: lo que está dentro de un grupo u otro contenedor solo aparece (a su derecha) al elegir ese contenedor o algo de adentro, y cada contenedor muestra cuántos elementos tiene. Nuevo botón "Mostrar solo" junto al contenedor elegido: atenúa temporalmente todo lo demás, incluido el post, y deja visible solo ese contenedor y lo de adentro.
- 2026-11-28 — "Mostrar solo" pasa de la fila de elementos a la fila de subherramientas, como primera opción.
- 2026-11-28 — Los posts de ejemplo se rediseñan con las herramientas nuevas y se suma un cuarto (Sofía, Y2K).
- 2026-11-28 — Nuevo post de ejemplo con estética dreamcore (Ámbar).
- 2026-11-28 — Nuevo post de ejemplo con estética Frutiger Aero (Tomás).
- 2026-11-28 — Estilos completos: se agregan Dreamcore y Frutiger Aero, y Terminal, Diario, Brutal e Y2K pasan a ser las versiones rediseñadas de los posts de ejemplo. Al aplicar un estilo completo se agregan los estilos de texto que usan sus campos de texto (sin tocar los existentes).
- 2026-11-28 — Enfoque en la feed: los posts que se alejan del centro de la pantalla se desvanecen (hasta 25%), y el centrado se ve entero.
- 2026-11-28 — Más espacio al final de la feed (un 40% de pantalla extra) para apreciar mejor el último post.
- 2026-11-29 — Nueva **galería** de fotos y videos adjuntos (contenido, aparte de las imágenes de decoración): hasta 16 por post, en un bloque que se navega deslizando de costado y que va en el flujo del texto (arriba, abajo o entre párrafos, a elección del usuario; el post se alarga para que entre). Videos en bucle y sin sonido mientras el post está centrado, con botón de sonido. Estilo propio en el modelo (`galShape`, `galRadius`, `galRatio`, `galFit`, `galWide`, `galDots`) y contenido aparte (`gallery`). Nueva pestaña Galería y botón "Galería acá" sobre el teclado.
- 2026-11-29 — La galería se agrega al prototipo (nuevo enlace de referencia visual). Sofía, el post de ejemplo Y2K, muestra una galería de tres imágenes entre sus dos párrafos.
- 2026-11-29 — Nuevo **modelo de dominio** (sección "Modelo de dominio", con diagrama de clases): cada usuario tiene una biblioteca de estilos y elige uno al publicar; el post guarda una copia del estilo; cada estilo registra su autor original y de qué post se copió. Las tipografías son un catálogo global de fuentes. No hay comentarios aparte: una respuesta es un post que apunta al que responde, con todo lo que tiene un post, y se puede responder a respuestas sin límite. Me gusta y seguimientos son clases propias con fecha; cada usuario tiene una feed con los posts que se le van a mostrar.
- 2026-11-29 — **Estilos con versiones** (reemplaza la copia del estilo en el post): modificar un estilo crea una versión nueva y cada post usa una versión concreta, así los posts viejos no cambian y se sabe qué posts usa cada versión. Las versiones nuevas del autor son privadas hasta que las publica (con un post o desde un menú); los demás ven solo las públicas. Un estilo puede estar guardado por muchos usuarios (`EstiloGuardado`): copiar el estilo de un post es guardarlo, no crear otro. Nadie elimina un estilo, solo deja de tenerlo. Las respuestas no aparecen en la feed: se ven debajo del post que responden, con un botón. El algoritmo de la feed queda pendiente.
- 2026-11-29 — Versiones con autor y nombre: cada versión registra su autor y puede tener un nombre propio. Cualquier usuario que tenga un estilo puede modificarlo, y eso crea una versión nueva del mismo estilo (`basadaEn` apunta a la versión de la que partió), privada para su autor hasta que la hace pública. Una versión pública no vuelve a ser privada. Al publicar, el usuario elige qué versión usa. Los posts se pueden borrar: quedan marcados como borrados y sus respuestas siguen apuntando a ellos.
- 2026-11-29 — Un post borrado conserva todos sus datos (también sus me gusta); solo se muestra un mensaje de que fue borrado. Cada usuario tiene fuentes guardadas, aparte de las que usan sus estilos; las fuentes no tienen versiones.
- 2026-11-29 — Los usuarios pueden agregar fuentes nuevas además de las del catálogo inicial, sin que se registre quién las agregó.
- 2026-11-29 — Tecnología: monolito con cliente pesado; backend en NestJS con TypeScript y base de datos PostgreSQL. El servidor reutiliza el código del modelo (`clean()` y compañía) para validar todo antes de guardarlo.
- 2026-11-29 — ORM: Prisma.
- 2026-11-29 — Monorepo con workspaces (`apps/web`, `apps/api`, `packages/model`) para compartir el modelo entre cliente y servidor. Archivos subidos en almacenamiento compatible con S3, con MinIO en desarrollo y subida directa con URL firmada; el proveedor de producción queda pendiente.
- 2026-11-30 — Nueva sección **Interfaz de la aplicación (borrador)**, con referencia visual: barras de vidrio oscuro que no compiten con los posts, barra inferior con Inicio, Mis estilos y Perfil y el "+" aparte (sin sección para explorar), pie del post con Respuestas, Me gusta, Estilo y Compartir (solo el enlace), hoja de Estilo, Mis estilos, Perfil y Nuevo post. Las respuestas se recorren como una feed: cambian el Fondo y lo de Alrededor, con más espacio entre posts y más sangría en las respuestas a respuestas.
- 2026-11-30 — Toda modificación de un estilo crea una versión nueva y siempre se hace en la pantalla de creación, se esté por publicar o no.
- 2026-11-30 — Nueva clave `nameFont`: el nombre visible del post tiene su propia tipografía (por defecto, la del texto Base). Todo lo que no pertenece al post va en la fuente de la aplicación (Inter).
- 2026-11-30 — Un post borrado no muestra nada del post (ni Fondo ni Alrededor), solo el mensaje de que fue borrado. Si se modifica un estilo mientras se escribe un post, al guardar la versión nueva se vuelve al post con esa versión elegida.
- 2026-11-30 — Espacio entre posts calculado para que lo de Alrededor no tape a los posts de al lado (64 px más lo que sobresalga). Los botones del pie del post van siempre adelante de todo. En Nuevo post ya no está el botón Modificar: la pantalla de creación permite cambiar el estilo y, si cambió, al publicar se crea una versión nueva que usa el post (reemplaza la vuelta al post después de guardar). Nueva subherramienta Mis estilos en Estilos mientras se escribe un post. Responder abre la pantalla de creación ahí mismo, con la respuesta debajo del post respondido. Atrás nunca vuelve a un formulario ya completado. Eliminar un elemento pasa a ser la última subherramienta de cada elemento, con aviso para deshacer.
- 2026-11-30 — Nuevo post: ya no hay botón "Escribir el post"; tocar la vista previa del post abre la pantalla de creación en modo escritura. Las filas que se deslizan de costado no muestran barra de desplazamiento.
- 2026-11-30 — Postear y crear un estilo se separan: la pantalla para escribir un post (o una respuesta) tiene solo Estilos (Mis estilos y "Nuevo estilo"), Texto y Galería, y no modifica el estilo. Solo "Nuevo" / "Nuevo estilo" llevan a la pantalla de creación, con lo escrito; al terminar se vuelve al post con el estilo nuevo y con lo escrito. Modificar un estilo existente queda solo en Mis estilos. El pie del post en el editor usa los mismos íconos que en la feed. El primer post de Inicio aparece centrado verticalmente. En Mis estilos las barras quedan fijas al deslizar. En el perfil, más aire entre el nombre y las pestañas, y el primer post más cerca.
- 2026-11-30 — Nuevo post en dos pasos, definidos exactamente: 1) elegir estilo y versión ("Nuevo" lleva a la pantalla de creación, donde se puede probar con texto, fotos y videos; al guardar se vuelve a escribir y todo lo probado pasa al post); 2) escribir, con solo la tipografía (primero las del estilo y después las fuentes guardadas) y, debajo, "Agregar fotos o videos"; sin pestañas ni "Listo"; se publica directamente y Atrás vuelve a elegir el estilo con lo escrito. Responder usa los mismos pasos. Los fragmentos del texto pueden tener su propia fuente (`f`), sin cambiar el estilo. Vuelve el espacio entre la cabecera del perfil y el primer post (26 px más lo que sobresalga).
- 2026-11-30 — Se puede modificar una versión concreta de un estilo: en la pantalla de creación, Estilos → Mis estilos elige el estilo y la versión (al guardar se crea una versión nueva de ese estilo y se pide su nombre); en Nuevo post, el "+" junto a las versiones lleva a la pantalla de creación con esa versión. Nueva opción por elemento, **Mantener la forma** (`keep`): su alto va en fracciones del ancho de su referencia, así no se estira si el post se alarga (el ojo de Dreamcore la usa).
- 2026-11-30 — El botón para responder va debajo del post respondido (no fijo abajo de la pantalla) y ya no muestra el estilo con el que se responde.
- 2026-11-30 — Transiciones entre vistas: de costado al avanzar o volver, desde abajo al abrir algo que se apila; las barras, el Fondo y tu post se transforman en su lugar, y el post tocado viaja hasta sus respuestas.
- 2026-12-01 — **Citas de posts:** un post puede citar a otro (`Post.cita`), parecido a Twitter. Nueva acción **Citar** en el pie (entre Respuestas y Me gusta, con la cantidad de citas), que abre Nuevo post en el paso de escribir con la cita al final (se puede quitar con "×"). La cita se ve como un post chiquito al final del contenido: el post citado en miniatura (escalado entero en proporción) con su estilo, su marco y sus animaciones, pero sin lo de Fondo ni lo de Alrededor, sin pie y sin su propia cita; si es muy largo se corta con "…", y tocarla abre el post citado. **Ver más:** en la feed, el perfil y las respuestas, un post con contenido más alto que 1.25 veces su ancho se muestra cortado con "…" y un botón "Ver más" que lo despliega ahí mismo, cite a algo o no (la cita queda siempre a la vista, debajo del corte).
