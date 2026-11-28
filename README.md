# Soulnet

Red social donde cada usuario puede personalizar casi por completo el aspecto (y más adelante la interacción) de sus publicaciones.

Las decisiones de diseño y producto viven en `CLAUDE.md` del proyecto de Claude; acá se registra cada cambio.

Prototipo del editor de posts: https://claude.ai/artifact/423i3y1neHxbvKByKATeUT

## Cómo correrlo
App de React con Vite. Necesita Node 18 o más nuevo.

```
npm install
npm run dev     # editor en http://localhost:5173
npm test        # tests de clean() y cleanRuns()
npm run build   # versión de producción en dist/
```

Estructura:
- `src/model/`: el modelo de datos. `clean.js` (`clean()`, `cleanRuns()`, `cleanAssets()`), listas cerradas, formas (`shapes.js`), el árbol de elementos dentro de otros (`tree.js`), color y contraste, presets, paletas y posts de ejemplo. Sin dependencias del navegador.
- `src/render/`: el renderer. `look.js`: funciones puras de estilo a presentación (post y alrededor, con formas y recortes); `feed.js`: el fondo de la feed y su transformación al deslizar; `anim.js`: las animaciones (efecto en función del tiempo y del scroll); `letters.js`: la máscara de letras de los campos de texto que tienen elementos dentro.
- `src/components/`: el post, los elementos (con lo que tienen dentro) y los puntos y asas para mover y redimensionar.
- `src/editor/`: el panel (pestañas, subherramientas, controles), la edición de texto con estilos y el menú "+".
- `src/App.jsx`: estado del post, historial (deshacer/rehacer), feed y gestos.

Por ahora el post se guarda en el navegador (`localStorage`), igual que en el prototipo.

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
