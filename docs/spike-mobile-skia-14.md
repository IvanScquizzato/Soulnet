# Decimocuarta prueba: preparar antes, y una sola vez

> Parte del informe de las pruebas de rendimiento de la app mobile. El índice, con todas las pruebas, está en `docs/spike-mobile-skia.md`. El código y los resultados crudos están en la carpeta de trabajo de la rama `spike/mobile-skia`, sin commitear.

24 de diciembre de 2026, Moto g84 (Adreno 619, Vulkan 1.1), por depuración inalámbrica. Son las fases `p14a`, `p14b`, `p14c` (la repetición), `p14d` (dos corridas más de Toda extrema) y `p14e` (los barridos) de `tools/t3/run3.mjs`. Los resultados están en `apps/mobile/results/t14/`: las tablas en `resumen-14.md`, cada corrida en `t14-*.json` y sus `.csv`, y las capturas en `imagenes/`.
- **Condiciones:** con el cargador puesto, la batería al 100 % y de 33 a 35 °C. La repetición, a pedido del usuario, con el celular desenchufado, las otras apps cerradas, la batería de 100 a 97 % y de 32 a 33 °C. Las dos corridas más de Toda extrema, igual, con la batería de 74 a 73 % y a 32 °C.
- **Los barridos** se corrieron a la tarde, también desenchufado y sin otras apps (ver "7. Barridos").

Nombres: **base** es `arm3` con `vin`, `armlote`, `vplaca` y `vlfit`, 160 MB; **las dos** suma `prepguarda` y `prepantes`; **las tres** suma además `prepcpp`. **Nuevos** son los posts al bajar por primera vez; **vistos**, los mismos al volver a subir.

## En pocas palabras
- **Aprueba a 60 Hz con las tres, medida sin el cargador ni otras apps y con la mediana de 3 corridas en Toda extrema.** Son dos cambios sobre lo que pedía el documento, los dos aceptados por el usuario: el cargador puesto y una sola corrida de Toda extrema. Tal como estaba escrita, no aprobó.
- **Lo que decidió la mediana:** en la primera corrida de Toda extrema, un post ya visto pasó 147 ms sin su borrador (el máximo es 100). En las dos siguientes, ninguno. La regla se fijó antes de correrlas, y la que falló cuenta.
- **Con el cargador puesto no aprobaba por los cuadros perdidos:** 11,1 % en los vistos de Varios, 7,4 % en sus lanzamientos y 5,4 % en los nuevos de Toda extrema. El máximo es 5 %. Sin el cargador y sin otras apps, esos tres dan 1,2, 0,8 y 1,9 %.
- **Medir con el cargador puesto y la batería llena ensucia los resultados.** El cargador y otras apps ocupan los núcleos por varios segundos. Se vio en un diagnóstico aparte, y la repetición lo respalda.
- **Las dos solas no alcanzan:** en los nuevos de Varios, 306 ms sin borrador (mediana de 4 corridas) y 117 en la repetición.
- **`prepcpp` da lo mismo que JavaScript,** en los números y en la imagen. Preparar un post de Varios baja de 93 a 24 ms de CPU, y fuera del hilo de JS.
- **Ninguna desaparición,** en ninguna corrida.
- **Los barridos a 60 Hz:** se cumple todo lo pedido hasta 123 elementos chicos por post, 68 grandes y 113 con varios posts en pantalla. En los grandes, desde 57 algunos posts entran en la pantalla solo con el borrador, porque el atlas se llena.

## Verificación

| Comparación | Aprueba | Resultado |
|---|---|---|
| La imagen de las dos, en 8 lugares de Varios | sí | como mucho 5 píxeles con más de 1 nivel y ninguno con más de 3 |
| Los números de `prepcpp` | sí | 2.055.126 números de 266 posts; la mayor diferencia, 0,00006 (la tolerancia es 0,001) |
| Las cajas de `prepcpp`, una por una | sí | 20.868 cajas, ningún píxel distinto |
| Dos posts a la vez, uno por hilo | sí | 266 posts, idénticos a prepararlos de a uno |
| La imagen de `prepcpp`, en 24 lugares | sí | como mucho 41 píxeles con más de 1 nivel, ninguno con más de 3 y ninguna recta |

- **Los posts:** todos los de las cuatro feeds, más 80 al azar con semilla. Estos cubren los cinco tipos de elemento, los 9 efectos, 3 niveles de anidado, grupos con herencia, estilos de texto y galerías.
- **Un control:** en cada post se cambia a propósito un número de cada parte, y en cada caja de más de 16 px se agrega una mancha. La comparación detectó los 22.494 cambios.

## 1. Nuevos y vistos, a 60 Hz, con el cargador

| Feed | Armado | Posts | Más tiempo sin borrador (ms) | Posts a más de 100 ms | Vacíos, de unos 58 | Perdidos |
|---|---|---|---|---|---|---|
| Varios | base (1 corrida) | nuevos | 430 | 28 | 32 | 6,0 % |
| | | vistos | 498 | 26 | 36 | 4,5 % |
| | las dos (4) | nuevos | **306** (819 / 262 / 350 / 151) | 22 / 6 / 7 / 5 | 22 / 14 / 14 / 10 | **5,9 %** (5,6 / 7,0 / 6,2 / 2,1) |
| | | vistos | **134** (234 / 82 / 134 / 134) | 4 / 0 / 2 / 3 | 9 / 4 / 5 / 9 | **6,4 %** (7,1 / 4,6 / 5,6 / 12,9) |
| | las tres (3) | nuevos | 0 (0 / 0 / 0) | 0 | 0 | 2,9 % (2,9 / 2,1 / 3,2) |
| | | vistos | 0 (0 / 0 / 18) | 0 | 0 / 0 / 1 | **11,1 %** (8,7 / 11,1 / 11,7) |
| Toda extrema | las tres (1) | nuevos | 0 | 0 | 0 | **5,4 %** |
| | | vistos | 0 | 0 | 0 | 1,3 % |
| Mezclada | las tres (1) | nuevos | 0 | 0 | 0 | 2,8 % |
| | | vistos | 0 | 0 | 0 | 0,5 % |

En negrita, lo que no cumple. Ninguna corrida tuvo desapariciones.
- **Por qué no alcanzan las dos:** los posts que se vieron tarde se empezaron a armar casi cuando entraban. Preparar en JavaScript cuesta unos 93 ms, y entra un post cada 120 a 170 ms.
- **Adelantar en JavaScript demora borradores:** 9 a 15 veces por corrida más de 50 ms, hasta 207. Con las tres no pasó ninguna vez.
- **Ya preparados al entrar:** con las tres, todos. Con las dos, 46 a 58 de 58 en los nuevos.
- **`prepcpp` y los cuadros perdidos:** en los vistos, las dos corridas de comparación del mismo momento dan parecido (las dos, 12,9 %; las tres, 8,7 a 11,7 %). Las tres corridas de las dos hechas una hora antes dieron menos (4,6 a 7,1 %).

## 2. Lo que cuesta preparar un post de Varios

CPU por post, en ms:

| | Textos | Elementos | Programa | Fondo | Plantillas | Mandar descriptores | Leer el JSON | Total |
|---|---|---|---|---|---|---|---|---|
| JavaScript (las dos) | 9,8 | 47,0 | 1,8 | 0,3 | 5,1 | 29,3 | | 93,4 |
| C++ (las tres) | 1,5 | 20,0 | 0,1 | 0,1 | 0,4 | 0 | 1,3 | 23,5 |

- **En las otras feeds,** en C++: Toda extrema, 24,7 ms; Mezclada, 4,1.
- **El hilo de JS por post,** con todo: 122 a 131 ms en los nuevos con las dos, 51 con las tres. En los vistos, 69 a 76 contra 45. Coincide con los 50 que estimaba el documento.
- **Los núcleos:** casi todas las preparaciones en C++ corrieron en los núcleos grandes (130 de 135 en Varios). En JavaScript, algo más de la mitad; las demás pasaron de un tipo a otro en el medio. Hubo muy pocas en los chicos para compararlos.
- **El borrador** de Varios tarda 45 ms con las tres (mediana de los nuevos), contra 93 a 114 con las dos.
- **La memoria** baja: 643 a 660 MB en Varios, contra 740 a 768.
- **El Fondo en JavaScript** no está completo en la tabla: una parte (`prepFondo`) se calcula para todos los posts al abrir la feed.

## 3. Que nada empeore: los tres gestos de la decimotercera, con el cargador

Con las tres, una corrida de cada feed, 60 Hz:

| Feed | Gesto | Perdidos | Más tiempo sin borrador (ms) | Vacíos | Sin lo completo | De |
|---|---|---|---|---|---|---|
| Varios | bajar | 1,6 % | 0 | 0 | 0 | 51 |
| | subir y bajar | 0,5 % | 0 | 0 | 0 | 116 |
| | lanzamientos | **7,4 %** | 0 | 0 | 41 | 96 |
| Toda extrema | bajar | 1,6 % | 0 | 0 | 0 | 24 |
| | subir y bajar | 2,6 % | 0 | 0 | 0 | 51 |
| | lanzamientos | 4,97 % | 0 | 0 | 44 | 60 |

- **El armado mejora:** en los lanzamientos de Varios había 20 vacíos y 300 ms sin borrador en la decimotercera (`armlote`); ahora, ninguno.
- **Los cuadros perdidos en los lanzamientos empeoran:** 7,4 contra 1,4 % en Varios, y 5,0 contra 1,4 % en Toda extrema. En Varios, 90 de los 107 cuadros se pierden en una sola racha de 4 segundos. Sin el cargador no empeoran (ver la repetición).
- **Con el borrador resuelto, se arma mucho más de lo completo.** En los nuevos de Varios, 588 a 613 MB por gesto contra 245 a 305 con las dos. En los vistos, 511 a 554 contra 409 a 496. Es más trabajo para los hilos de armado y más para subir a la GPU.

## 4. De dónde vienen los cuadros perdidos (diagnóstico aparte)

No estaba en el documento. Son 12 corridas más de Varios con las tres, que no cuentan para el resultado.
- **Vienen en rachas.** En la segunda corrida de los vistos, 36 de 74 cuadros se pierden en un segundo y medio. En Toda extrema, 36 de 71 en dos segundos. Durante la racha se vuelve lento todo a la vez: el hilo de render espera, y la GPU pasa de 12 a 14,5 ms.
- **No es el muestreo del corredor,** que cada 5 segundos le pide al celular la memoria y los hilos. Sin él, los vistos pierden 11,4 / 8,5 / 8,4 %; con él, 2,0 / 11,3 / 5,8 %.
- **No es la temperatura ni la frecuencia.** En las corridas con registro, los núcleos grandes se quedan en 2,2 GHz bajo carga y el tope nunca baja.
- **Es otro trabajo en el celular.** En las rachas revisadas, el uso de los núcleos chicos sube de un 40 % a entre 60 y 98 %. Los procesos que aparecen son:
  - el cargador: `ueventd`, `mmi_qc3p_authen` y el servicio de batería, que suman uno o dos núcleos durante unos 3 segundos;
  - otras apps: WhatsApp, Samsung Health, Play Store y servicios de Motorola;
  - `kswapd`, que mueve memoria porque el celular tiene poca libre (unos 0,2 GB).
- **Por qué cae más en los vistos** (*probable, sin confirmar*): en el registro, lo del cargador se repitió una vez, a los 38 segundos, y las corridas duran unos 35. Quedan casi en fase, y la racha cae varias veces seguidas en la misma parte del gesto. En las 11 corridas de Varios con las tres sin el registro de procesos, los nuevos pasan el 5 % en 1 y los vistos en 9.
- **El armado también lo siente:** en una de esas corridas, con 11,4 % de cuadros perdidos, un post pasó 123 ms sin su borrador. En las que cuentan no pasó.
- **Lo que no se sabe:** no se registraron los procesos en las corridas que cuentan: ahí la causa se deduce de que las rachas son iguales.

## 5. La repetición, sin el cargador ni otras apps

Los pasos 3 a 5 enteros, en el mismo orden y con los mismos límites. Después, dos corridas más de los nuevos y vistos de Toda extrema, unas horas más tarde. Donde hay 3 corridas vale la mediana. A 60 Hz:

| Feed | Gesto | Armado | Perdidos (con el cargador → sin él) | Más tiempo sin borrador (ms) | Vacíos |
|---|---|---|---|---|---|
| Varios | nuevos | las tres (3) | 2,9 → 3,0 % (2,8 / 3,6 / 3,0) | 0 / 0 / 0 | 0 |
| | vistos | las tres (3) | 11,1 → 1,2 % (1,1 / 1,9 / 1,2) | 0 / 0 / 0 | 0 |
| | nuevos | las dos (1) | 5,9 → 3,3 % | **117** | 6 |
| | vistos | las dos (1) | 6,4 → 1,7 % | 34 | 1 |
| Toda extrema | nuevos | las tres (3) | 5,4 → 1,9 % (1,1 / 1,9 / 1,9) | 0 / 0 / 0 | 0 |
| | vistos | las tres (3) | 1,3 → 1,0 % (3,4 / 1,0 / 0,7) | 0 (**147** / 0 / 0) | 1 / 0 / 0 |
| Mezclada | nuevos | las tres (1) | 2,8 → 0,2 % | 0 | 0 |
| | vistos | las tres (1) | 0,5 → 0,3 % | 0 | 0 |
| Varios | bajar | las tres (1) | 1,6 → 2,3 % | 0 | 0 |
| | subir y bajar | las tres (1) | 0,5 → 0,4 % | 0 | 0 |
| | lanzamientos | las tres (1) | 7,4 → 0,8 % | 0 | 0 |
| Toda extrema | bajar | las tres (1) | 1,6 → 1,4 % | 0 | 0 |
| | subir y bajar | las tres (1) | 2,6 → 0,4 % | 0 | 0 |
| | lanzamientos | las tres (1) | 5,0 → 1,0 % | 0 | 0 |

- **Los cuadros perdidos cumplen en todos los gestos,** y al bajar y al subir y bajar no hay ningún post sin lo completo. En los lanzamientos se pierden menos que en la decimotercera (1,4 % en las dos feeds).
- **Las rachas casi desaparecen.** Con las tres quedó una larga, de unos 3 segundos: 35 de los 45 cuadros que pierden los vistos de Toda extrema en la primera corrida. En las dos siguientes no hubo ninguna.
- **El post que falla cae en medio de esa racha.** Ya estaba preparado. Su borrador se empezó a armar 106 ms antes de entrar (los de alrededor, entre 228 y 1.464) y tardó 240. En esos segundos, cada cuadro esperó hasta 15 ms un núcleo.
- **La falta de lugar en el atlas no alcanza para explicarlo.** En ese gesto, 6 borradores no encontraron lugar a la primera, pero en las dos corridas siguientes fueron 7 y 6, sin ningún post atrasado. Lo más probable es la racha; no está confirmado, porque no se registró qué ocupaba el celular.
- **Varios pierde más en la corrida de calentamiento.** En las dos que se hicieron sin el cargador, los nuevos pierden 5,05 %, apenas sobre el límite. No cuentan, y no se investigó por qué.
- **No se sabe cuánto es del cargador y cuánto de las otras apps,** porque se sacaron las dos cosas a la vez.

## 6. La entrada a 120 Hz

Con las tres y `vlhalf`, una corrida, con el cargador puesto:

| Feed | Posts | Perdidos | Más tiempo sin borrador (ms) | GPU, media / p95 (ms) |
|---|---|---|---|---|
| Mezclada | nuevos | 4,4 % | 0 | 5,7 / 7,9 |
| | vistos | 4,3 % | 0 | 5,8 / 7,6 |
| Ejemplos | nuevos | 0,7 % | 0 | 5,3 / 6,5 |
| | vistos | 1,4 % | 0 | 5,4 / 6,5 |

- **Mezclada cumple a 120 Hz,** también en los lanzamientos, que no se habían medido nunca.
- **Los Ejemplos casi no dicen nada:** son 6 posts, y el gesto dura 0,4 segundos.
- **En Mezclada, la GPU explica pocos de los perdidos:** 9 de 80 en los nuevos y 7 de 77 en los vistos. En unos 50 de cada gesto, ni la CPU ni la GPU del cuadro se pasaron.

## 7. Barridos: cuántos elementos por post, a 60 Hz

Fase `p14e`, con las tres. Son 64 corridas en 40 puntos: 30 segundos deslizando y 10 lanzamientos cada una, y cada elemento con 4 animaciones. Duraron 2 h 56, con el celular desenchufado, la batería de 90 a 57 % y de 29,5 a 34,4 °C.
- **Cuadro:** menos del 5 % de cuadros perdidos al deslizar. Es el criterio de los barridos anteriores.
- **Todo:** además, menos del 5 % en los lanzamientos, ningún post más de 100 ms sin su borrador y ninguna desaparición.
- **Colapso:** menos de 30 fps, o un post más de 10 segundos sin su borrador.

En cada celda, el mayor punto que cumple y el menor que no (en el colapso, el mayor que no colapsa y el menor que sí):

| Barrido | Cuadro | Todo | Colapso | Séptima (renderer propio, cuadro / colapso) | Cuarta (Skia, cuadro / colapso) |
|---|---|---|---|---|---|
| Elementos chicos | 123–134 | 123–134 | 349–381 | 28–30 / 68–74 | 62–68 / 174–190 |
| Elementos grandes | 68–74 | 68–74 | 160–174 | 19–20 / 44–48 | 40–44 / 113–123 |
| Varios en pantalla | 123–134 | 113–123 | 269–293 | 28–30 / 68–74 | 62–68 / 174–190 |

- **Entran más elementos que con Skia en la cuarta prueba:** casi el doble de chicos y con varios en pantalla, y dos tercios más de grandes. Contra el renderer propio de la séptima, entre 3,5 y 4,5 veces más. La diferencia suma todo lo que cambió desde entonces, y las condiciones no son iguales: la séptima se midió entre 38 y 40 °C.
- **En los grandes, antes que los cuadros se acaba el lugar en el atlas** (160 MB). Los posts que entran en la pantalla sin lo completo, solo con su borrador:

  | Barrido | Elementos | Al deslizar | En los lanzamientos |
  |---|---|---|---|
  | Chicos | 80 | 0 de 24 | 16 de 22 |
  | | 123 | 0 de 24 | 20 de 21 |
  | | 134 | 12 a 13 de 24 o 25 | todos |
  | Grandes | 20 | 0 de 26 | 8 de 23 |
  | | 40 | 0 de 25 | 18 de 21 |
  | | 57 | 3 a 5 de 25 o 26 | 16 a 19 de 20 o 21 |
  | | 68 | **25 de 25** | 21 de 22 |
  | Varios | 113 | 0 de 31 | 12 de 24 |

  Con 68 grandes, en algún momento no quedó ningún mosaico libre. Cumple el criterio, que no mira esto, pero al deslizar todos los posts entran con el borrador. Con lo completo al deslizar, el límite de los grandes está entre 40 y 57.
- **Los borradores casi nunca fallan.** Al deslizar, ningún post esperó el suyo en ninguna corrida. En los lanzamientos, por debajo de los límites, lo peor fue 132 ms, en 1 de las 3 corridas de 57 grandes (la mediana es 80).
- **Ninguna desaparición y ningún cierre de la app,** ni con 640 elementos chicos por post.
- **En el límite la GPU tarda unos 13 ms** (media), de los 16,7 que hay por cuadro.
- **Con varios en pantalla, 123 no cumple "todo" por poco:** en los lanzamientos pierde 6,3 / 5,0 / 5,7 %.
- **Cómo se buscó:** se duplica la cantidad hasta el colapso y después se bisecta hasta un 10 % de diferencia. Lo que queda cerca de un límite se mide tres veces y vale la mediana. Los puntos de 68 y 74 grandes se midieron una sola vez, porque ninguno quedó cerca del 5 % (1,4 y 12,3 %).

## 8. Adopción del renderer propio

Con los barridos hechos, la app de prueba quedó con el renderer propio como único, a 60 Hz, con las tres opciones y 160 MB de atlas. No se pasó a 120 Hz.
- **Se borró:** el cuadro dibujado con Skia (en JavaScript y en C++) y el hilo con OpenGL; las variantes A y B de la primera prueba; los dos armados anteriores (la parte de las páginas de `atlas.js` y `arm2.js`); y las opciones, los contadores y las pantallas que solo usaban ellos. JavaScript pasó de unas 8.900 a 5.300 líneas, y el motor en C++ (`SpikeFeed.h` y `SpikeFeedThread.cpp`), de 4.700 a 2.800.
- **Se quedó en JavaScript** la preparación de los posts (`prep.js` y el resto de `atlas.js`), porque es la fuente con la que se compara la de C++. También las opciones que se probaron y no se adoptaron, apagadas.
- **Skia sigue** para dibujar las cajas del atlas, como estaba previsto.
- **Las pruebas anteriores no se pueden repetir con esta app.** La de antes, con su código, quedó en `C:/sn-antes-adopcion`: la carpeta de trabajo no está en git.

La app nueva contra la de antes (fase `p14f`):

| Comparación | Aprueba | Resultado |
|---|---|---|
| La cuenta de las animaciones y del Fondo en C++ contra JavaScript | sí | 600 comparaciones, ninguna mal |
| Los números de la preparación en C++ | sí | ningún post ni caja distintos |
| La imagen contra las 24 capturas de la app de antes | sí | 1 píxel con más de 1 nivel en total, ninguno con más de 3 y ninguna recta |
| Los tests en la computadora | sí | 35 de 35 |
| El rendimiento, en las tres feeds | sí | cumple todo y no empeora (abajo) |

El rendimiento se midió el 25 de diciembre (fase `p14g`): una corrida de nuevos y vistos por feed, después de una de calentamiento que no cuenta, desenchufado, sin otras apps, con la batería en 73 % y a 30 °C. Los cuadros perdidos y la GPU media, contra la app de antes (en Varios y Toda extrema, la mediana de 3 corridas; en Mezclada, 1):

| Feed | Posts | Perdidos, antes | Perdidos, ahora | GPU, antes (ms) | GPU, ahora (ms) |
|---|---|---|---|---|---|
| Varios | nuevos | 3,0 % | 0,9 % | 12,2 | 12,1 |
| | vistos | 1,2 % | 0,9 % | 12,1 | 11,8 |
| Toda extrema | nuevos | 1,9 % | 0,9 % | 11,8 | 11,6 |
| | vistos | 1,0 % | 0,5 % | 11,8 | 11,7 |
| Mezclada | nuevos | 0,2 % | 0,2 % | 9,0 | 9,0 |
| | vistos | 0,3 % | 0,1 % | 9,1 | 9,0 |

- **Ningún post esperó su borrador,** ninguno entró vacío y no hubo desapariciones.
- **No se puede decir que ahora vaya mejor:** es una corrida por feed, y el celular estaba 2 °C más frío que antes. La GPU tarda lo mismo.
- **No se repitieron** los lanzamientos ni los barridos.

## Lo que se hizo distinto del documento
- **El orden:** la segunda tanda se corrió aunque la primera no cumplió, como pedía el documento.
- **El gesto** usa la pausa de 1,4 segundos de los lanzamientos de siempre.
- **Las feeds de 60 posts** se usan en "nuevos y vistos". Los tres gestos y la imagen siguen con las de 30, para poder compararlos.
- **La verificación de las dos** hace 60 segundos de ida y vuelta antes de las capturas, no 3 minutos.
- **Las mayúsculas y las iniciales** se calculan en JavaScript y viajan hechas en el JSON: necesitan tablas de Unicode que C++ no tiene a mano.
- **Una preparación adelantada en C++** va de a una mientras haya cajas dibujándose, y de a dos si los hilos están libres.
- **`prepcpp` solo vale con las opciones de la base.** Con otras, la app avisa y prepara en JavaScript.

## Cómo leerlo, fila por fila

| Si… | Qué dio |
|---|---|
| Aprueba | **Sí,** sin el cargador ni otras apps y con la mediana de 3 en Toda extrema. Tal como estaba escrita, no. |
| Cumplen las tres y las dos no | En Varios, la única feed donde se midieron las dos, **sí.** Las tres cumplen también en Mezclada, y en Toda extrema por la mediana. |
| Cumplen las dos y también las tres | No: las dos no cumplen. |
| `prepcpp` no mejora nada, o empeora | No: baja el hilo de JS a menos de la mitad en los nuevos y el tiempo sin borrador casi a cero. |
| Con las tres, los vistos cumplen y los nuevos no | No: en Varios y Mezclada cumplen los dos, y en Toda extrema también, por la mediana; un post ya visto se pasó en 1 de 3 corridas. |
| `prepcpp` baja el hilo de JS y los borradores se demoran | No: ninguna demora de más de 50 ms. No hace falta un tercer hilo. |
| Fallan también los vistos | Con las dos y el cargador, sí. Con las tres, solo un post en 1 de 3 corridas de Toda extrema. |
| Mandar los descriptores es más de un tercio del costo | Casi: 31 %. Con `prepcpp` desaparece. |
| Preparar tarda mucho más en los núcleos chicos | No se puede decir: casi nada corrió ahí. |
| Adelantar demora borradores | En JavaScript, sí. En C++, no. |
| A 120 Hz, Mezclada pierde menos del 5 % y ningún post pasa los 100 ms | **Sí,** en una corrida. Pero la GPU explica pocos de los cuadros perdidos. |
| A 120 Hz aparecen posts atrasados que a 60 no | No. |

## Recomendación
- **Quedarse con `prepguarda`, `prepantes` y `prepcpp`.** La preparación en el servidor no hace falta para 60 Hz.
- **Cambiar la condición de las próximas pruebas:** desenchufado, con más del 50 % de batería y las otras apps cerradas. Los resultados anteriores se midieron con el cargador, y sus cuadros perdidos pueden estar inflados.
- **Seguir con lo que el documento prevé si aprueba:** los barridos y la adopción del renderer propio están hechos (ver "8. Adopción del renderer propio"). Falta pasar a 120 Hz.
- **No hace falta un límite de elementos por post a 60 Hz por ahora:** los límites medidos son altos. Si algún día se pone uno, para los elementos grandes conviene contar el lugar en el atlas y no solo los cuadros.
- **Tener en cuenta el margen de Toda extrema:** una racha de trabajo ajeno todavía puede dejar un post sin su borrador más de 100 ms. Como el borrador de Toda extrema tarda, empezarlo antes daría más margen.
