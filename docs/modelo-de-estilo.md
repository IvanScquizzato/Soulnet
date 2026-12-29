# Soulnet — Modelo de estilo

> Parte de la documentación de diseño de Soulnet. El índice, los principios y las reglas para trabajar están en `CLAUDE.md`, en la raíz del repo.

## Modelo de estilo (v0)
| Grupo | Clave | Tipo / rango |
|---|---|---|
| Texto | `font` | una fuente: una de las 13 familias o una agregada por un usuario (ver "Fuentes" abajo) |
| | `size` | 12–40 (px) |
| | `bold`, `italic`, `upper` | boolean |
| | `tracking` | −0.05–0.3 (em) |
| | `leading` | 1–2.2 |
| | `align` | left / center / right |
| | `accent` | hex |
| | `textFx` | none / soft / hard / glow / outline / 3d |
| | `nameFont` | `base` o una fuente (ver "Fuentes" abajo): tipografía del nombre visible en el encabezado del post (por defecto `base`: la del texto Base) |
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

**Estilos de perfil** (`type`: `post`, por defecto, o `profile`; ver "Versiones de perfil" en `docs/editor-de-perfil.md`). Un estilo de perfil usa las mismas claves que uno de post, salvo las de la galería (`gal*`) y `nameFont`, que no tiene, y suma estas:
| Grupo | Clave | Tipo / rango |
|---|---|---|
| Tarjeta | `layout` | side (Al costado) / center (Centrada) / big (Avatar grande); por defecto side |
| | `nameTs` | `base` o id de un estilo de texto: el del nombre visible (si no existe, se ve como Base) |
| | `avShape` | rect / circle / tri / diamond / pent / hex / star / heart (por defecto circle) |
| | `avSize` | 40–120 (px; por defecto 64) |
| | `avRing` | 0–6 (px; por defecto 0) |
| | `avRingColor` | hex |
| | `followShape` | pill / rect / outline (por defecto pill) |
| | `followColor` | `accent` / hex (por defecto accent) |
| | `followText` | `auto` / hex (por defecto auto) |
| Pestañas | `tabGap` | 0–32 (px; por defecto 12) |
| | `tabFont` | `app` (la fuente de la aplicación) / `base` / una fuente (ver "Fuentes" abajo) (por defecto app) |
| | `tabBold`, `tabUpper` | boolean |
| | `tabMark` | fill / underline / outline / none (por defecto fill) |
| | `tabMarkRadius` | 0–22 (px; por defecto 22) |
| | `tabMarkColor` | `accent` / `text` / hex (por defecto accent) |
| | `tabOn` | `auto` / hex (por defecto auto) |
| | `tabOff` | `text` / hex (por defecto text) |
| | `tabBorder`, `tabBorderStyle`, `tabBorderColor`, `tabBorderLayer` | como `border`, `borderStyle`, `borderColor` y `borderLayer` (por defecto `tabBorder` 0) |
| | `tabRadius` | 0–26 (px; por defecto 26) |
| | `tabShadow` | como `shadow` |
| | `tabTilt` | −4–4 (grados) |

En un estilo de perfil, el marco (`border` … `tilt`) es el de la tarjeta; en `layers`, `space: "post"` es **Dentro de la tarjeta** (se reusa el valor para que el render sea el mismo) y `tabs` es **Dentro de las pestañas** (fracciones de la caja de la barra, posición 0–1); lo de `around` se posiciona en fracciones de la tarjeta. `clean()` quita las claves de perfil de un estilo de post (y los elementos `tabs`, con lo que tienen dentro), y las de galería y `nameFont` de uno de perfil. Si falta `type`, es `post`.

**Bio** (`Usuario.bio`, contenido del perfil, aparte del estilo): lista de fragmentos `{ t, s, f? }` como `text`, hasta 300 caracteres, limpia con `cleanRuns()`. Los `s` apuntan a los estilos de texto de la versión de perfil puesta. Las bios viejas (texto plano) se migran a un fragmento Base.

**Fuentes** (`font`, `nameFont`, `tabFont` y el `font` de los estilos de texto): el id de una de las 13 familias o el de una fuente del catálogo agregada por un usuario (el que le da el servidor: `c` y entre 20 y 39 letras minúsculas o números). `clean()` la acepta por su forma y descarta cualquier otra cosa; el servidor, al guardar una versión, cambia las que no existen por el valor por defecto (en un estilo de texto, `base`). No hace falta tenerla guardada: un estilo ajeno se puede modificar sin perder sus fuentes. La familia CSS sale del id (`f-<id>`), así el renderer sigue siendo una función pura del estilo; mientras el archivo llega, el texto se ve en la fuente del sistema.

**Estilos de texto extra** (`textStyles`, lista sin límite de cantidad):
| Clave | Tipo / rango |
|---|---|
| `id` | `t` + número de hasta 6 cifras (`t1`, `t2`…), único y no reutilizado por el texto existente |
| `name` | texto plano, hasta 18 caracteres |
| `font` | `base` o una fuente (ver "Fuentes" abajo) |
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
| `space` | feed (Fondo) / around (Alrededor) / post (Dentro del post; en un estilo de perfil, Dentro de la tarjeta) / tabs (solo en estilos de perfil: Dentro de las pestañas). En los que están dentro de otro elemento, `clean()` lo iguala al del contenedor de primer nivel |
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
