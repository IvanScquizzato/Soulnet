# Pruebas de rendimiento de la app mobile (resultados)

El informe está partido en un archivo por prueba. Este tiene el índice y las dos primeras. Cada prueba nueva va en su propio archivo (`docs/spike-mobile-skia-<número>.md`) y suma su fila acá. Cuando otro documento nombra una prueba de `docs/spike-mobile-skia.md`, esta tabla dice en qué archivo está. Las capturas están en `docs/spike-mobile-skia/`.

| Prueba | Archivo | Resultado (60 Hz, Moto g84) |
|---|---|---|
| Primera: React Native + Skia | este archivo | No aprobó. Toda extrema, 2 fps. |
| Segunda: render por atlas | este archivo | Incompleta, por un error de la medición. Toda extrema, 17 a 21 fps. |
| Tercera: pintar menos y armar sin tirones | `docs/spike-mobile-skia-3.md` | No aprobó. Toda extrema, 38 fps. |
| Prueba rápida: qué consume | `docs/spike-mobile-skia-4.md` | Diagnóstico: el área pintada por la GPU. |
| Cuarta: sobre `inc` con `low` | `docs/spike-mobile-skia-4.md` | No aprobó. Toda extrema, 48,6 fps. |
| Quinta: lo que no son tandas | `docs/spike-mobile-skia-5.md` | Diagnóstico: los recortes con forma (CPU) y las capas (GPU). |
| Sexta: recortes con máscara y capas antes del cuadro | `docs/spike-mobile-skia-6.md` | No aprobó. Toda extrema, 46,6 fps. |
| Séptima: renderer propio para el cuadro | `docs/spike-mobile-skia-7.md` | No aprobó. La CPU baja mucho; la GPU tarda más del doble que Skia. |
| Prueba rápida: por qué cuesta la GPU del renderer propio | `docs/spike-mobile-skia-7.md` | Diagnóstico: el costo de cada fragmento, no la cantidad. |
| Octava: menos fragmentos y fragmentos más baratos | `docs/spike-mobile-skia-8.md` | No aprobó, por poco. Toda extrema, 57,2 fps. |
| Novena: arreglos y menos fragmentos | `docs/spike-mobile-skia-9.md` | No aprobó, por poco. Toda extrema, 57,7 fps. Incluye la revisión de los datos crudos y las capturas con Trace. |
| Décima: lo que se transforma en el Fondo, a baja resolución | `docs/spike-mobile-skia-10.md` | No aprobó, por los posts vacíos (4 en Toda extrema, con 48 MB de tope). Cuadros perdidos: Toda extrema, 0,6 %; Mezclada, 0,2 %. Incluye la revisión de los datos crudos (el armado). |
| Undécima: el armado del atlas, revisado | `docs/spike-mobile-skia-11.md` | No aprobó, por la verificación de la imagen (diferencias de 1 a 3 niveles). En rendimiento cumple sin borrador, con 160 MB: Toda extrema, 0,5 % de cuadros perdidos, 2 posts vacíos y ninguno sin lo completo. Con borrador, 13 de 24 entran sin lo completo. |
| Duodécima: el atlas en mosaicos | `docs/spike-mobile-skia-12.md` | No aprobó, por los posts vacíos en los lanzamientos (13 en Toda extrema y 35 en Varios; el máximo es 2) y por la verificación de la imagen (casi todo diferencias de 1 nivel). Ninguna desaparición. Al bajar y al subir y bajar cumple todo en las tres feeds, sin vacíos ni incompletos; Mezclada cumple los tres gestos. `vin` se queda. Incluye la revisión de los datos crudos (los lanzamientos). |
| Decimotercera: los lanzamientos, las capas y los 16 bits | `docs/spike-mobile-skia-13.md` | No aprobó: en los lanzamientos de Varios un post queda 300 ms sin su borrador (el máximo es 100), y `vlfit` no pasa la verificación de la imagen. Toda extrema y Mezclada cumplen los tres gestos. Con los posts ya preparados no queda ningún vacío. `vf16` se descarta. Incluye el scroll parejo, el arreglo de las figuras que desaparecían y la revisión de los datos crudos (la preparación de los posts). |
| Decimocuarta: preparar antes, y una sola vez | `docs/spike-mobile-skia-14.md` | Aprobó a 60 Hz con la preparación en C++, medida sin el cargador ni otras apps y con la mediana de 3 corridas en Toda extrema (dos cambios sobre el documento, aceptados por el usuario). Varios pierde 3,0 % de los cuadros en los posts nuevos, 1,2 % en los ya vistos y 0,8 % en los lanzamientos; Toda extrema, 1,9, 1,0 y 1,0 %. En 1 de las 3 corridas de Toda extrema, un post pasó 147 ms sin su borrador (el máximo es 100). Con el cargador puesto no aprobaba: perdía hasta 11,1 %. A 120 Hz, Mezclada cumple en una corrida. Barridos a 60 Hz: cumple todo hasta 123 elementos chicos por post, 68 grandes (desde 57, algunos posts entran solo con el borrador) y 113 con varios posts en pantalla. Con eso se adoptó el renderer propio: es el único de la app de prueba, que da la misma imagen y no empeora el rendimiento. |
| Decimoquinta: los posts a su propio ritmo, a 120 Hz | `docs/spike-mobile-skia-15.md` | No aprobó, a 120 Hz. Bajar el ritmo de los posts (`vritmo`) no baja la GPU: Toda extrema tarda 9,6 ms por cuadro a 120 y a 60, y pierde 28 % de los cuadros al bajar y 38 % en los lanzamientos. Mezclada y los Ejemplos pierden menos del 5 % también sin `vritmo`. Vello se descarta: usa 11 veces más GPU que el renderer propio. La verificación de la imagen no cumple, por el redondeo a 8 bits. |
| Decimosexta: pintar menos en los posts, a 120 Hz | `docs/spike-mobile-skia-16.md` | No tenía aprobación, medía qué partes se quedan. Queda `vfondoc` (−0,14 ms quieta en Toda extrema). `vmesh3` a 250 baja en todos los pares, pero 0,08 ms como mucho y no llega al mínimo de 0,1; se adoptó igual, por decisión del usuario. `vnucleo` y `vdesv` suben la GPU y se descartan. Las dos que bajan, juntas, dan 0,22 ms como mucho: Toda extrema va de 9,65 a 9,49 ms al bajar y pierde 26,6 % de los cuadros a 120 Hz. Al revisar los datos crudos, al deslizar sobran 1,9 ms por cuadro fuera de nuestro renderer: lo mira la decimoséptima. |
| Decimoséptima: el tiempo de más al deslizar y la transformación por pasos | `docs/spike-mobile-skia-17.md` | No tenía aprobación. El tiempo de más sale sobre todo de ventanas de Android que se redibujan al deslizar: la de la lista y también la barra de navegación. Con la lista quieta baja de 1,9–2,0 ms a cerca de 0,5. `vpasos` y `vquieto` se adoptaron (−0,49 ms o más en los cuadros con transformación). A 90 Hz, con todo junto, las feeds pesadas pierden 8,4 y 7,8 % de los cuadros: no cumplen. |

---

# Prueba de rendimiento: React Native + Skia (resultado)

> Resultado de la prueba definida en "Primera prueba de rendimiento" de `docs/tecnologia.md`. La segunda, con el render por atlas, está al final: "Segunda prueba: render por atlas (variante C)". El código está en la rama `spike/mobile-skia` (`apps/mobile`, más una página de referencia de la web en `apps/web/bench.html`); no se mergea.
> Fecha: 5 de diciembre de 2026.
> **Aviso (6 de diciembre):** en la segunda prueba se encontró que la app de prueba grababa y dibujaba cada cuadro dos veces. Eso también pasó en esta primera prueba, así que sus números de A y B son peores de lo que serían. Ver "Un error de la medición: cada cuadro se dibujaba dos veces".

## En pocas palabras
- **No aprueba.** En ninguna de las dos variantes la feed Mezclada ni la Toda extrema llegan a 60 fps con menos del 5 % de cuadros perdidos. Lo mejor fue Mezclada en la variante B: 35 fps y 42 % de cuadros perdidos. Toda extrema, en A, va a 2 fps; en B, la app se queda sin memoria.
- **Los posts de ejemplo sí van fluidos**, en las dos variantes: 57 fps (A) y 59,4 fps (B), con 4,5 % y 1 % de cuadros perdidos.
- **La web, en Chrome del mismo celular, tampoco llega:** Mezclada a 43 fps y Toda extrema a 5 fps. Lo que el modelo permite hoy no se puede dibujar a 60 fps en este celular, ni con Skia ni con el navegador.
- **Lo caro es dibujar cada elemento animado en cada cuadro** (unos 2,4 ms por elemento en el hilo de UI), sobre todo si tiene desenfoque. Ningún punto del barrido llega a 60 fps, ni siquiera el de 5 elementos (cada uno con 4 animaciones y transición). El Fondo casi no cuesta.
- **Recomendación:** antes de elegir la tecnología, poner un **presupuesto de costo por post** en el modelo, que decide el modo Claude. Con ese límite, React Native + Skia es viable: los posts reales ya van a 60 fps. Sin el límite, ninguna de las tecnologías probadas llega, y no hay datos de que otra lo logre. Detalles en "Límite por post" y "Recomendación".

## Cómo se hizo
- **Celular:** Motorola Moto g84 5G (Snapdragon 695, SM6375), Android 15, pantalla de 1080 × 2400 (densidad 2,5). La app corrió a 60 Hz, la frecuencia que el sistema eligió para ella; Chrome corrió a 120 Hz. No había un iPhone para probar.
- **App:** Expo SDK 58, React Native 0.88.1 (nueva arquitectura, Hermes), `@shopify/react-native-skia` 2.14.0, Reanimated 4.7.1 y FlashList 2.3.2. Build **release** (`gradlew assembleRelease`), compilada antes de medir (`cmd package compile -m speed`).
- **`@soulnet/model` corre tal cual en Hermes.** `clean`, `cleanRuns`, `styleVector`, `styleTraits`, `cleanSearch` y `normalize` dan lo mismo que en Node. No hubo que cambiar nada del modelo. Metro solo necesitó mirar la carpeta `packages/model` (`watchFolders`).
- **Datos:** todo pasa por `clean()`, con semilla fija (dos generaciones dan exactamente el mismo JSON).

  | Feed | Posts | Elementos por post | Animaciones por post (máx.) |
  |---|---|---|---|
  | Ejemplos | 6 | 9 a 30 | 10 |
  | Mezclada (ejemplos y pesados) | 30 | 9 a 40 | 160 |
  | Toda extrema | 30 | 100 | 400 |
  | Varios a la vez (Extremo de texto corto) | 30 | 100 | 400 |
  | Barrido N (N = 5, 10, 20, 40, 80, 160 y 320) | 20 | N | 4 × N |

  Se agregaron 5 y 10 al barrido porque 20 ya estaba muy por debajo de 60 fps.
- **Cómo dibuja la app:** FlashList hace el scroll y ubica los posts (celdas vacías del alto de cada post). Un solo lienzo de Skia, del tamaño de la pantalla, dibuja en cada cuadro el Fondo y los posts visibles, en un worklet del hilo de UI (Reanimated), según el "Render de referencia". Lo que no cambia de un cuadro al otro (trazados, degradados, patrones, párrafos e imágenes) se arma una vez en el hilo de JS.
  - **A:** todo se dibuja en cada cuadro.
  - **B:** las partes sin animaciones de cada post (y las figuras del Fondo con transición o texto) se dibujan una vez en imágenes, en el hilo de JS. En cada cuadro se dibujan esas imágenes y, encima, solo lo que se mueve. Se cambia con el interruptor de la pantalla.
  - En B se probaron también las imágenes hechas en la GPU, en el hilo de JS y en el de UI. En el hilo de JS, la app se cerraba (falla de Skia al pasar texturas entre hilos). En el de UI, cada imagen trababa el scroll entre 100 y 200 ms. Por eso quedaron en la CPU, en el hilo de JS.
- **Medición:** un programa en el celular (`apps/mobile/tools/inject`) inyecta toques reales, siempre iguales: 3 s de calentamiento, que no se cuentan (sin toques, Android baja la frecuencia del procesador), después **60 s de arrastres a 800 dp/s** y después **10 lanzamientos rápidos**. Cada feed y cada variante corren en un proceso nuevo.
  - **Fps del hilo de UI:** cuadros dibujados por el lienzo.
  - **Fps del hilo de JS:** `requestAnimationFrame`.
  - **Cuadros perdidos:** cuadros de 60 Hz que faltaron.
  - **Memoria:** PSS y memoria gráfica máximas, con `dumpsys meminfo` cada 5 s.
  - **Hilos más ocupados:** `top`.
  - **Aparece:** cuánto tarda un post desde que su celda existe hasta que se dibuja por primera vez.
  - El orquestador es `apps/mobile/tools/bench.mjs`; las tablas y el gráfico salen de `tools/report.mjs`, y los JSON crudos están en `apps/mobile/results/`.
- **Web:** `apps/web/bench.html` dibuja las mismas feeds con el renderer de la web (el mismo `gen.js`), en Chrome del mismo celular. Se mide con el perfilado remoto de Chrome DevTools (por `adb`) y los mismos arrastres.
- **Variación:** entre corridas en días u horas distintos, las feeds pesadas variaron hasta 2 veces. Por ejemplo, Mezclada A dio 16,5 fps en la serie principal y 6,6 fps en una corrida posterior, con la batería al 13 %. Las comparaciones valen dentro de una misma serie. Los Ejemplos fueron estables.

## Resultados en la app (Moto g84)

| Feed | Var. | UI fps (scroll) | Perdidos | Peor cuadro | JS fps | UI fps (lanzamientos) | Perdidos | Grabar (ms/cuadro) | Aparece (mediana / p95) | Memoria máx. (PSS / gráficos) | Hilos más ocupados (scroll) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Ejemplos | A | 57.3 | 4.5 % | 67 ms | 42.6 | 58.1 | 3.2 % | 3.26 | 410 / 410 ms | 253 / 93 MB | UI 65%, pool-2-thread-1 19%, RenderThread 11% |
| Ejemplos | B | **59.4** | **1.0 %** | 34 ms | 58.7 | 59.0 | 1.7 % | 2.90 | 397 / 397 ms | 398 / 127 MB | pool-2-thread-1 56%, UI 54%, RenderThread 16% |
| Mezclada | A | 16.5 | 72.5 % | 267 ms | 8.8 | 16.0 | 73.4 % | 7.19 | 320 / 552 ms | 396 / 193 MB | UI 93%, RenderThread 5%, JS 4% |
| Mezclada | B | 35.0 | 41.7 % | 133 ms | 12.9 | 38.8 | 35.4 % | 4.71 | 551 / 896 ms | 2129 / 194 MB | UI 70%, JS 30%, RenderThread 9% |
| Toda extrema | A | 2.2 | 96.3 % | 900 ms | 1.6 | 4.8 | 92.0 % | 29.68 | 453 / 2090 ms | 446 / 183 MB | UI 98%, JS 14% |
| Toda extrema | B | se cerró: sin memoria | | | | | | | | | |
| Varios a la vez | A | 4.0 | 93.3 % | 1567 ms | 2.0 | 3.7 | 93.8 % | 22.67 | 8866 / 41455 ms | 551 / 291 MB | UI 98%, RenderThread 1%, JS 1% |
| Varios a la vez | B | 16.3 | 72.8 % | 2465 ms | 1.7 | 5.5 | 90.9 % | 5.31 | 25621 / 42518 ms | 3279 / 323 MB | UI 94%, JS 48%, RenderThread 6% |

"UI" es el hilo principal de la app (donde dibuja Skia) y "JS" el de JavaScript (`mqt_v_js`). "Grabar" es lo que tarda el worklet en armar el cuadro, sin la parte de la GPU.

### Barrido

| Elementos | A: UI fps | A: perdidos | B: UI fps | B: perdidos | B: memoria (PSS) |
|---|---|---|---|---|---|
| 5 | 35.8 | 40.3 % | 49.5 | 17.5 % | 1579 MB |
| 10 | 26.5 | 55.8 % | 47.5 | 20.8 % | 1706 MB |
| 20 | 17.4 | 71.0 % | 40.9 | 31.9 % | 2314 MB |
| 40 | 9.5 | 84.1 % | 32.1 | 46.5 % | 2242 MB |
| 80 | 4.6 | 92.3 % | se cerró: sin memoria | | |
| 160 | 2.3 | 96.2 % | se cerró: sin memoria | | |
| 320 | 0.6 | 99.1 % | se cerró: sin memoria | | |

![fps del hilo de UI según los elementos por post, variantes A y B](spike-mobile-skia/fps-elementos.svg)

- **Desde cuántos elementos baja de 60 fps:** en las dos variantes, desde menos de 5 elementos de este tipo (cada uno con 4 animaciones, transición y efectos mezclados, dentro del post Extremo con su marco y sus textos).
- **Qué se satura:**
  - **En A, el hilo de UI:** está al 93–100 % en todas las feeds pesadas. Ahí React Native Skia graba el cuadro y manda los comandos a la GPU. El tiempo crece casi lineal con los elementos animados: unos 2,4 ms por elemento.
  - **El hilo de JS no es el cuello:** está al 1–14 %. Sus fps bajan porque `requestAnimationFrame` espera al hilo de UI.
  - **La GPU no se pudo medir aparte**, porque Skia dibuja con su propio contexto en el hilo de UI. Pero sacar los desenfoques, que se calculan en la GPU, sube los fps un 46 % (ver "Qué es lo más caro").
- **En B:** el hilo de UI baja al 70–87 %, el de JS sube al 18–48 % (hace las imágenes) y la memoria sube a 1,6–3,3 GB. A partir de 80 elementos, el sistema cierra la app. Las imágenes de un post ocupan unos 90 MB (Mezclada), porque se guardan a la resolución de la pantalla y con lo de Alrededor incluido.
- **Aparecer:** en las feeds normales, un post tarda 0,3–0,6 s en dibujarse desde que su celda existe. FlashList crea las celdas antes de que entren en pantalla, así que al deslizar no se ve vacío. Con el hilo de UI saturado (Varios a la vez, Barrido 320), tarda decenas de segundos.

## Referencia: la web en Chrome del mismo celular

| Feed (web, Chrome) | fps (scroll) | Perdidos | Peor cuadro | fps (lanzamientos) | Perdidos | Memoria máx. (PSS) |
|---|---|---|---|---|---|---|
| Ejemplos | 112.0 | 1.1 % | 92 ms | 65.8 | 2.8 % | 612 MB |
| Mezclada | 43.2 | 39.9 % | 242 ms | 34.9 | 43.7 % | 735 MB |
| Toda extrema | 5.1 | 91.5 % | 1767 ms | 6.7 | 88.9 % | 1288 MB |
| Barrido 20 | 33.5 | 47.4 % | 300 ms | 34.3 | 44.5 % | 735 MB |

- Chrome corre a 120 Hz, así que sus fps no se comparan uno a uno con los de la app. Los cuadros perdidos se cuentan contra 60 Hz en las dos.
- En una corrida anterior más corta (20 s), Mezclada dio 19 fps y Toda extrema 12 fps. La web también varía bastante entre corridas.
- **Comparación:** en las feeds pesadas, la web va más rápido que Skia en A (Mezclada: 43 contra 16,5 fps) y parecido a Skia en B (35 fps), con mucha menos memoria. Chrome dibuja en su propio hilo y guarda capas en la GPU, que es lo que B intenta hacer a mano. Ninguna de las dos llega a 60 fps en Mezclada ni en Toda extrema.

## Qué es lo más caro
Barrido 20 en A, 30 s, apagando una cosa por vez (misma serie):

| Corrida | UI fps | Diferencia |
|---|---|---|
| Todo (base) | 11.6 | — |
| Sin los posts (solo el Fondo) | 59.7 | el Fondo solo va a 60 fps |
| Sin el Fondo | 12.9 | +11 % |
| Sin desenfoques (transición de las figuras y del Fondo) | 16.9 | **+46 %** |
| Sin capas (opacidad y cambio de color sin `saveLayer`) | 11.6 | 0 % |
| Sin máscara de letras | 12.0 | +3 % |
| Sin `textFx` (glow, outline, 3d) | 12.4 | +7 % |

- **Lo más caro es la cantidad de elementos animados que hay que volver a dibujar en cada cuadro.** Con todo apagado salvo lo básico, 20 elementos siguen muy lejos de 60 fps. Cada elemento animado cuesta su forma, su textura o texto, lo que tiene dentro y su recorte.
- **Lo que más pesa de un elemento es el desenfoque** (la transición `soft` de las figuras y de los elementos del Fondo).
- **Las capas, las máscaras de letras y los efectos de texto suman poco por separado.**
- **Lo quieto, en cambio, se puede dibujar barato** (eso hace B), pero cuesta memoria. Un post con mucho Alrededor y elementos grandes ocupa decenas de MB. En una app real, B necesita un límite de memoria y bajar la resolución de lo desenfocado.
- **Varios a la vez es el peor caso:** 3 o 4 posts Extremo en pantalla multiplican el costo por 3 o 4.

## Límite por post (propuesta; lo decide el modo Claude)
- **Conviene un límite.** Con el modelo actual, un solo post puede tener 320 elementos con 4 animaciones cada uno. Ese post no se puede dibujar fluido en un celular de gama media, ni con Skia ni con Chrome.
- **Qué contar:** lo que cuesta en cada cuadro, no la cantidad de elementos. Los elementos quietos casi no cuestan en fps si se guardan como imagen.
  - **Animaciones por post:** la suma de las animaciones de todos sus elementos.
  - **Elementos animados con transición (`soft`)**, que cuestan más.
- **Dónde está hoy el umbral en este celular, con esta implementación:**
  - Los Ejemplos van a 60 fps. Tienen hasta 30 elementos, hasta 10 animados con una animación cada uno, y hasta 21 con transición, casi todos en el Fondo.
  - Barrido 5 no llega. Tiene 5 elementos con 4 animaciones cada uno (20 animaciones) y todos con transición.
  - El umbral está entre esos dos puntos: del orden de 10 a 20 animaciones por post. Para fijar el número hay que medir posts intermedios (por ejemplo, 10, 15 y 20 animaciones con y sin transición), cuando el modelo de costo esté definido.
- **Cómo se aplicaría:** si se decide, va en `docs/modelo-de-estilo.md` y en `clean()`. El editor lo mostraría como un presupuesto que se gasta, no como un error. No lo cambié: es una decisión de producto.

## Fidelidad: Skia (izquierda) y web (derecha)
Capturas en el mismo celular. La web está más abajo por la barra de Chrome.

| Post | Captura |
|---|---|
| Lucía (y Martina) | ![Lucía](spike-mobile-skia/lucia.jpg) |
| Martina | ![Martina](spike-mobile-skia/martina.jpg) |
| Rami | ![Rami](spike-mobile-skia/rami.jpg) |
| Sofía | ![Sofía](spike-mobile-skia/sofia.jpg) |
| Ámbar | ![Ámbar](spike-mobile-skia/ambar.jpg) |
| Tomás | ![Tomás](spike-mobile-skia/tomas.jpg) |
| Extremo | ![Extremo](spike-mobile-skia/extremo.jpg) |

**Se ve igual:**
- Las formas, las texturas y los patrones (rayado, puntos, cuadriculado y grano).
- Las tipografías, los estilos de texto y el glow de los textos.
- El marco con inclinación y sombra, y lo de Alrededor detrás y delante.
- El Fondo con desenfoque y la transición entre Fondos.
- La galería (foto y bordes redondeados).
- Los elementos dentro de otros y el desvanecido de los posts lejos del centro.
- En el Extremo, la composición, los colores y los desenfoques coinciden; las diferencias de posición de los elementos animados vienen del momento de la captura.

**Diferencias** (algunas son simplificaciones de la prueba y no límites de Skia):
- **Pie del post:** en Skia es solo texto (respuestas, citas y me gusta con caracteres de texto). Faltan los íconos, "Estilo", el botón de compartir y la línea de arriba. Por eso los posts de Skia son unos 20 px más bajos.
- **Galería:** solo se dibuja la primera foto. Los puntos van debajo de la foto y no en la píldora oscura encima (`galDots`).
- **Lucía:** el elemento "✔ BUILD OK" de arriba de la tarjeta no se ve en la captura de Skia. Puede quedar debajo de la barra de estado por la diferencia de scroll; no lo confirmé.
- **Sofía:** la estrella de Alrededor está en otro lugar. Está animada por scroll y las dos capturas no están en el mismo punto del scroll.
- **Tomás:** en Skia la lista no llega a centrar el último post (la web agrega espacio al final), así que la captura no es comparable.
- **Texto en el Fondo:** en Skia los textos del Fondo no recortan con la forma de sus letras lo que tienen dentro. Solo está hecho en los elementos del post.
- **Transformar un texto en otro de distinto tamaño (Fondo):** se aproxima escalando el párrafo; en la web cambia el tamaño de la letra.
- **Desenfoques:** la transición de los polígonos se hace con un filtro de desenfoque de Skia sobre el polígono con trazo, y no con la máscara SVG desenfocada de la web. El resultado es casi igual, con bordes un poco más duros. En B, las figuras con desenfoque de 8 px o más se guardan a resolución 1×, con una pérdida que no se nota.
- **Grano:** el color del ruido es un poco distinto (espacio de color).
- **B con inclinación:** las imágenes de las partes quietas giran con el marco y se ven un poco más suaves que en A.
- **Lo que costó dibujar igual:**
  - **Medir las letras:** hay que usar los párrafos de Skia con las mismas fuentes cargadas a mano; los cortes de línea coinciden.
  - **El glow y el 3d:** pasan de `text-shadow` de CSS a sombras de Skia; el desenfoque de CSS equivale al doble del desvío de Skia.
  - **Los bordes `double`:** dos trazos de 1/3 del grosor.
  - **La máscara de letras:** el texto como recorte de lo de adentro.
  - Todo esto se pudo hacer; ninguna parte del modelo quedó sin dibujar, salvo lo que se lista arriba como pendiente de la prueba.

## Recomendación
**Primero un presupuesto de costo por post en el modelo, y con eso seguir con React Native + Skia.**

1. **El problema no es de la tecnología, es de cuánto permite el modelo.** La web en Chrome, que ya es el renderer de referencia, tampoco llega a 60 fps con Mezclada ni con Toda extrema en este celular. Lo caro (dibujar decenas de elementos animados con desenfoque en cada cuadro) cuesta en cualquier tecnología, como ya decía `docs/tecnologia.md`. Cambiar a Flutter o a nativo no cambia ese costo.
2. **Con posts como los de ejemplo, React Native + Skia ya cumple:** 59,4 fps y 1 % de cuadros perdidos en B, y 57 fps en A. Además, el modelo compartido corre sin cambios y la fidelidad es buena.
3. **Lo que hay que mejorar si se sigue con Skia:**
   - **No dibujar todo en el hilo de UI:** con muchos elementos animados, grabar el cuadro ahí es el cuello.
   - **Guardar como imagen también cada elemento animado** y moverlo con transformaciones, no solo lo quieto.
   - **Ponerle a B un límite de memoria:** soltar las imágenes de los posts lejos de la pantalla y bajar la resolución de lo desenfocado.
   - Ninguna de estas tres cosas se probó en la prueba.
4. **Antes de empezar la app:**
   - decidir el presupuesto en `docs/modelo-de-estilo.md` y `clean()`;
   - medir posts intermedios para fijar los números;
   - repetir Mezclada con el modelo limitado. Si va a 60 fps, el criterio de la prueba se cumple.

---

# Segunda prueba: render por atlas (variante C)

> Prueba definida en "Segunda prueba de rendimiento" de `docs/tecnologia.md`, con el diseño de "Render por atlas". Mismo celular, mismas feeds y misma medición que la primera. Fecha: 6 de diciembre de 2026.
> **Resultado incompleto.** Casi al final apareció un error de la app de prueba: cada cuadro se grababa y se dibujaba dos veces (ver "Un error de la medición"). Todas las corridas de abajo lo tienen, en las tres variantes. Corregido, Mezclada en C pasa de 44,5 a 55,2 fps en la misma condición. La repetición completa quedó preparada pero no se corrió (ver "Qué falta").

## En pocas palabras
- **No aprueba con lo medido**, pero queda cerca. Mezclada en C: 50,9 fps y 15 % de cuadros perdidos. Toda extrema en C: 17 a 21 fps. Los Ejemplos, a 59,9 fps con 0,2 % perdidos.
- **Corregido el error de la medición, Mezclada llega a 55,2 fps y 8 % perdidos**, medido con la batería al 13 %, cuando el celular rinde menos (en la primera prueba, Mezclada A dio 16,5 fps con la batería alta y 6,6 fps al 13 %). Falta repetir con la batería cargada para saber si aprueba.
- **C es mucho mejor que A, B y la web en todas las feeds pesadas:**

  | | A | B | **C** | Web |
  |---|---|---|---|---|
  | Mezclada | 18 fps | 35 fps | **51 fps** | 43 fps |
  | Toda extrema | 2,5 fps | sin memoria | **17–21 fps** | 5 fps |

  Y con la memoria acotada: la app no pasó de 570 MB en las feeds de la prueba (B llegaba a 3,3 GB).
- **Lo que limita ahora es la GPU** (cuántas veces se pinta cada píxel), como preveía el diseño. Con los mismos posts dibujados a 1/16 de los píxeles, sin cambiar nada del trabajo de la CPU, Mezclada pasa de 46 a 58,7 fps. En los límites de colapso también se satura el hilo de UI.
- **Límites (con el error de la medición):**
  - Elementos chicos: hasta 13 a 60 fps; colapsa entre 80 y 87.
  - Elementos grandes: hasta 10 a 60 fps; colapsa entre 57 y 62.
  - 3–4 posts en pantalla: hasta 12 a 60 fps; colapsa entre 80 y 87.

  Siempre colapsa por fps (menos de 30). La app nunca se cerró: con 2560 elementos por post usa 830 MB y va a 1 fps.
- **El tope de memoria no cambia los fps** (32, 48 y 64 MB dan lo mismo), solo cuántos posts tienen que bajar de resolución.
- **Recomendación (provisoria hasta repetir):**
  - seguir con React Native + Skia y el atlas;
  - un tope de 64 MB;
  - sin pasos intermedios del Fondo por ahora;
  - un límite por post probablemente sí hace falta para Toda extrema, pero medido en área pintada y capas, no en elementos. Los números salen de la repetición.

  Detalles en "Recomendación (segunda prueba)".

## Cómo se hizo (lo que cambia respecto de la primera)
- **Variante C** en la rama `spike/mobile-skia`, con el mismo interruptor que A y B. Archivos:
  - `apps/mobile/src/render/atlas.js`: arma el atlas y el programa de cada post, en el hilo de JS.
  - `apps/mobile/src/render/drawc.js`: el cuadro, en un worklet del hilo de UI.
  - `apps/mobile/App.js`: el constructor y el lienzo.
- **Lo que se implementó del diseño:**
  - Una caja por elemento. Lo de un color va en páginas de un canal y el color va por vértice. Lo desenfocado va en grilla gruesa y las figuras sólidas como triángulos con un borde de 1 px que se desvanece.
  - MaxRects con giro y 2 px entre cajas.
  - Páginas de 2048 × 2048 compartidas entre posts, con tope de memoria. Si no entra, se suelta lo más lejano y después se baja la resolución, empezando por lo desenfocado.
  - `animOut()` por elemento, en arreglos ya reservados, y una llamada a `drawVertices` por tanda de cajas de la misma página.
  - Las excepciones (grupos recortados, capa para `blink` con hijos que se mueven, máscara de letras, `rainbow` con filtro de color).
  - La transformación del Fondo en vivo: lo que solo se mueve, movido y teñido; las figuras sin desenfoque, como polígono; las desenfocadas, desenfocadas en un lugar reservado del atlas.
- **Lo que no se hizo:** que formas iguales compartan imagen, la caché en disco y los pasos intermedios del Fondo (estos últimos, fuera del alcance).
- **Decisiones de implementación que conviene que el diseño mire:**
  - **Escribir solo una parte de una página sí se puede en Skia** (Ganesh, OpenGL): cada página es una textura fija de la GPU, se le escriben solo las cajas del post nuevo, y se dibuja con una imagen que lee esa misma textura sin copiarla. El diseño lo daba como ventaja de WebGPU. La primera versión subía la página entera como textura nueva en cada post: la memoria de la app en Mezclada era de 940 MB (690 MB gráficos); así bajó a 350 MB.
  - **Grilla gruesa:** el código usa 2,5 puntos por desvío del desenfoque, igual que la web (`soft.js`). "Render por atlas" dice "un punto cada 2,5 desvíos", que es otra cosa (unas 6 veces menos puntos por lado). Hay que corregir uno de los dos.
  - **Margen de lo desenfocado:** la caja de una figura desenfocada lleva 4 desvíos alrededor. Con 3 se veía el corte recto donde termina la caja.
  - **Capas:** la capa de un contenedor (`blink` con hijos que se mueven, máscara de letras) ocupa solo su caja, no el ancho del post.
  - **Ventana de armado:** se arman los posts a ±3 del visible, del más cercano al más lejano, en tramos de hasta 8 ms del hilo de JS. Los que quedan a más de ±5 se sueltan.
  - **Posts reducidos:** un post que se armó reducido cuando estaba lejos (porque los de cerca ya ocupaban el tope) quedaba reducido al llegar al centro. Se agregó volver a armarlo cuando entra en pantalla, soltando solo lo que no está en pantalla ni es el post siguiente. Esta última versión no se llegó a medir.
- **Cambios a `@shopify/react-native-skia`** (en `node_modules`, solo para la prueba):
  - `Skia.MakeVerticesF`: arma los vértices desde arreglos tipados, sin crear objetos por punto.
  - `Skia.Surface.MakePage`: crea la página.
  - `surface.writePixelsF`: escribe una región.
  - `surface.borrowImage`: la imagen que lee la misma textura.

  Una app real necesitaría estos cambios en la librería (o un módulo nativo propio).
- **Batería:** la serie principal corrió con la batería entre 27 y 28 %. El puerto USB de la PC (500 mA) no alcanza para cargar el celular mientras mide: a mitad de las pruebas se apagó o se desconectó dos veces. Las últimas corridas (los pares de la GPU contra la CPU y los del error de la medición) se hicieron con la batería entre 13 y 15 %; dentro de cada par la condición es la misma, pero no se comparan con la serie principal.
- Los JSON crudos están en `apps/mobile/results/serie-dosgrab/`, y las tablas salen de `tools/report.mjs`. El barrido con bisección es `tools/sweep.mjs`, y la repetición completa, `tools/suite6.sh`.

## Un error de la medición: cada cuadro se dibujaba dos veces
El lienzo se recalcula cuando cambia el reloj (en cada cuadro) y cuando cambia el scroll (casi en cada cuadro), así que se grababan 1,5 a 2 cuadros por cuadro mostrado. Por lo que muestran los números, la GPU también los dibujaba. Lo tenían A y B (también en la primera prueba) y C. Corregido (el scroll se lee de una copia que no dispara otra grabación), en pares seguidos con la batería al 13–14 %:

| Corrida | Antes | Grabando una vez | Cambio |
|---|---|---|---|
| Mezclada, C | 44,5 fps (25,8 % perdidos) | **55,2 fps (8,0 %)** | +24 % |
| Mezclada, A | 15,8 fps (73,7 %) | 26,6 fps (55,7 %) | +68 % |
| Barrido 87, C | 18,8 fps (68,7 %) | 37,5 fps (37,5 %) | +99 % |

Todo lo que sigue se midió antes de corregirlo. Las comparaciones entre variantes siguen valiendo (el error estaba en las tres), pero los números absolutos y los límites tienen que subir.

## Resultados (Moto g84; antes de corregir el error)
Serie principal: 60 s de arrastres y 10 lanzamientos, tope de 48 MB en C, batería al 27–28 %.

| Feed | Var. | UI fps (scroll) | Perdidos | Peor cuadro | JS fps | UI fps (lanzamientos) | Perdidos | Grabar (ms/cuadro) | Memoria máx. (PSS / gráficos) | Hilos más ocupados |
|---|---|---|---|---|---|---|---|---|---|---|
| Ejemplos | A | 57.5 | 4.2 % | 67 ms | 42.8 | 58.1 | 3.2 % | 2.58 | 234 / 87 MB | UI 57%, RenderThread 11% |
| Ejemplos | B | 59.4 | 0.9 % | 50 ms | 58.5 | 59.1 | 1.5 % | 1.86 | 387 / 130 MB | UI 43%, RenderThread 11% |
| Ejemplos | **C** | **59.9** | **0.2 %** | 34 ms | 59.4 | 59.6 | 0.6 % | 3.28 | 240 / 92 MB | UI 42%, RenderThread 10% |
| Mezclada | A | 18.3 | 69.5 % | 233 ms | 9.6 | 18.1 | 69.8 % | 6.01 | 386 / 191 MB | UI 91% |
| Mezclada | B | 35.3 | 41.2 % | 133 ms | 14.5 | 41.1 | 31.6 % | 4.01 | 2441 / 203 MB | UI 70%, JS 27% |
| Mezclada | **C** | **50.9** | 15.2 % | 83 ms | 39.0 | 47.5 | 20.9 % | 4.53 | 408 / 233 MB | UI 68%, JS 15% |
| Toda extrema | A | 2.5 | 95.8 % | 584 ms | 1.7 | 5.5 | 90.9 % | 25.69 | 440 / 197 MB | UI 99% |
| Toda extrema | B | se cerró: sin memoria | | | | | | | | |
| Toda extrema | **C** | **17.2** | 71.3 % | 300 ms | 8.4 | 19.3 | 67.8 % | 8.16 | 566 / 299 MB | UI 92%, JS 28% |
| Varios a la vez | A | 4.2 | 93.0 % | 967 ms | 2.5 | 6.0 | 90.0 % | 21.68 | 432 / 185 MB | UI 100% |
| Varios a la vez | B | 16.4 | 72.6 % | 1450 ms | 1.9 | 6.2 | 89.7 % | 5.35 | 3320 / 307 MB | UI 97%, JS 48% |
| Varios a la vez | **C** | **25.8** | 57.0 % | 183 ms | 13.0 | 24.4 | 59.3 % | 9.53 | 556 / 315 MB | UI 96%, JS 13% |

- Toda extrema en C varió entre corridas de la misma serie: 17,2, 18,6 y 20,8 fps.
- "Grabar" incluye las dos grabaciones por cuadro del error.

### Qué limita: la GPU
Mezclada en C, 20 s por corrida, apagando una cosa por vez (misma tanda, en una versión anterior a algunos arreglos de memoria):

| Corrida | UI fps |
|---|---|
| Todo | 46.2 |
| Sin el Fondo | 57.0 |
| Sin los posts | 55.1 |
| Sin la transformación del Fondo (queda el Fondo quieto del post de arriba) | 54.4 |
| Arma los vértices pero no los dibuja | 55.5 |
| No arma ni dibuja los vértices | 55.8 |
| Lienzo vacío | 59.6 |
| **Todo, a 1/16 de los píxeles** (misma CPU) | **58.7** |

- Grabar el cuadro en el worklet cuesta poco (con lienzo vacío o sin dibujar: 55–60 fps). Lo caro es dibujarlo, y baja casi todo cuando se pintan menos píxeles: **la GPU está saturada de píxeles pintados**, no de llamadas ni de vértices (unas 70 llamadas y 1000 vértices por cuadro en Mezclada).
- Medido sumando el área de cada caja: por cada cuadro grabado, Mezclada pinta del orden de 19 pantallas enteras (Fondo y posts) y Toda extrema del orden de 60. Con el error, la GPU pintaba el doble.
- El hilo de JS no es el cuello (5–30 %). El de UI está al 68–96 % en las feeds pesadas, pero parte de eso es esperar a la GPU.

### Atlas: memoria, armado y tope
| Feed (C) | Peso de un post a resolución completa (mediana / máx.) | Ocupación de las páginas | Armado de un post (mediana / p95) | Trabajo del hilo de JS por post | Escritura en la GPU (mediana / p95) | Posts que entraron / que tuvieron que esperar | Espera máx. |
|---|---|---|---|---|---|---|---|
| Ejemplos | 4,9 / 5,9 MB | 68–80 % | 142 / 222 ms | 72 ms | 7,6 / 17 ms | 9 / 0–2 | 0,2 s |
| Mezclada | 5,9 / 16,4 MB | 69–78 % | 200–250 / 650–875 ms | 70–80 ms | 4–6 / 25 ms | 109 / 4 | 0,3–1,6 s |
| Toda extrema | 28,4 / 33,5 MB | 60–65 % | 3,7 / 4,2–7,8 s | 0,8–1 s | 20–25 / 45 ms | (casi no entran nuevos) | — |
| Varios a la vez | 11,7 / 14,4 MB | 73–86 % | 2,1 / 3,2–3,6 s | 0,5 s | 12–16 / 50 ms | 16 / 6 | 5–6,5 s |

- **Peso:** un post Extremo pesa 28 a 33 MB empaquetado, algo más que lo estimado en el diseño (20 a 24 MB). Los de ejemplo, de 5 a 6 MB.
- **Armado:** un post de ejemplo o de Mezclada se arma en 0,1 a 0,9 s y casi siempre está listo antes de entrar en pantalla. Un post Extremo tarda 3,7 s: al deslizar a 800 dp/s, en Varios a la vez un post llega a esperar 6 s vacío. La caché en disco y compartir formas iguales ayudarían; no están hechas.
- **Escribir en la GPU** una vez armado el post: 4 a 25 ms en el hilo de UI (p95 hasta 50 ms en los Extremo), que se notan como un cuadro perdido.
- **Topes de 32, 48 y 64 MB:**

  | Feed (C) | 32 MB | 48 MB | 64 MB |
  |---|---|---|---|
  | Mezclada | 50,9 fps | 50,9 fps | 50,6 fps |
  | Toda extrema | 20,8 fps | 17,2 fps | 18,6 fps |
  | Varios a la vez | 25,9 fps | 25,8 fps | 25,5 fps |

  Los fps no dependen del tope. Lo que cambia es cuántos posts se reducen: con 48 MB, en Mezclada hubo 71 posts armados con menos resolución en 60 s, hasta 0,12 de escala, porque la ventana de 7 posts con algún post de 16 MB no entra. En Toda extrema, con 32 MB apenas entra un post Extremo completo, y con 48 o 64 MB entran uno o dos: los vecinos se arman reducidos.
- **Se nota:** el primer nivel de reducción solo baja lo desenfocado a la mitad, y eso no se ve. Los siguientes, sí. A la izquierda, el Extremo con 64 MB; a la derecha, reducido para entrar en 16 MB:

  ![Extremo completo y reducido](spike-mobile-skia/c-reducido.jpg)

  Antes del arreglo de "Posts reducidos", un post reducido mientras estaba lejos quedaba así en el centro de la pantalla.

### Transformación del Fondo
| Feed (C) | fps mientras se transforma | Perdidos | Grabar (ms/cuadro) |
|---|---|---|---|
| Ejemplos | 59,8 | 0,2 % | 3,3 |
| Mezclada | 49 | 17,8 % | 4,8 |
| Toda extrema | 17 | 72 % | 9,3 |

- En los Ejemplos, la transformación no pierde cuadros.
- En Mezclada cuesta unos fps (54,4 sin ella contra 46,2 con ella, en el diagnóstico). Son sobre todo las figuras desenfocadas que cambian de forma, que se desenfocan en cada cuadro (unas 12 a 16 por cuadro). Va a la par del resto de la feed, así que no es lo que la frena.

### Barrido: hasta dónde llega
Post Extremo con N elementos, todos animados, 60 s por punto, duplicando hasta que colapsa y después afinando por bisección (antes de corregir el error de la medición):

| Elementos | Chicos: UI fps (perdidos) | Grandes: UI fps (perdidos) | 3–4 en pantalla: UI fps (perdidos) |
|---|---|---|---|
| 5 | 59,6 (0,6 %) | 59,6 (0,7 %) | 59,6 (0,6 %) |
| 10 | 59,2 (1,4 %) | 57,4 (4,3 %) | 59,1 (1,5 %) |
| 11–14 | 13: 57,9 (3,5 %) · 14: 56,6 (5,7 %) | 11: 54,9 (8,5 %) | 12: 58,1 (3,2 %) · 13: 56,9 (5,2 %) |
| 20 | 51,7 (13,8 %) | 46,9 (21,9 %) | 54,1 (9,8 %) |
| 40 | 45,4 (24,3 %) | 38,3 (36,2 %) | 51,6 (14,0 %) |
| 57–62 | — | 57: 30,7 · 62: 29,1 | — |
| 80 | 32,4 (45,9 %) | 24,2 (59,7 %) | 34,3 (42,8 %) |
| 87 | 27,8 (53,7 %) | — | 29,8 (50,4 %) |
| 160 | 14,2 | 13,2 | 17,5 |
| 320 | 6,8 | 6,8 | — |
| 640 | 3,0 | 3,0 | — |
| 1280 | 1,3 | 1,2 | — |
| 2560 | 1,2 | 1,2 | — |

**Límites:**

| | Último a 60 fps (< 5 % perdidos) | Primero que colapsa | Por qué colapsa |
|---|---|---|---|
| Elementos chicos | 13 (14 ya no) | entre 80 y 87 | menos de 30 fps |
| Elementos grandes (la mitad del post o más, encimados) | 10 (11 ya no) | entre 57 y 62 | menos de 30 fps |
| 3–4 posts en pantalla | 12 (13 ya no) | entre 80 y 87 | menos de 30 fps |

![fps del hilo de UI según los elementos por post: A y B de la primera prueba, C con elementos chicos, grandes y varios en pantalla](spike-mobile-skia/fps-elementos-c.svg)

![Memoria de la app según los elementos por post](spike-mobile-skia/memoria-elementos-c.svg)

- **La primera prueba no llegaba a 60 fps ni con 5 elementos.** C llega hasta 10–13, y con 40 todavía va al doble de rápido que B y 5 veces más rápido que A.
- **Los grandes caen antes que los chicos**, como preveía el diseño: lo que limita es el área pintada, no la cantidad.
- **Varios en pantalla aguanta casi lo mismo que uno**, porque son posts de texto corto (menos área).
- **La memoria no es el límite.** El atlas queda en el tope (48–72 MB) y la app, entre 250 y 580 MB hasta el colapso. Más allá, con 2560 elementos, llega a 830 MB y nunca se cerró. Lo que sí crece es el armado: un post de 160 elementos tarda 4,5 s y uno de 640 más de 30 s.
- **Qué se satura en cada límite:** el mismo punto, normal y dibujado a 1/16 de los píxeles (misma CPU), 30 s, batería al 14 %:

  | Punto | Normal | 1/16 de los píxeles | Qué se satura |
  |---|---|---|---|
  | Chicos 14 (no llega a 60) | 50,8 fps | 58,5 fps | la GPU |
  | Grandes 11 (no llega a 60) | 49,1 fps | 59,0 fps | la GPU |
  | Varios 13 (no llega a 60) | 54,1 fps | 58,7 fps | la GPU |
  | Chicos 87 (colapso) | 19,5 fps | 36,7 fps | la GPU y el hilo de UI (95 %) |
  | Grandes 62 (colapso) | 23,6 fps | 41,2 fps | la GPU y el hilo de UI (89–95 %) |
  | Varios 87 (colapso) | 25,2 fps | 39,9 fps | la GPU y el hilo de UI (94 %) |

  En el límite de 60 fps, con menos píxeles vuelve a 59: es la GPU. En el colapso, aun con menos píxeles queda en 37–41 fps: también el hilo de UI, que graba el cuadro (7 a 11 ms por cuadro con el error) y sostiene unas 50 a 70 capas y llamadas en vivo por cuadro. Ningún límite cae por la memoria del atlas: con el tope de 48 MB los posts se reducen antes, pero los fps no cambian (ver "Atlas").
- Estos límites tienen el error de la medición. Corregido, el colapso de 87 elementos chicos pasó de 18,8 a 37,5 fps, así que los límites de colapso van a subir bastante y los de 60 fps, algo.

## Fidelidad: C (izquierda) y web (derecha)
Capturas en el mismo celular, con el post quieto en t = 0. La web está más abajo por la barra de Chrome. C coincide con A en el 80 a 96 % de los píxeles (diferencia de 8 niveles o menos); lo demás son bordes de letras remuestreados.

| Post | Captura |
|---|---|
| Lucía | ![Lucía](spike-mobile-skia/c-lucia.jpg) |
| Martina | ![Martina](spike-mobile-skia/c-martina.jpg) |
| Rami | ![Rami](spike-mobile-skia/c-rami.jpg) |
| Sofía | ![Sofía](spike-mobile-skia/c-sofia.jpg) |
| Ámbar | ![Ámbar](spike-mobile-skia/c-ambar.jpg) |
| Tomás | ![Tomás](spike-mobile-skia/c-tomas.jpg) |
| Extremo | ![Extremo](spike-mobile-skia/c-extremo.jpg) |

- **Se ve igual que A** en todo lo que la primera prueba ya marcaba como igual: formas, texturas, desenfoques, textos con efectos, marco, Alrededor y Fondo. Las diferencias de la primera prueba con la web (el pie del post simplificado, la galería con una foto, etc.) siguen igual.
- **El desvanecido de los posts lejos del centro:** el diseño lo aplica por vértice, a cada caja. Un post a medio desvanecer se ve más transparente por dentro que en la web, donde se desvanece el post ya armado: se ve el Fondo a través de lo de adentro (en Rami, el post de abajo). Hacerlo como capa por post (como la web) costó 1,7 fps en Mezclada (49,2 contra 50,9).
- **Una línea fina** cruza algunas letras con glow del Extremo ("vuelvo", "ventana"). Está igual en A, así que viene del texto con efecto, no del atlas.

## Otro error encontrado: giro descontrolado al transformar el Fondo
Durante la transformación del Fondo, `spin` y `rainbow` giran decenas de vueltas en un tramo corto de scroll. `animOut()` multiplica por el avance de la transformación el ángulo acumulado desde que se abrió la página (`o.rot += 360 * v * w`), que crece sin límite. Está igual en la web (`apps/web/src/render/anim.js`), de donde se copió. No afecta el rendimiento, pero hay que corregirlo antes de pasar `animOut()` a `packages/model`.

## Recomendación (segunda prueba)
Provisoria: hay que repetir las mediciones con el error corregido.

1. **Seguir con React Native + Skia y el render por atlas.** C va más rápido que A, que B y que la web del mismo celular en todas las feeds pesadas, con la memoria acotada. Con el error corregido, Mezclada ya está en 55 fps con la batería baja. Lo que queda (la GPU pintando muchas capas encimadas) le pasa igual a cualquier tecnología: la web también pinta cada píxel.
2. **Tope del atlas: 64 MB.** Los fps no dependen del tope. 64 MB alcanza para la ventana de 7 posts normales (5 a 6 MB cada uno) con margen, y deja la app por debajo de 600 MB. Conviene que la ventana de armado se cuente en MB y no en posts, para que un post pesado no obligue a reducir a sus vecinos.
3. **Pasos intermedios del Fondo: por ahora no.** En los Ejemplos la transformación va a 60 fps. En Mezclada cuesta lo mismo que el resto de la feed. Se vuelve a mirar con la repetición.
4. **Límite por post: probablemente sí, pero no de elementos.** Toda extrema (100 elementos por post) está lejos de 60 fps, y lo que la frena es el área pintada (con desenfoques y elementos grandes encimados) y las capas en vivo. Medido en elementos Extremo (4 animaciones cada uno, con transición y efectos), el límite de 60 fps está entre 10 y 13 por post, pero va a subir con el error corregido. Si se decide un límite, conviene que sea un presupuesto de área pintada (el área de cada caja, con su desenfoque, relativa a la del post) y de capas. Lo decide el modo Claude con los números de la repetición.
5. **Antes de la app:** corregir el error de "un punto cada 2,5 desvíos" en el diseño (o en el código), el giro de `spin` en la transformación, y decidir el desvanecido por vértice o por capa.

## Qué falta
- **Repetir todo con el cuadro grabado una sola vez**, con la batería cargada (cargador de pared). Está preparado en `apps/mobile/tools/suite6.sh`: la serie A/B/C, los topes, los diagnósticos del Fondo, los tres barridos con bisección (y hasta 2560 para el gráfico) y la GPU contra la CPU en cada límite nuevo. Unas 3 horas.
- Medir la última versión de "Posts reducidos" (volver a armar los reducidos al entrar en pantalla sin soltar los vecinos).
- Compartir imagen entre formas iguales y la caché en disco (bajarían el peso y el armado de los Extremo).
