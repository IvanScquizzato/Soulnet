# Prueba rápida: qué consume (antes de la cuarta prueba)

> Parte del informe de las pruebas de rendimiento de la app mobile. El índice, con todas las pruebas, está en `docs/spike-mobile-skia.md`. El código y los resultados crudos están en la rama `spike/mobile-skia`.

> La prueba definida en "Prueba rápida: qué consume" de `docs/tecnologia.md`. Se corrió el 9 de diciembre de 2026 en el mismo Moto g84, con depuración inalámbrica, sin cable y con la batería entre el 92 % y el 80 %. Son 13 corridas de 30 s, más la verificación. Los resultados están en `apps/mobile/results/t4q/` de la rama `spike/mobile-skia`, con las tablas en `resumen.md` y las trazas al lado.

## Antes de medir
- **El tiempo de la GPU en el camino de C++** ya se medía, con y sin el hilo propio: lo que se le agregó a Skia en la tercera prueba abre la consulta de cada cuadro y la cierra antes del swap. Se usó tal cual.
- **`tiny` y `frozen` en C++.** `tiny` dibuja todo a un cuarto del ancho y del alto, con y sin el hilo propio. `frozen` deja quietas las animaciones por tiempo: con `inc`, lo que depende del tiempo se recalcula solo si cambia el scroll.
- **Resumen de la traza para todos los hilos** (`tools/t3/atrace.py`): las secciones `sn.*` de cualquier hilo, el tiempo en CPU de cada hilo, qué parte corrió en los núcleos grandes, la frecuencia media mientras corría y la recolección de basura. Cada corrida trae además la recolección de Hermes (cantidad y ms, de `HermesInternal`), en el runtime de JS y en el del hilo de UI.
- **Trazas automáticas.** La fase graba 10 s de atrace en texto, para el resumen, y después 10 s de Perfetto, con FrameTimeline, para `ui.perfetto.dev`. No se pueden grabar las dos a la vez.
- **La verificación falló la primera vez.** La cuenta en C++ daba distinto que `animOut()` en 237 de 600 casos, con una diferencia de hasta 0,11. La causa: las duraciones de las animaciones llegaban a C++ como `float`, y en `t / duración`, con `t` grande, el redondeo corre la fase. Ahora los parámetros de las animaciones viajan y se guardan en `double`. Con eso pasa: 0 fallos en 600 casos. El reordenamiento no cambia la imagen en ninguna corrida (diferencia 0).

## Un error de la medición: la pantalla, con el hilo propio
Con el hilo propio, el conteo de la pantalla (SurfaceFlinger) **no sirve**:
- En Toda extrema a 60 Hz, el script midió la capa de la ventana principal y no la de la SurfaceView donde se dibuja la feed. Esa capa la actualizan las vistas de React Native a 60 fps, y por eso dio 57,5 fps mientras el hilo de render dibujaba 36,7 por segundo.
- A 120 Hz sí tomó la SurfaceView. Pero el búfer de `dumpsys SurfaceFlinger --latency` guarda unos 127 cuadros, y al consultarlo cada 0,7 s se pierden cuadros: da 61,9 fps con 19 % de perdidos, dos números que no cierran entre sí.

Por eso, con el hilo propio se usan los cuadros que cuenta el hilo de render (Choreographer, en `sn.render`), que coinciden con la traza (`sn.cuadro`). Para la cuarta prueba hay que medir la SurfaceView con FrameTimeline o con `--latency` a menos de 0,5 s, y solo esa capa.

## Paso 1: cuánto bajó cada cosa
fps de la app (sin el hilo propio, los del hilo de UI; con él, los del hilo de render), GPU por cuadro (mediana / p95) y el paso más largo del cuadro.

| Caso | base4 | inc | all4 (con el hilo propio) |
|---|---|---|---|
| Toda extrema, 60 Hz | 38,7 fps (35,6 % perdidos) · GPU 15,3 / 25,7 ms | **48,4 fps** (19,3 %) · GPU 14,3 / 24,3 ms · vértices 2,1 ms | 36,7 fps (38,8 %) · GPU 18,5 / 32,1 ms · vértices+tandas 9,6 ms, dibujar 5,6 ms, swap 3,2 ms |
| Mezclada, 120 Hz | 81,2 fps (32,3 %) · GPU 6,5 / 24,8 ms | **102,3 fps** (14,7 %) · GPU 6,1 / 12,2 ms · vértices 0,6 ms | 97,5 fps (18,7 %) · GPU 7,4 / 13,7 ms · vértices+tandas 1,9 ms, dibujar 2,3 ms, swap 3,5 ms |

- **Los vértices en C++, solo lo que cambia (`inc`), son la mejora clara**: +9,7 fps en Toda extrema y +21 en Mezclada a 120 Hz. Además, el p95 de la GPU baja a la mitad a 120 Hz.
- **Con todas las partes (`all4`) es peor que con `inc` solo**: la GPU pasa de 14,3 a 18,5 ms en Toda extrema. Sin el hilo propio, los "vértices" del hilo de UI solo graban el cuadro y la GPU lo dibuja después. Con el hilo propio, el mismo hilo arma y manda a la GPU, y lo que se mide como `sn.vertices+tandas` incluye el trabajo de Skia en la CPU. Las dos columnas no se comparan paso por paso, pero la GPU sí. Falta saber por qué la GPU tarda más con el hilo propio, con las mismas llamadas, capas y vértices.
- **La recolección de basura en el hilo de UI baja casi a cero con el hilo propio**: de 8 a 9 por segundo (270 a 370 ms en 30 s) a 0,1 por segundo. En el runtime de JS hay unas 4 por segundo (700 a 1000 ms en 30 s), pero ese hilo no dibuja: es el que arma los posts.

## Paso 2: qué parte del cuadro (Toda extrema, 60 Hz, all4)
| Sin… | fps de la app (perdidos) | GPU mediana / p95 | vértices+tandas | recalculados |
|---|---|---|---|---|
| (nada) | 36,7 (38,8 %) | 18,5 / 32,1 ms | 9,6 ms | 2181 |
| `tiny` (1/16 de los píxeles) | **58,6 (2,3 %)** | **5,0 / 6,9 ms** | 6,6 ms | 2293 |
| el Fondo (`nofondo`) | 43,3 (27,9 %) | 12,6 / 22,4 ms | 4,5 ms | 2303 |
| los posts (`noposts`) | **59,6 (0,7 %)** | 9,0 / 15,1 ms | 2,4 ms | 0 |
| las animaciones por tiempo (`frozen`) | 37,1 (38,2 %) | 18,2 / 30,5 ms | 10,0 ms | 1702 |
| la transformación del Fondo (`nomorph`) | 38,4 (35,9 %) | 17,0 / 28,0 ms | 4,6 ms | 2227 |

Vuelven a la frecuencia de la pantalla `tiny` y sin los posts. Dejar quietas las animaciones no cambia nada, y sacar el Fondo ayuda poco.

## Paso 3: trazas (all4)
El búfer de atrace (32 MB) alcanzó para 2,7 s en Toda extrema y 1,75 s en Mezclada, no para los 10 s pedidos: con todos los hilos y las marcas de la app, se llena enseguida. Para la cuarta prueba conviene Perfetto con más búfer y leer su traza con `trace_processor`.

- **Toda extrema, 60 Hz:** `sn.cuadro` tarda 23,8 ms de mediana y 36,3 ms en el p95, con un presupuesto de 16,7 ms. De eso, `sn.vertices+tandas` lleva 15,5 / 22,8 ms (cada llamada de dibujo es corta: 0,02 ms de mediana, pero son unas 56 por cuadro), y `sn.swap` 3,2 / 12,3 ms. El hilo `sn.render` usa el 64 % de un núcleo, un 84 % del tiempo en los grandes, a 2125 MHz de media sobre 2208 de máximo. Los tres hilos de armado (`mqt_v_js`) usan de 31 % a 36 % cada uno, la mitad del tiempo en los núcleos grandes.
- **Mezclada, 120 Hz:** `sn.cuadro` tarda 6,8 ms de mediana y 14,1 ms en el p95, con un presupuesto de 8,3 ms. `sn.render` corre el 69 % del tiempo en los núcleos grandes. Los hilos de armado usan de 41 % a 54 % cada uno, sobre todo en los núcleos chicos.
- **Recolección de basura:** el hilo `hades` de Hermes usa de 21 a 38 ms en CPU en toda la traza. No hay pausas en los hilos del cuadro.
- **La frecuencia no bajó**: la temperatura se mantuvo entre 34,8 y 35,2 °C. El sistema pone el hilo del cuadro en los núcleos grandes casi siempre.

## Veredicto
**Lo que consume es el área pintada por la GPU, sobre todo la de los posts.** En Toda extrema a 60 Hz, la GPU tarda 18,5 ms por cuadro, más que el presupuesto de 16,7 ms. Con 1/16 de los píxeles baja a 5 ms, y la feed vuelve a 58,6 fps. Sin los posts vuelve a 59,6 fps. Las animaciones (`frozen`), la transformación del Fondo, la recolección de basura, la temperatura y el reparto de núcleos no lo explican. En la tabla de "Cómo leerlo", es la fila "La GPU pasa del presupuesto y con `tiny` vuelve a la frecuencia".

A 120 Hz, en Mezclada, la GPU entra en la mediana (7,4 ms sobre 8,3) pero no en el p95 (13,7 ms), y el cuadro también se pasa en el p95. Es el mismo problema, en menor medida.

El hilo propio, por ahora, no suma. Con él, la GPU tarda más (18,5 ms contra 14,3 con `inc` solo) y los fps bajan. Lo que sí hace es dejar el hilo de UI y su recolección de basura fuera del cuadro.

## Qué conviene antes de la cuarta prueba
1. **Arreglar cómo se cuenta la pantalla con el hilo propio**: medir solo la SurfaceView, con FrameTimeline o `--latency` más seguido. Sin eso, la cuarta prueba mediría otra cosa.
2. **Retomar lo desenfocado a baja resolución (`low`) y las mallas en el camino de C++, empezando por los posts.** Es lo que señala `tiny`. `base4` no incluye `low`.
3. **Averiguar por qué la GPU tarda más con el hilo propio** con el mismo cuadro: comparar una captura de un cuadro con y sin él (Snapdragon Profiler o APA). Hasta saberlo, `inc` sin el hilo propio es la mejor combinación.
4. **Trazas más largas**: Perfetto con más búfer, resumido con `trace_processor`.

Después, correr la cuarta prueba sobre `inc` con `low`, con el hilo propio como una variante más y no dentro de `all4`.

## Después de la prueba rápida (hecho)
1. **La pantalla, con el hilo propio:** se mide solo la capa de la SurfaceView, consultando cada 0,3 s (`tools/t3/bench3.mjs`). En una corrida de prueba, la pantalla y el hilo de render dan lo mismo: 39,1 y 39,0 fps.
2. **`low` en C++:** los tramos de cajas desenfocadas de los posts se dibujan en una página RGBA de 2048 × 2048 a la densidad que piden y pasan a la pantalla en una sola caja, como en el worklet (`lowBegin` / `lowEnd` en `SpikeFeed.h`, opción `low`). Las mallas ya estaban en `base4` y en C++. El Fondo a baja resolución queda para después: sacarlo ayudó poco.
3. **Por qué la GPU "tardaba más" con el hilo propio: era la medición.** En el hilo propio, la consulta del cuadro se abría antes de la subida al atlas, y Ganesh manda todo el trabajo pendiente en el primer flush. Ahora la subida se manda y se mide aparte (slot 2), y el cuadro desde que empieza a dibujarse hasta el swap. Con eso, en Toda extrema a 60 Hz con `inc` y `low`, la GPU da 14,6 ms sin el hilo propio y 14,8 ms con él. No hay capturas de Snapdragon Profiler ni de APA: no están instalados y este celular no da contadores de la GPU por pasada en Perfetto. Con el hilo propio los fps bajan (39 contra 47) por la CPU de su hilo, que arma y manda cada llamada; sin él, ese trabajo se reparte entre grabar (2,6 ms en el hilo de UI) y reproducir (13,4 ms en el render de Skia).
4. **La cuarta prueba, sobre `inc` con `low`:** fase `p4b` de `tools/t3/run3.mjs`, con resultados en `results/t4b/` y tablas en `resumen-b.md`. Cada otra parte va por separado y todas juntas, con el hilo propio como una variante más. Después, el desfase y el barrido con la mejor variante.

# Cuarta prueba: sobre `inc` con `low`
10 y 11 de diciembre de 2026, Moto g84, sin cable y con la batería por encima del 80 %. Fase `p4b` de `tools/t3/run3.mjs`; resultados en `apps/mobile/results/t4b/` (tablas completas en `resumen-b.md`). Los barridos a 120 Hz se sacaron a pedido.

## En pocas palabras
- **No aprueba.** A 60 Hz, Mezclada sí (59,8 fps, 0,3 % perdidos con `inc`), pero Toda extrema no (48,6 fps, 19 %). A 120 Hz no llega ninguna: los Ejemplos van a 110 fps (8,3 % perdidos) y Mezclada a 102 (14,8 %).
- **La mejor variante es `inc`** (los vértices en C++, solo lo que cambia). Las demás partes no suman o empeoran.
- **Lo que limita es la GPU.** En Toda extrema y en Varios, el cuadro de la GPU tarda 14–15 ms de mediana y 20–26 ms en el p95, y a 60 Hz hay 16,7 ms por cuadro. La CPU de `inc` (vértices y tandas, 2,3–2,7 ms) ya no limita.
- **Los barridos mejoran mucho** sobre la tercera prueba: a 60 fps entran 62–68 elementos chicos (antes 36–40), 40–44 grandes (antes 19) y 62–68 con varios posts en pantalla (antes 33).

## Verificación
La cuenta en C++ da lo mismo que `animOut()`: 0 fallos en 600 casos (peor diferencia 1,3 × 10⁻⁴, dentro de la tolerancia por redondeo). Antes de eso falló en 237 casos: las duraciones de las animaciones viajaban en `float` y, con `t` grande, la fase se corría. Ahora los parámetros de las animaciones viajan en `double`.

## Cada parte (fps, perdidos)

| Variante | Mezclada 60 | Extrema 60 | Varios 60 | Mezclada 120 | Extrema 120 | Varios 120 |
|---|---|---|---|---|---|---|
| `base4` | 58,0 · 3,3 % | 39,9 · 33,5 % | 30,7 · 48,8 % | 83,3 · 30,6 % | 38,8 | 29,6 |
| `inc` | **59,8 · 0,3 %** | **48,6 · 19,0 %** | **45,8 · 23,7 %** | 102,2 · 14,8 % | **47,6** | **44,0** |
| + `low` | 59,9 · 0,1 % | 47,6 · 20,6 % | 45,3 · 24,4 % | 102,4 · 14,6 % | 46,3 | 40,3 |
| + `pages4` | 59,9 · 0,2 % | 40,2 · 33,0 % | 40,3 · 32,9 % | 94,2 · 21,5 % | 41,1 | 39,4 |
| + `reord` | 59,7 · 0,4 % | 47,3 · 21,1 % | 44,3 · 26,1 % | 101,9 · 15,1 % | 46,4 | 42,8 |
| + `thread` | 58,9 · 1,9 % | 39,0 · 35,0 % | 39,9 · 33,5 % | 100,7 · 14,0 % | 44,0 | 43,0 |
| todas | 58,5 · 2,4 % | 35,6 · 40,7 % | 35,9 · 40,2 % | 91,4 · 23,9 % | 38,4 | 37,7 |

Cada "+" es `inc` con esa parte (y `low` desde ahí). Ejemplos: 59,9 fps a 60 Hz con `base4` y con `inc`, y 110,1 fps (8,2–8,3 % perdidos) a 120 Hz con los dos.

- **`low`** (lo desenfocado a baja resolución) no cambia nada medible: la GPU queda igual (14,5 contra 14,7 ms en Toda extrema). El área que pinta no es la del desenfoque.
- **`pages4`** (más cajas por página) baja las llamadas de dibujo (101 → 93 en Toda extrema), pero la GPU sube de 14,7 a 18,2 ms y los fps caen 8. Es la que más empeora.
- **`reord`** (reordenar tandas) baja las llamadas un poco y el p95 de la GPU en Varios (19,5 → 16,8 ms), pero no los fps.
- **El hilo propio** saca el cuadro del hilo de UI, pero su hilo tarda 10–13 ms en vértices y tandas y 4–6 ms en dibujar, contra 2,5 ms de `inc` en el hilo de UI. Pierde 8–10 fps a 60 Hz. A 120 Hz en Mezclada la pantalla da 100,7 fps con él, contra 81,6 sin él (sin el hilo propio, la app cuenta 102 pero la pantalla muestra menos): ahí sí ayuda, porque deja de esperar al hilo de UI.
- **Todas juntas** dan lo peor de `pages4` más lo del hilo propio.

## Desfase entre lo dibujado y las vistas
Medido con `mark` solo con el hilo propio (sin él, lo dibujado y las vistas usan el mismo scroll en el mismo cuadro). Mezclada a 60 Hz: 3,4 px de diferencia media y, en el peor cuadro, 2,1 cuadros de atraso. A 120 Hz: 1,3 px de media y 3,8 cuadros en el peor. No se midió si se ve a simple vista.

## Barridos (60 Hz, `inc`)

| Barrido | 60 fps | Colapso | Tercera prueba |
|---|---|---|---|
| Elementos chicos (Extremo) | 62–68 | 174–190 | 36–40 / 146–160 |
| Elementos grandes | 40–44 | 113–123 | 19 / 87–95 |
| Varios en pantalla | 62–68 | 174–190 | 33 / 95–104 |

En el límite de 60 fps la GPU tarda 9–10 ms de mediana, pero 15–18 ms en el p95: se pierden cuadros sueltos. Al pasarlo, la mediana pasa de 16,7 ms. Los barridos de chicos y de varios dieron los mismos puntos de bisección; los números de cada corrida son distintos.

## Recomendación (cuarta prueba)
1. **Quedarse con `inc` sin el hilo propio** a 60 Hz. Mezclada ya aprueba; Toda extrema no, y lo que falta es la GPU, no la CPU.
2. **Límite por post como presupuesto de costo, ahora con números nuevos:** unos 62 elementos Extremo chicos o 40 grandes por post a 60 fps. Toda extrema (100 por post) sigue sin entrar. Lo decide el modo Claude.
3. **120 Hz: no por ahora.** Ni los Ejemplos llegan con menos del 5 % perdidos. El hilo propio es lo único que acerca Mezclada en la pantalla (101 fps); si se retoma 120 Hz, va por ahí, armando sus vértices en varios hilos.
4. **Descartar `pages4` y `low`** tal como están, y no seguir con el desenfoque a baja resolución.
5. **Para bajar la GPU**, lo que queda es pintar menos área: un costo por post medido en área pintada (no en elementos) y la resolución dinámica bajando la superficie de la pantalla.

## Qué falta
- Ver a simple vista si el desfase del hilo propio se nota.
- Capturas contra la web con `inc`.
- Los barridos a 120 Hz (salteados).
- Medir la GPU por pasada (Snapdragon Profiler o APA, no instalados).
