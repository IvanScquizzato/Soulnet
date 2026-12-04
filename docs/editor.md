# Soulnet — Editor de posts

> Parte de la documentación de diseño de Soulnet. El índice, los principios y las reglas para trabajar están en `CLAUDE.md`, en la raíz del repo.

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
- **Mis estilos** (va primera): una fila con los estilos del usuario y, debajo, las versiones que puede ver del elegido (las privadas, marcadas; las de perfil, con la marca "Perfil": elegir una la carga convertida a post, ver "Convertir entre post y perfil"). Elegir un estilo y una versión la carga en la pantalla de creación para modificarla (se descartan los cambios que hubiera; se puede deshacer). La barra de arriba muestra qué se modifica ("Dreamcore · v1", o "Nuevo estilo"). Al guardar se crea una **versión nueva de ese estilo**, basada en la elegida, y se pide su nombre (opcional); si no se eligió ninguno, se crea un estilo nuevo y se piden su nombre y el de la versión.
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
