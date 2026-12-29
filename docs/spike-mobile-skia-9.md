# Novena prueba: arreglos y menos fragmentos

> Parte del informe de las pruebas de rendimiento de la app mobile. El índice, con todas las pruebas, está en `docs/spike-mobile-skia.md`. El código y los resultados crudos están en la rama `spike/mobile-skia`.

16 y 17 de diciembre de 2026, Moto g84 (Adreno 619, Vulkan 1.1), por depuración inalámbrica. Es la fase `p9` de `tools/t3/run3.mjs`. Los resultados están en `apps/mobile/results/t9/` de la rama `spike/mobile-skia`: las tablas completas en `resumen-9.md`, las imágenes de la verificación en `imagenes/` y `imagenes-web/`, las corridas apartadas en `al45/` y las capturas de Snapdragon Profiler en `sdp/` (con su resumen, `sdp/resumen-sdp.md`).
- **Condiciones:** con el cargador puesto en todas las corridas. Los pasos 1, 3 y 4 se corrieron con la batería entre el 90 y el 100 % y de 30,9 a 34,0 °C. El paso 2 (Mezclada) y los conteos de los Ejemplos, Mezclada y Toda extrema se corrieron antes, con la batería entre el 24 y el 37 % y de 37,6 a 39,2 °C (ver "Lo que se hizo distinto del documento").
- **Cómo se corrió:** los pasos 0 a 4 del documento. El paso 5 (barridos) no se corrió, porque Toda extrema no llegó a 60 fps. Las capturas con Snapdragon Profiler se hicieron al final, a mano.
- **Corridas que no valen:** una corrida en la que más de 2 posts entran en pantalla sin nada armado no vale (los posts vacíos suben los fps), y se repite después de 5 minutos, hasta 3 veces. Se repitieron 7 corridas por eso; Toda extrema con todas juntas a 60 Hz tuvo 4 posts vacíos (de 25) en los 3 intentos y queda marcada. Además, se apartaron 23 corridas de los pasos 3 y 4 hechas con la batería al 45 %: en ellas se armaban mucho más lento los posts (de 500 a 800 ms, contra unos 200) y en Varios entraban vacíos casi todos.

Nombres de esta sección:
- **Skia:** el cuadro de Skia con `inc`, `mclip` y `prelayer`, sin el hilo propio.
- **base:** el renderer propio con `vhue`, `vlow`, `vcardc`, `vsmall` y `vlaymesh` (las tres juntas de la octava), con los arreglos 1 y 3. Desde el paso 3 lleva también `vwarm` (el arreglo 2, ver el paso 2).
- **Las partes:** `vlclear` (la pasada de capas empieza limpiando en lugar de cargar), `vknock` (las capas de 2 o 3 piezas reemplazadas por la cobertura de lo de arriba), `vdyn` (resolución dinámica con una pasada propia al final), `vdynfs` (la misma, achicando la superficie con `setFixedSize`), `vsplit` (cada pedazo con el programa más barato) y `vrs` (sombreado variable).
- **Todas juntas:** la base con las partes que bajan la GPU en Toda extrema y en Varios: `vdynfs` (y `vwarm`, que ya está en la base).

## En pocas palabras
- **No aprueba, por poco.** Con todas juntas, a 60 Hz, Mezclada va a 59,9 fps con 0,2 % de cuadros perdidos, y Toda extrema a 57,7 fps con 3,8 % (por debajo del 5 %, pero sin llegar a 60). La verificación no aprueba con el criterio estricto: `vlclear` cambia 9 píxeles en 1 nivel en una captura y `vknock` cambia los bordes de las piezas.
- **Mezclada queda resuelta:** los cuadros perdidos después de las subidas eran programas de la GPU que se creaban mientras se deslizaba (de 2 a 3 s por corrida de 30 s). Con `vwarm` (los programas creados al empezar, con la caché de pipelines) no se crea ninguno y Mezclada pasa de 48 a 51 fps a 59,9.
- **Solo una parte baja la GPU en las dos feeds:** `vdynfs`, −0,7 ms en Toda extrema y −1,1 en Varios. Pero pasa el 97 al 99 % de los cuadros a 0,9 de la resolución: no es una red para los picos, es una resolución más baja casi siempre.
- **Las demás no:** `vlclear` no cambia la pasada de capas (+0,2 ms); `vknock` reemplaza el 70 % de las capas y baja la pasada de capas a la mitad, pero sube más la principal (en total, +0,5 y +0,8 ms); `vsplit` sube la GPU (+0,3 y +0,7); `vdyn`, con su pasada propia, baja en Toda extrema y sube en Varios. El Moto g84 no tiene sombreado variable.
- **La memoria no era lo que pesaba.** Con Snapdragon Profiler, la base mueve 1,6 GB/s entre lectura y escritura, contra los 5 GB/s que se estimaban: el Adreno ya comprimía lo vacío. Lo que limita la GPU son las cuentas del shader: las ALU trabajan dos tercios del tiempo, y las esperas de memoria y de texturas son mínimas.
- **Un cuarto de los fragmentos no pinta nada:** en la pasada principal de Toda extrema y Varios, el 25 %, casi todo en las partes transparentes de las cajas del atlas. Pasa el 15 % que el documento pone como límite.
- **A 120 Hz, solo las feeds livianas:** los Ejemplos a 113,7 fps y Mezclada a 109,2 (4,7 % perdidos); Toda extrema a 68,7 y Varios a 61,3.
- **Skia sigue con la GPU más baja** (10,5 a 10,8 ms en Toda extrema, contra 12,8 de todas juntas), pero va a 52 a 53 fps con 7 a 13 % de cuadros perdidos, por su CPU.

## Verificación

| Comparación | Criterio | Aprueba | Peor caso |
|---|---|---|---|
| base y cada opción, contra Skia (bordes) | fuera de lo desenfocado, como mucho 0,5 % de los píxeles con más de 8 niveles | 54 de 54 | 0,006 % fuera de lo desenfocado (`vdyn` a 0,9, Mezclada a 10 %) |
| la cuenta en C++ contra `animOut()` | 1 × 10⁻⁴ | 600 de 600 | 1,3 × 10⁻⁴ (absoluta, en un valor grande) |
| shader de vértices contra la cuenta en C++ | | todas | 1,8 × 10⁻⁶ |
| `vlclear` contra la base, píxel a píxel | ningún píxel distinto | 8 de 9 | Varios a 80 %: 9 píxeles de la fila de arriba, 1 nivel |
| `vknock` contra la base, píxel a píxel | 1 nivel como mucho (2 con 3 piezas) | 0 de 9 | hasta 0,54 % de los píxeles con más de 1 nivel y 0,018 % con más de 2; máximo 19 niveles |
| las imágenes (arreglo 1), contra la web | a la vista | — | la app se ve más suave que Chrome al achicar |

- **`vknock` falla en los bordes de las piezas de arriba:** la cuenta usa la cobertura con el antialias de cada pieza, y en una línea de 1 píxel el resultado se aparta de armar la capa. Con el criterio de los bordes aprobaría (como mucho 0,005 % de los píxeles con más de 8 niveles). Hizo falta un arreglo para que alcanzara a Toda extrema: las piezas dentro de un grupo llevan el recorte del contenedor y el cuerpo no, así que ahora cada pieza de arriba aplica también ese recorte, con su máscara.
- **`vlclear`:** probablemente un texel de una capa, fuera de lo que se dibuja, que la base no limpiaba.
- **La comparación con la web es a la vista** (capturas lado a lado), no píxel a píxel.
- **El documento dice que si falla, se para.** La prueba siguió igual, y el resumen la da por no aprobada.

## 1. Diagnósticos

### Los fragmentos que no pintan nada
Con el shader que cuenta (sin `vhue`, como en la octava), en pantallas por cuadro. "Fuente transparente" es dentro de la tarjeta y de las máscaras, pero con la caja del atlas transparente en ese píxel.

| Feed | Pasada | Todos | No pintan nada | Fuera de la tarjeta | Máscara en 0 | Fuente transparente |
|---|---|---|---|---|---|---|
| Ejemplos | principal | 5,69 | 1,13 (20 %) | 0,01 | 0,02 | 1,10 |
| Mezclada | principal | 5,36 | 0,82 (15 %) | 0,00 | 0,05 | 0,77 |
| Mezclada | capas y baja | 0,32 | 0,06 | 0,00 | 0,02 | 0,04 |
| Toda extrema | principal | 12,01 | **3,01 (25 %)** | 0,00 | 0,25 | 2,75 |
| Toda extrema | capas y baja | 2,07 | 0,53 | 0,00 | 0,26 | 0,27 |
| Varios | principal | 12,17 | **3,05 (25 %)** | 0,01 | 0,18 | 2,86 |
| Varios | capas y baja | 1,51 | 0,35 | 0,00 | 0,19 | 0,15 |

- **Casi todo es fuente transparente:** las cajas del atlas son rectángulos (o las mallas de `vlaymesh` en las capas), y lo transparente de cada una igual se pinta. `vcardc` ya saca casi todo lo de fuera de la tarjeta.
- **El techo de `vsplit`** (lo que calculan las variantes y no hacía falta, con el modelo de costo de la octava): 0,72 ms en Toda extrema y 0,79 en Varios, casi todo el atlas de un canal leído donde da 1. Pasa de 0,5 ms, así que se midió.

### El Fondo
Pantallas por cuadro, de las corridas cronometradas de la base.

| Feed | Desenfocado | Nítido | Texturas | A baja resolución | Animado o con pasos |
|---|---|---|---|---|---|
| Ejemplos | 1,80 | 1,02 | 0,69 | 0,02 | 1,65 |
| Mezclada | 1,58 | 0,48 | 0,31 | 0,53 | 0,50 |
| Toda extrema | 3,73 | 0 | 0 | 2,54 | 3,18 |
| Varios | 4,98 | 0 | 0 | 1,69 | 4,27 |

- **En Toda extrema y Varios, el Fondo es todo desenfocado,** y la mayor parte de lo que no va a baja resolución se está transformando.
- **Corregido el 17 de diciembre:** "Desenfocado" es solo lo que se pinta a resolución completa. Lo que va a baja resolución se cuenta aparte, no adentro (en `SpikeVk.h`, los tramos que van a baja resolución no suman a "Desenfocado"). Así que a baja resolución va el 40 % de lo desenfocado en Toda extrema (2,54 de 6,26 pantallas) y el 25 % en Varios (1,69 de 6,67), no dos tercios y un tercio como decía antes este informe. Ver "7. Revisión de los datos crudos".

### Lo demás
- **Sombreado variable:** el Adreno 619 no tiene `VK_KHR_fragment_shading_rate`. `vrs` no se midió.
- **Capas:** 22,4 por cuadro en Toda extrema y 32,3 en Varios. El contador de cuántas tienen 2 y cuántas 3 piezas no sirve (da exactamente la mitad cada uno en las dos feeds); lo que sí se sabe es cuántas reemplaza `vknock`: 15,7 en Toda extrema (el 70 %) y 23,0 en Varios (el 71 %).
- **La memoria de la GPU (arreglo 3):** en Toda extrema, de 378 a 337 MB (las páginas de capas, de 6 a 4: de 122 a 81 MB). Lo que informa Android para los gráficos casi no cambia (149 y 147 MB).
- **16 bits:** el Adreno 619 tiene `shaderFloat16` (`VK_KHR_shader_float16_int8`).

## 2. Mezclada: los cuadros perdidos después de las subidas
3 corridas de 30 s con lanzamientos de cada una. Se corrieron con la batería al 33 a 37 % y de 37,6 a 38,7 °C, salvo una de `vfast`, repetida al 91 % por posts vacíos.

| Corrida | fps | Perdidos | Programas creados por cuadro | ms creando programas por cuadro | Perdidos en los cuadros con programas nuevos |
|---|---|---|---|---|---|
| base | 48,0, 48,0, 51,1 | 8,1 a 9,1 % | 0,014 | 1,4 a 1,7 | 127 a 156 |
| `vocc` | 52,2, 53,0, 47,7 | 8,7 a 8,9 % | 0,002 | 0,2 a 0,3 | 15 a 29 |
| `vmesh2` | 49,3, 48,8, 47,1 | 11,0 a 13,9 % | 0,014 | 1,5 a 1,7 | 131 a 148 |
| `vfast` | 49,4, 59,6 (al 91 %), 49,0 | 0,6 a 9,9 % | 0,012 a 0,014 | 0,1 a 1,8 | 8 a 160 |
| `vwarm` | 53,8, 56,1, 55,4 | 6,5 a 7,8 % | 0 | 0 | 0 |

- **Lo que se perdía era crear programas de la GPU** (pipelines) la primera vez que se usaba una combinación: cada uno tarda unos 100 ms. `vocc` lo evitaba en parte porque usa menos combinaciones; eso explica lo que se vio en la octava.
- **`vwarm` lo evita del todo:** crea al empezar los programas de todas las combinaciones, con la caché de pipelines (la segunda vez es casi instantáneo). Pasó a la base para los pasos siguientes. Con la batería llena, Mezclada con todas juntas va a 59,9 fps (paso 4).

## 3. Cada parte por separado (60 Hz, 10 s)
GPU media y p95, pasadas (medias) y CPU del hilo de render, en ms. La diferencia es contra la base de la misma feed.

### Toda extrema

| Corrida | fps (perdidos) | GPU media / p95 | Diferencia | principal | capas | CPU | llamadas |
|---|---|---|---|---|---|---|---|
| Skia | 53,3 (11,1 %), 52,4 (12,6 %), 52,1 (13,1 %) | 10,5 a 10,8 / 12,4 a 12,5 | | | | | 107 a 109 |
| base | 56,6 (5,7 %) | 13,83 / 17,73 | | 9,51 | 3,35 | 15,9 | 191 |
| `vlclear` | 56,5 (5,9 %) | 14,02 / 17,87 | +0,19 | 9,49 | 3,59 | 16,7 | 192 |
| `vknock` | 56,4 (6,0 %) | 14,30 / 18,07 | +0,47 | 11,55 | **1,81** | 16,6 | 207 |
| `vdyn` | **58,1 (3,2 %)** | 13,42 / 16,80 | −0,41 | 9,15 | 3,33 | 16,8 | 188 |
| `vdynfs` | 57,2 (4,7 %) | **13,11** / 16,35 | **−0,72** | 8,59 | 3,55 | 15,6 | 192 |
| `vsplit` | 55,7 (7,2 %) | 14,15 / 18,28 | +0,32 | 9,93 | 3,30 | 17,2 | 185 |

### Varios

| Corrida | fps (perdidos) | GPU media / p95 | Diferencia | principal | capas | CPU | llamadas |
|---|---|---|---|---|---|---|---|
| Skia | 38,9 (7,3 %), 46,6 (23,4 %), 55,7 (7,1 %) | 9,5 a 9,9 / 10,3 a 11,0 | | | | | 182 |
| base | 56,6 (5,6 %) | 14,43 / 16,65 | | 10,24 | 3,30 | 17,0 | 287 |
| `vlclear` | 56,2 (6,3 %) | 14,34 / 16,83 | −0,09 | 10,05 | 3,41 | 16,2 | 285 |
| `vknock` | 53,2 (11,9 %) | 15,27 / 18,82 | +0,84 | 12,40 | **1,94** | 18,6 | 301 |
| `vdyn` | 54,7 (8,9 %) | 14,55 / 17,45 | +0,12 | 10,24 | 3,39 | 17,7 | 289 |
| `vdynfs` | **58,5 (2,5 %)** | **13,30** / 15,54 | **−1,13** | 9,07 | 3,37 | 12,4 | 282 |
| `vsplit` | 54,6 (9,0 %) | 15,11 / 17,91 | +0,68 | 11,00 | 3,24 | 17,6 | 280 |

- **La columna CPU** es lo que tarda el cuadro en el hilo de render, con la espera a la GPU y a la pantalla; cuando la GPU limita, se acerca al tiempo del cuadro. Lo que trabaja de verdad (nodos, grabar, enviar y presentar) anda en 6 a 7,5 ms. En Skia es la CPU del hilo de UI (11,4 a 14,8 ms).
- **`vlclear`:** las vueltas de la pasada de capas no cargan nada (3,6 a 3,9 por cuadro, 0 que tengan que cargar), y la pasada de capas no baja.
- **`vknock`:** la pasada de capas baja a la mitad (de 3,35 a 1,81 ms), pero la principal sube más (de 9,51 a 11,55): las piezas de abajo leen el atlas de las de arriba, y hay más llamadas (de 191 a 207).
- **`vdyn` y `vdynfs`:** pasan casi todos los cuadros a 0,9 (`vdyn`, el 100 %; `vdynfs`, el 97 y el 99 %). Un cambio de resolución tarda unos 30 ms con `vdyn` y unos 90 con `vdynfs` (recrea las imágenes de la pantalla), pero `vdynfs` casi no cambia: 4 y 2 veces por corrida.
- **`vsplit` casi no se aplica:** solo se separan los pedazos grandes (de 64 px o más), y quedan 0,3 cajas por cuadro en Toda extrema y 0,9 en Varios. Así que lo que sube la GPU no es por los pedazos.
- **Skia en Varios** varía mucho: en la primera corrida, la pantalla recibió menos cuadros que los que hizo el hilo de UI (38,9 fps con 55,5 en el hilo de UI), y no fue por posts vacíos.

## 4. Todas juntas (30 s, con lanzamientos)
La base con `vdynfs` (y `vwarm`).

| Feed | 60 Hz: fps (perdidos) | GPU media / p95 | principal / capas | 120 Hz: fps (perdidos) | GPU media / p95 |
|---|---|---|---|---|---|
| Ejemplos | 59,9 (0,2 %) | 8,96 / 9,73 | 8,42 / 0 | 113,7 (1,9 %) | 5,53 / 6,29 |
| Mezclada | **59,9 (0,2 %)** | 9,14 / 12,50 | 7,51 / 0,96 | 109,2 (4,7 %) | 5,90 / 8,01 |
| Toda extrema | **57,7 (3,8 %)** | 12,78 / 16,41 | 8,47 / 3,41 | 68,7 (42,7 %) | 12,44 / 15,87 |
| Varios | 58,1 (3,2 %) | 13,67 / 15,69 | 9,32 / 3,46 | 61,3 (48,9 %) | 14,07 / 16,46 |

- **Toda extrema a 60 Hz** queda marcada por posts vacíos (4 de 25 en los tres intentos), pero los tres intentos dan lo mismo: 56,9, 57,6 y 57,7 fps, con 5,2, 4,0 y 3,8 % de cuadros perdidos.
- **La media y el p95 de la GPU ya entran en los 16,7 ms** en Toda extrema y Varios, y los fps no llegan a 60. Faltan unos pocos cuadros largos por segundo.
- **A 120 Hz,** la GPU de Toda extrema (12,4 ms) sigue lejos de los 8,3.
- **La memoria** queda entre 275 y 474 MB (PSS máxima), contra 507 a 585 de Skia.

## 5. Barridos
No se corrieron: el documento los pide solo si Toda extrema llega a 60 fps con menos del 5 % de cuadros perdidos.

## 6. Snapdragon Profiler
Toda extrema a 60 Hz, deslizando sin medir (`p9sdp`), con la base y con `vlclear`, con la batería al 100 %. Las capturas las hizo Claude manejando el profiler en la PC.

| Contador (Realtime, medias) | base | `vlclear` |
|---|---|---|
| GPU ocupada | 86,4 % | 86,5 % |
| Bytes leídos por segundo | 958 MB/s | 914 MB/s |
| Bytes escritos por segundo | 652 MB/s | 637 MB/s |
| Shaders ocupados | 78,7 % | 76,8 % |
| Tiempo con las ALU trabajando | 66,6 % | 66,6 % |
| Shaders esperando | 14,4 % | 14,2 % |
| Esperas de textura | 2,85 % | 2,80 % |
| Esperas de la memoria del sistema | 0,08 % | 0,08 % |
| Instrucciones de fragmentos por segundo, 32 bits | 47 300 millones | 46 000 millones |
| Instrucciones de fragmentos por segundo, 16 bits | 396 millones | 396 millones |

- **La memoria se mueve mucho menos que lo estimado:** 1,6 GB/s entre lectura y escritura, contra unos 5 GB/s (85 MB por cuadro). Según "Cómo leerlo", el Adreno comprimía lo vacío. `vlclear` baja la lectura un 5 % y no cambia la GPU.
- **Lo que limita son las cuentas:** las ALU trabajan dos tercios del tiempo y casi no hay esperas. Son unas 20 instrucciones por fragmento (contando la pasada principal y la de capas).
- **Casi todas las instrucciones son de 32 bits** (el 99 %). Es lo esperable: la base no usa `mediump`, que está solo en los shaders de `vfast` (corregido el 23 de diciembre; antes decía que la base lo declaraba en buena parte). En la octava, en el modelo de costo, `mediump` fue más lento que 32 bits en este driver. Lo que no se probó es pedir 16 bits de forma explícita (`float16_t`, con `shaderFloat16`), que el Adreno hace al doble de velocidad.
- **Trace y Snapshot no anduvieron** en esta tanda (Trace anduvo después: ver "8. Trace con Snapdragon Profiler"). La capa del profiler se carga en la app y registra los command buffers, pero el Trace termina sin datos ("No process metrics collected"), y el Snapshot se queda más de 4 minutos recibiendo y no termina. Así que no hay tiempos por llamada ni registros por variante del shader. Se anotó y se siguió, como dice el documento.

## 7. Revisión de los datos crudos (17 de diciembre)
La hizo el modo Claude sobre los JSON de `results/t9/` y el código, sin corridas nuevas.

### Dónde se pierden los cuadros
Las corridas de 10 s a 60 Hz del renderer propio sumadas (7 de Toda extrema y 6 de Varios). Los cuadros perdidos son los que cuenta el hilo de render. "Después de una subida" es un cuadro que sigue a uno que escribió en el atlas.

| Feed | Cuadros | Parte de los cuadros | Parte de los perdidos | Se pierde |
|---|---|---|---|---|
| Toda extrema | durante la transformación del Fondo | 58 % | 90 % (211 de 234) | 8,4 % |
| | el resto | 42 % | 10 % | 1,4 % |
| | después de una subida | 36 % | 44 % (102 de 234) | 6,7 % |
| | sin subida | 64 % | 56 % | 4,9 % |
| Varios | durante la transformación del Fondo | 71 % | 79 % (219 de 276) | 8,4 % |
| | el resto | 29 % | 21 % | 5,6 % |
| | después de una subida | 40 % | 44 % (122 de 276) | 8,3 % |
| | sin subida | 60 % | 56 % | 7,2 % |

- **En Toda extrema, la transformación separa mucho más que las subidas:** con ella se pierde 6 veces más que sin ella; después de una subida, 1,4 veces más que sin subida. En Varios la diferencia es chica (1,5 y 1,2 veces).
- **Las dos cosas se superponen** (los posts nuevos se suben mientras se pasa de uno a otro), y la app no las cuenta cruzadas. Lo que se puede asegurar es un mínimo: en Toda extrema, 109 de los 234 perdidos (47 %) caen en la transformación y no después de una subida; en Varios, 97 de 276 (35 %).
- **No prueba la causa.** Durante la transformación pasa también otra cosa: hay dos posts en pantalla a la vez. Además, los hilos de armado trabajan aunque ese cuadro no suba nada, y eso no se registró. Lo separa la décima prueba.
- **Se pierden casi siempre en los mismos lugares:** en las corridas de Toda extrema, el 70 % de los cuadros perdidos que guardan su posición (134 de 191) está entre 3000 y 3500 dp o entre 3800 y 4450 dp. La app guarda solo los primeros 30 de cada corrida.

### Lo desenfocado que no va a baja resolución
- **Las figuras del Fondo que se están transformando nunca van a baja resolución:** `walk()` marca una caja como desenfocada (`blurBox`) solo si no se transforma. Son 3,1 pantallas por cuadro en Toda extrema y 4,3 en Varios, de unas 12 en la pasada principal.
- **El diseño ya lo pedía** ("La transformación del Fondo en vivo también se dibuja en esa superficie", en "Lo desenfocado, a baja resolución") y `vlow` no lo hizo.

### Lo que los ms de la GPU no dicen
- **La frecuencia de la GPU cambia, y no se registró.** La misma feed, con la misma resolución, tarda menos a 120 Hz que a 60: los Ejemplos, 5,5 contra 9,0 ms; en la octava, Mezclada, 6,0 contra 9,2. Lo más probable es que el sistema baje la frecuencia cuando a la GPU le sobra tiempo. Los ms de dos corridas con distinta carga no se comparan directo, y los pisos medidos con el shader plano (séptima y octava) pueden estar inflados.
- **El ruido entre corridas es de 0,3 a 0,7 ms:** `vsplit` separó 0,3 y 0,9 cajas por cuadro (casi nada) y aun así dio +0,32 y +0,68 ms. Las diferencias de `vlclear`, `vdyn` y `vsplit` están dentro de eso; `vdynfs` queda apenas afuera. Cada parte se midió una sola vez.

### La CPU del hilo de render
Trabajo de cada cuadro (nodos, grabar y enviar), sin la espera. "Presentar" va aparte porque en parte es esperar un búfer libre. Media, en ms, con todas juntas.

| Feed | 60 Hz: trabajo | presentar | 120 Hz: trabajo | presentar |
|---|---|---|---|---|
| Ejemplos | 1,5 | 0,4 | 1,2 | 2,7 |
| Mezclada | 1,9 | 0,5 | 1,8 | 2,8 |
| Toda extrema | 3,5 | 1,5 | 4,3 | 9,4 |
| Varios | 5,1 | 1,9 | 6,0 | 9,6 |

Los "6 a 7,5 ms" del paso 3 incluyen presentar. La CPU y la GPU trabajan en paralelo (hay dos cuadros en vuelo), así que sus tiempos no se suman.

## 8. Trace con Snapdragon Profiler (17 de diciembre)
Trace sí anda en este celular. Lo hizo andar el usuario: la versión depurable, el celular por USB, el profiler conectado antes de abrir la app, la app abierta a mano y no con el corredor, y solo "Rendering Stages" marcado. No se sabe cuál de esas cosas fallaba antes. Capturas de 5 s en Toda extrema a 60 Hz, con la base y `vwarm`, la app quieta y sin señales de subidas. Los CSV están en `results/t9/sdp/`, y el resumen sale de `tools/t3/etapas.py`.

| GPU por cuadro (ms, medias) | A: a mitad de una transformación | B: el mismo lugar, con `nomorph` | Diferencia |
|---|---|---|---|
| **Total** | **17,97** | **12,48** | **+5,49** |
| principal | 13,00 | 7,98 | +5,03 |
| suave (desenfoque en vivo) | 1,26 | 0 | +1,26 |
| baja resolución | 0,18 | 0,86 | −0,68 |
| capas | 3,52 | 3,64 | −0,12 |
| Cuadros de más de 16,7 ms | 88 % | 0 % | |
| fps (perdidos) | 43,8 (27 %) | 60,0 (0 %) | |

- **La transformación sola alcanza para perder cuadros.** Son los mismos posts en el mismo lugar y no se carga nada: ni la carga ni tener dos posts a la vista lo explican. La pasada de capas da casi lo mismo en las dos, así que la frecuencia de la GPU es comparable.
- **Es lo que ataca `vlowm`:** con la transformación, la pasada de baja resolución casi se vacía y la principal crece en todos los mosaicos por igual, unos 0,25 ms cada uno.
- **Una carga de memoria que no hace falta:** las pasadas del desenfoque en vivo traen de la memoria 0,43 ms por cuadro, porque limpian solo una parte de su textura.
- **Por qué `vlclear` no servía:** la pasada de capas no carga nada de la memoria. La GPU la dibuja directo, sin mosaicos.
- **Pasarse un poco cuesta mucho:** en A, la GPU se pasa 1,3 ms del presupuesto, pero después queda parada unos 4,6 ms por cuadro, y se pierden más cuadros que los que explica el exceso.
- **Otro par de capturas,** en otro lugar: a mitad de una transformación, 16,8 ms y 8,0 % perdidos; con un post centrado, 12,6 ms y ninguno.
- **Límites:** son dos lugares de una feed, con la app quieta, la versión depurable y el profiler, que también frena. No dice cuánto suma la carga al deslizar.

## Lo que se hizo distinto del documento
- **`vwarm` no estaba en el documento.** El paso 2 mostró que lo que se perdía en Mezclada era crear programas, no las subidas, y lo que lo evita es crearlos antes: pasó a la base desde el paso 3.
- **El paso 2 y tres de los conteos se corrieron con la batería baja** (24 a 37 %) y el celular caliente. Los conteos no dependen de la velocidad, y el diagnóstico del paso 2 (programas creados) tampoco; las diferencias de fps de Mezclada en ese paso, sí. El conteo de Varios se repitió con la batería llena porque 7 de sus 8 posts habían entrado vacíos.
- **La regla de los posts vacíos** no está en el documento: la agregó la implementación cuando el usuario notó que, con la batería baja, los posts no llegaban a armarse.
- **Todas juntas lleva solo las partes que bajan la GPU en las dos feeds,** como dice el paso 4, con `vdynfs` en lugar de `vdyn` (no se usan las dos juntas).
- **`vdyn` no empieza un paso abajo con un post caro en pantalla.**
- **`vknock` solo reemplaza capas cuyas piezas son todas de la forma más simple** (una caja del atlas con su tono), y necesitó el arreglo del recorte del contenedor (ver "Verificación").
- **`vsplit` separa solo pedazos de 64 px o más.**
- **La verificación no aprobó y la prueba siguió** (ver "Verificación").
- **Los barridos no se corrieron.**

## Cómo leerlo, fila por fila
| Si… | Pasó | Entonces… |
|---|---|---|
| `vlclear` baja la pasada de capas más de 1 ms | No: la sube 0,1 a 0,2 ms. | — |
| `vlclear` casi no la baja | Sí. Snapdragon Profiler lo confirma: la memoria se mueve un tercio de lo estimado. | El Adreno ya comprimía lo vacío. Queda `vknock`. |
| `vknock` alcanza a la mayoría de las capas y baja la GPU | Alcanza al 70 %, pero sube la GPU (+0,5 y +0,8 ms). | No se queda. |
| Los fragmentos que no pintan nada pasan del 15 % de la pasada principal | Sí: 25 % en Toda extrema y Varios, casi todo fuente transparente. | Se recorta en la CPU donde están, con la regla de pocas piezas. |
| El dispositivo no tiene sombreado variable | No lo tiene. | Se anota: queda para iOS y los celulares que lo tengan. |
| `vdyn` lleva el p95 por debajo de 16,7 ms sin pasar la mayor parte del tiempo a 0,9 | `vdynfs` lleva el p95 a 16,35 y 15,54, pero pasa el 97 al 99 % del tiempo a 0,9. `vdyn`, a 16,80 en Toda extrema. | No se cumple: no es una red para los picos. |
| El techo de `vsplit` es menor que 0,5 ms | No: 0,72 y 0,79. | Se midió. |
| `vsplit` baja la GPU pero la CPU pasa de 4 ms | No baja la GPU (y separa muy pocos pedazos). | — |
| Todas juntas llegan a 60 fps en Toda extrema | No: 57,7. | — |
| No llegan | | Lo decide el modo Claude, con el desglose del Fondo y los fragmentos que quedan (arriba). |

## Recomendación (novena prueba)
1. **Quedan `vwarm` y los arreglos 1 y 3.** `vwarm` resuelve Mezclada (59,9 fps a 60 Hz); el arreglo 3 ahorra 40 MB de la GPU; el 1 suaviza las imágenes.
2. **No quedan `vlclear`, `vknock` ni `vsplit` como están.** Ninguna baja la GPU. `vrs` no se puede en este celular.
3. **`vdynfs` es una decisión de producto, no de rendimiento:** baja la GPU 0,7 a 1,1 ms y da los mejores fps, pero porque dibuja casi siempre a 0,9 de la resolución. Si se acepta esa resolución, es más simple fijarla que hacerla dinámica; si no, no se usa.
4. **El renderer propio queda muy cerca a 60 Hz:** Toda extrema a 57,7 fps con 3,8 % de cuadros perdidos, y la GPU dentro del presupuesto en la media y en el p95. Supera a Skia en fps en Toda extrema y Varios, con la GPU 2 a 4 ms por encima.
5. **Lo que sigue, por lo que dicen los diagnósticos:**
   - **Las cuentas, no la memoria:** la GPU está ocupada calculando, casi todo en 32 bits. Pedir 16 bits de forma explícita es lo único de la precisión que no se probó.
   - **El 25 % de los fragmentos no pinta nada,** casi todo lo transparente de las cajas del atlas. Según "Cómo leerlo", se recorta en la CPU con pocas piezas; `vmesh2`, que hacía algo parecido con muchas, subió la GPU en la octava.
   - **El Fondo de Toda extrema y Varios es todo desenfocado** (6,3 y 6,7 pantallas), y a baja resolución va solo el 40 % y el 25 % (corregido: ver "7. Revisión de los datos crudos").
6. **A 120 Hz, solo los Ejemplos y Mezclada** (113,7 y 109,2 fps). Toda extrema no entra (12,4 ms contra 8,3).
7. **Si se adopta el renderer propio y cómo seguir lo decide el modo Claude.** El límite por post sigue siendo el último recurso.

**Lo que se decidió después (17 de diciembre):** una décima prueba corta, con un solo cambio: lo que se transforma en el Fondo, también a baja resolución (`vlowm`). `vlclear`, `vknock`, `vsplit` y `vrs` se descartan, y `vdynfs` queda afuera. Ver "Décima prueba de rendimiento" en `docs/tecnologia.md`.

## Qué falta
- **Por qué no anduvo Snapshot** con el renderer propio.
- **16 bits explícitos** (`float16_t`) en el shader de píxeles, medidos en el modelo de costo y en el cuadro.
- **Los bordes de `vknock`** y los 9 píxeles de `vlclear`, si alguna de las dos se usa.
- **El paso 2 con la batería llena,** si hace falta comparar los fps de Mezclada entre partes (el diagnóstico no cambia).
- **El contador de capas de 2 y de 3 piezas.**
- **Los barridos,** cuando Toda extrema llegue a 60 fps.
- **Metal no se hizo.**
