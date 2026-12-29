# Tercera prueba: pintar menos y armar sin tirones

> Parte del informe de las pruebas de rendimiento de la app mobile. El índice, con todas las pruebas, está en `docs/spike-mobile-skia.md`. El código y los resultados crudos están en la rama `spike/mobile-skia`.

> Prueba definida en "Tercera prueba de rendimiento" de `docs/tecnologia.md`, con el diseño de "Pintar menos y armar sin tirones" y "Medición y diagnóstico". Mismo celular (Moto g84, Adreno 619, pantalla de 120 Hz). Fechas: 6 y 7 de diciembre de 2026.
> **No aprueba.** Ninguna combinación llega a 60 fps en Toda extrema ni a 120 fps en Mezclada. Mezclada a 60 Hz queda justo por debajo: 57,6 a 57,9 fps con menos del 5 % de cuadros perdidos y siempre con su borrador.

## En pocas palabras
- **Criterios:**

  | Criterio | Mejor resultado | ¿Cumple? |
  |---|---|---|
  | Mezclada a 60 Hz: 60 fps, menos del 5 % perdidos | 57,9 fps, 3,4 % (armado en hilos + subida sin frenar + mallas) | casi: los perdidos sí, los fps no |
  | Toda extrema a 60 Hz: 60 fps, menos del 5 % perdidos | 38,3 fps, 36 % | no |
  | Ejemplos a 120 Hz: 120 fps, menos del 5 % perdidos | 118,2 fps, 1,5 % (sin mejoras) | sin mejoras, sí; con todas, 108–110 fps y 8–10 % |
  | Mezclada a 120 Hz: 120 fps, menos del 5 % perdidos | 81,9 fps, 32 % | no |
  | Mezclada: ningún post sin su borrador | 0 en casi todas las corridas | sí (con borrador activado) |

- **Lo que más ayudó no estaba en el diseño: subir al atlas sin frenar el hilo de UI.** Escribir en una página que la GPU todavía está leyendo (`writePixels`) frena el hilo de UI hasta 30 ms. Con el armado en hilos y el borrador hay muchas más subidas, así que "todas juntas" quedaba peor que sin mejoras (Mezclada: 52,1 fps y 13 % perdidos, contra 56,4 y 6 %). Subiendo cada caja como una imagen nueva y copiándola a la página con un dibujo (lo llamé *stage*), el armado en hilos pasa de 49 a 57,6 fps en Mezclada, y los barridos suben de 11 a 40 elementos (ver "Barrido").
- **Cada mejora del diseño, por separado, cambia poco.** Las mallas ajustadas son las únicas que bajan claro la GPU (Toda extrema: 18,7 → 15,2 ms por cuadro; Varios: 19,7 → 17,2). Lo quieto junto, el recorte con shader y lo desenfocado a baja resolución quedan dentro del ruido.
- **Lo que limita ahora, más que la GPU, es el hilo de UI.** Con todas las mejoras, la GPU de Toda extrema entra en 60 Hz (15 ms), pero grabar y reproducir el cuadro en el hilo de UI suman 21–22 ms. A 120 Hz, en Mezclada, la traza muestra 12 ms de hilo de UI por cuadro (con 8,3 disponibles): grabar 3,9, reproducir 3,4, esperar en `eglSwapBuffers` 2,5 y el dibujo de las vistas de Android 1,6.
- **La resolución dinámica, como está hecha, empeora todo**: bajar la resolución del lienzo con una superficie intermedia hace que la GPU trabaje durante la grabación, en el hilo de UI (Varios: grabar pasa de 15 a 32 ms).
- **Límites con todas las mejoras y la subida sin frenar** (antes, con la app de la segunda prueba sin el error):

  | Barrido | 60 fps | Colapso | App de la segunda prueba |
  |---|---|---|---|
  | Elementos chicos | 36–40 | 146–160 | 24 / 123–134 |
  | Elementos grandes | 19 | 87–95 | 18 / 104–113 |
  | Varios en pantalla | 33 | 95–104 | 40 / 113–123 |

- **Recomendación:** seguir con React Native + Skia y el atlas, con la subida sin frenar, el armado en hilos, el borrador y las mallas; dejar para después lo quieto junto, el recorte con shader y lo desenfocado a baja resolución; rehacer la resolución dinámica; y atacar el hilo de UI (grabar y reproducir), que es lo que limita ahora. Un límite por post sí hace falta: un presupuesto de costo, no de elementos. Detalles en "Recomendación (tercera prueba)".

## Cómo se hizo
- **App:** la variante C de la segunda prueba con cada mejora detrás de su interruptor (`opt` en el enlace de la prueba), en un paquete aparte (`com.soulnet.spike3`) para poder repetir la segunda prueba con la app de entonces (`com.soulnet.spike`). Archivos en la rama `spike/mobile-skia`: `apps/mobile/App.js`, `apps/mobile/src/render/atlas.js`, `drawc.js`, `raster.js` (armado en hilos), `mesh.js` (mallas) y el módulo nativo (`MainActivity.kt` y `SpikeModule.kt`, para pedir 60 o 120 Hz).
- **Las mejoras, como se implementaron:**
  1. **Lo desenfocado a baja resolución** (`low`): los tramos seguidos de cajas desenfocadas de un canal se dibujan en una superficie a ¼ (o a la escala de su desvío más chico) y se agrandan en un paso. Solo se usa si el tramo pinta al menos 1,3 veces su rectángulo (si no, no ahorra). El Fondo: tramos de 2 o más figuras desenfocadas.
  2. **Mallas, sin lo invisible y sin lo tapado** (`mesh,cull,occl`): mallas de 8 a 16 vértices por franja de filas con algo (hasta 6 franjas por caja); no se dibuja lo que queda fuera de la pantalla ni lo que tiene opacidad menor que 1/255; el Fondo no se pinta debajo de la figura quieta opaca más grande del post, si cubre al menos el 30 % de la tarjeta.
  3. **Lo quieto, junto** (`merge`): se juntan si el área junta es menor que la suma y además ocupa como mucho 1,25 veces los bytes de las cajas sueltas. Sin la segunda condición, las cajas juntas a color (4 bytes por píxel en lugar de 1) llenaban el tope de 48 MB y el post visible bajaba al nivel 7. Lo desenfocado no se junta.
  4. **Menos capas** (`shader`): el recorte de lo de adentro con la forma o las letras del contenedor se hace con `clipShader` (un recorte nativo de Skia con la máscara del atlas como shader), no con un `SkRuntimeEffect`: el SkSL de React Native Skia no tiene `sk_FragCoord`. Hubo que agregar `canvas.clipShader` a la librería.
  5. **Armado en hilos, de a partes y borrador** (`thr,chunk,draft`): 2 runtimes de worklets dibujan las cajas en la CPU; se sube en tiras de hasta 96 KB con un presupuesto de 2 ms por cuadro a 60 Hz y 1 ms a 120 Hz; el borrador es el post entero a ¼ (cajas de más de 64 px, salvo lo desenfocado), y después cada caja se reemplaza por la completa, de la más cercana a la más lejana.
  6. **Todas juntas** (`all`) y 7. **más la resolución dinámica** (`all,dyn`): mide la GPU de cada cuadro y baja un paso si se pasa del presupuesto: lo desenfocado de ¼ a ⅛, el lienzo de a 10 % hasta 0,7 (en una superficie intermedia que se agranda) y, a 120 Hz, pasa a 60 Hz si pierde más del 5 % en 2 s; vuelve a 120 Hz después de 10 s con tiempo de sobra.
- **Agregados durante la prueba** (no están en el diseño):
  - **Subida sin frenar** (`stage`): cada tira se sube como una imagen nueva (`Image.MakeImage`) y se copia a la página con `drawImage`, en orden con los demás dibujos de la GPU. Ver "Lo que frenaba: escribir en una página en uso".
  - **Presupuesto de subida** (`ub4`, `ub8`): 4 u 8 ms por cuadro para subir, en lugar de 1 o 2. Ver "A 120 Hz, el armado no llegaba a la pantalla".
- **Medición, además de lo de las otras pruebas:**
  - **Tiempo de la GPU de cada cuadro**, con consultas `GL_TIME_ELAPSED_EXT` en la librería (`SpikeGpu.h`), por separado para el lienzo, las superficies de baja resolución, las subidas al atlas y la superficie de la resolución dinámica. Se descartan las lecturas imposibles (más de 10 s; alguna consulta queda mal cerrada al cambiar de contexto).
  - **CPU de reproducir el cuadro** (`renderToCanvas`, en el hilo de UI) y de grabarlo.
  - **Área pintada por cuadro** (en pantallas, para el Fondo y para los posts), cuadros perdidos con subidas en curso, armado de cada post (borrador y completo), posts que entran sin borrador, paso de la resolución dinámica y frecuencia de la pantalla.
  - **Marcas en la traza** (`ATrace`): `sn.grabar`, `sn.render`, `sn.subir`, `sn.caja`, `sn.armar`. Una traza de `atrace` de 6 s de Mezclada a 120 Hz se resumió con `tools/t3/atrace.py`.
  - La ocupación y la frecuencia de la GPU no se pudieron leer: los archivos de `kgsl` no se pueden leer sin root, y la traza no trae la frecuencia de la GPU.
- **Corridas:** 30 s de arrastres y 10 lanzamientos (la segunda prueba usaba 60 s). La cola (`tools/t3/run3.mjs`) sigue sola si la app se cierra, espera a que la temperatura vuelva a la de reposo (hasta 4 minutos) y se puede retomar. Resumen en tablas: `tools/t3/summary.mjs`. Los JSON están en `apps/mobile/results/t3/`.
- **Condiciones:** el estado térmico fue siempre 0 (sin limitación) y la piel del celular estuvo entre 36 y 44 °C (mediana 40,5 °C). **No se cumplió "sin cable"**: 193 de las 274 corridas fueron con el cargador conectado (la batería había empezado baja), con la batería entre 51 y 89 %. Las de la app de la segunda prueba y los barridos corrieron con la batería (sin cable). Las comparaciones de una misma tabla son en la misma condición.
- **Errores corregidos en el camino:**
  - **Texturas rotas:** `Skia.Data.fromBytes` copia el buffer entero desde el principio, sin mirar el desplazamiento de un `subarray`; las tiras de una caja salían todas con las primeras filas. Se copia cada tira con `slice`.
  - **Giro descontrolado al transformar el Fondo** (el de la segunda prueba): `spin` y `rainbow` ya no multiplican el ángulo acumulado por el avance de la transformación; cada conjunto da una dirección y se mezclan las direcciones con su peso. Corregido también en la web (`apps/web/src/render/anim.js`, en la rama de la prueba).
  - Un cierre de la app con la subida sin frenar (se copiaba a una página ya soltada).

## Primero: la segunda prueba, repetida sin el error
Con la app de la segunda prueba (el cuadro grabado una vez): 30 s por corrida (60 s en los barridos).

| Feed | A | B | C |
|---|---|---|---|
| Ejemplos | 58,3 fps (2,8 %) | 59,9 (0,2 %) | 59,8 (0,3 %) |
| Mezclada | 27,0 (55 %) | 48,8 (18,7 %) | **55,0 (8,3 %)** |
| Toda extrema | 4,8 (92 %) | sin memoria | 19,5 (67,5 %)* |
| Varios a la vez | 3,6 (94 %) | 28,9 (52 %), 3,4 GB | 30,3 (49 %)* |

\* Casi sin atlas: el armado en el hilo de JS (unos 3 s por post Extremo) no alcanza al scroll, así que se ve el Fondo en vivo y los posts aparecen tarde (ver "Cuando el atlas no llega"). Con otro tope, Toda extrema en C sí usa el atlas: 35,3 fps (41 %) con 32 MB.

- **Tope del atlas:** 32 y 64 MB dan lo mismo (Mezclada 56,6 y 56,2 fps).
- **Diagnósticos en Mezclada C** (fps, % perdidos): normal 55,0 (8,3 %); todo a 1/16 de los píxeles 58,1 (3,1 %); sin el Fondo 57,6 (4,1 %); sin los posts 58,1 (3,2 %); sin la transformación del Fondo 57,5 (4,1 %); el desvanecido como capa 54,1 (9,9 %); grabando dos veces 44,1 (26,5 %).
- **En Toda extrema C:** a 1/16 de los píxeles 49,7 fps; sin el Fondo 46,3; sin los posts 57,6. Lo que pesa son los posts.
- **Barridos** (con la batería, 60 s): elementos chicos hasta 24 a 60 fps, colapso entre 123 y 134; grandes hasta 18, colapso entre 104 y 113; varios en pantalla hasta 40, colapso entre 113 y 123. En los límites de 60 fps, a 1/16 de los píxeles se ganan unos 3 fps (chicos 26: de 54,8 a 57,9). En los de colapso el armado en el hilo de JS no llega y se ve sobre todo el Fondo en vivo; a 1/16 los fps casi se duplican (chicos 134: de 23,7 a 45,2), pero en parte porque así el atlas sí llega, así que no es una medida limpia de la GPU.
- **"Posts reducidos"** (la última versión) no se midió por separado.

## Cada mejora, por separado (60 Hz)
Cada mejora de la GPU se midió sola y también sobre el armado en hilos con la subida sin frenar (`buildst`): sin eso, en las feeds pesadas el armado no llega y la corrida mide el Fondo en vivo, no la mejora. fps, % de cuadros perdidos y GPU por cuadro (mediana, en ms). Las que casi no usaron el atlas van marcadas con *.

| Mejora | Mezclada | Toda extrema | Varios a la vez |
|---|---|---|---|
| Sin mejoras | 56,4 (6,0 %) · 9,9 | 36,5 (39 %) · 19,0 | 32,5 (46 %)* |
| 1. Desenfoque a baja resolución | 56,8 (5,4 %) · 9,6 | 32,9 (45 %)* | — |
| 2. Mallas, invisible y tapado | 57,0 (4,9 %) · 10,7 | 34,4 (43 %)* | — |
| 3. Lo quieto, junto | 56,6 (5,6 %) · 11,4 | 32,8 (45 %)* | — |
| 4. Recorte con shader | 56,9 (5,2 %) · 11,7 | 33,6 (44 %)* | — |
| 5. Armado en hilos, de a partes y borrador | 49,0 (18,4 %) · 11,0 | 24,8 (59 %) · 21,9 | — |
| 5 + subida sin frenar (`buildst`) | **57,6 (4,0 %)** · 9,7 | 35,2 (41 %) · 18,7 | 27,8 (54 %) · 19,7 |
| `buildst` + 1 | 57,4 (4,3 %) · 9,5 | 35,6 (41 %) · 17,1 | 27,8 (54 %) · 19,6 |
| `buildst` + 2 | **57,9 (3,4 %)** · 9,3 | **38,3 (36 %)** · 15,2 | 28,0 (53 %) · 17,2 |
| `buildst` + 3 | 57,5 (4,2 %) · 9,4 | 35,7 (41 %) · 18,7 | 28,2 (53 %) · 20,2 |
| `buildst` + 4 | 57,7 (3,9 %) · 9,7 | 36,3 (40 %) · 18,3 | 28,7 (52 %) · 21,1 |
| 6. Todas juntas | 52,1 (13,1 %) · 9,4 | 28,5 (52 %) · 16,6 | 19,2 (68 %) · 23,0 |
| Todas + subida sin frenar | 57,1 (4,8 %) · 10,0 | 37,9 (37 %) · 14,3 | 27,6 (54 %) · 19,6 |
| Todas + subida sin frenar + 4 ms | — | 35,7 (41 %) · 14,9 | 28,0 (53 %) · 18,4 |
| 7. Todas + resolución dinámica | 55,0 (8,3 %) | 31,4 (48 %) | 21,1 (65 %) |
| Todas + resolución dinámica + subida sin frenar | 56,2 (6,3 %) | 37,7 (37 %) | 25,2 (58 %) |

Los Ejemplos a 60 Hz: 59,9 fps sin mejoras y 59,5 con todas.

Qué hace cada una:
- **Desenfoque a baja resolución:** en Mezclada casi ningún tramo cumple las condiciones (la superficie de baja resolución no llega a usarse). En Toda extrema baja el área del Fondo de 17 a 10 pantallas por cuadro y la GPU 1,5 ms, sin cambiar los fps.
- **Mallas:** el área de los posts baja a la mitad o menos (Toda extrema: de 40,5 a 14,6 pantallas por cuadro). Es la única que baja la GPU de forma clara. Puede costar en el armado: en Toda extrema a 60 Hz el post completo tardó el doble (2,4 → 4,5 s; a 120 Hz no), porque la malla se calcula recorriendo los píxeles en el hilo de armado.
- **Lo quieto, junto:** con la condición de memoria, casi no junta nada en estas feeds. Sin esa condición llenaba el atlas.
- **Recorte con shader:** no cambia nada medible. En estas feeds hay pocos contenedores con cosas adentro.
- **Armado en hilos:** el borrador llega en 30 a 40 ms en Mezclada y 150 a 200 ms en Toda extrema y Varios; el post completo, en 0,6 a 0,8 s en Mezclada y 2 a 4 s en Toda extrema. Ningún post de Mezclada entró sin borrador. Pero sin la subida sin frenar empeora todo (ver abajo).
- **Resolución dinámica:** baja la GPU del lienzo a 1–1,5 ms, pero la grabación sube (Toda extrema: de 11 a 21 ms; Varios: de 18 a 32 ms) y los fps bajan. En las feeds pesadas pasó casi todo el tiempo en los pasos de lienzo reducido (en Toda extrema, el 100 % en 0,7).

## Lo que frenaba: escribir en una página en uso
`writePixels` (que en OpenGL es `glTexSubImage2D`) sobre una página del atlas que el cuadro anterior todavía está leyendo hace que el driver espere a la GPU, en el hilo de UI: hasta 30 ms por subida. Con el armado en hilos y el borrador hay muchas más subidas (borrador más completo, de a tiras), así que se pierden muchos más cuadros mientras se sube: en Mezclada, 312 cuadros perdidos con subidas en curso contra 51 sin mejoras.

Subiendo cada tira como una imagen nueva (que no la usa nadie, así que no espera) y copiándola a la página con un dibujo, en orden con el resto del cuadro, la subida cuesta 1,4 ms de CPU por cuadro (2,5 en el p95) y 0,03 a 0,05 ms de GPU, y los cuadros perdidos con subidas vuelven a 45. En la app conviene hacerlo así desde el principio (o con `AHardwareBuffer`, como dice el diseño, que tampoco escribe sobre una textura en uso).

## Cuando el atlas no llega
Si un post no está armado, no se dibuja: se ve el Fondo en vivo (que es caro: unos 27 ms de GPU y 22 de CPU por cuadro en Toda extrema y Varios). Pasa en dos casos:
- **Armando en el hilo de JS** (sin mejoras, o con una sola de las de la GPU): un post Extremo tarda unos 3 s y el scroll de la prueba pasa un post cada 1 a 2 s. Por eso las corridas marcadas con * miden otra cosa.
- **A 120 Hz, con el presupuesto de subida del diseño (1 ms por cuadro):** como la feed va a 30 fps, eso da 30 ms de subida por segundo, y los posts no terminan de subir nunca. El cuadro sin posts es caro, la feed va lenta y la subida avanza menos: se realimenta. Con 4 ms por cuadro los posts llegan (Varios a 120 Hz: el área de posts desde el atlas pasa de 2,5 a 22,9 pantallas por cuadro).

Conviene que el presupuesto de subida sea por tiempo (ms por segundo) y no por cuadro, y que tenga un mínimo aunque la feed vaya lenta.

## 120 Hz
fps, % perdidos y GPU por cuadro (mediana, ms). A 120 Hz un cuadro tiene 8,3 ms.

| | Ejemplos | Mezclada | Toda extrema | Varios a la vez |
|---|---|---|---|---|
| Sin mejoras | **118,2 (1,5 %)** · 5,2 | 81,9 (32 %) · 7,1 | 31,4 (74 %)* | 31,7 (74 %)* |
| Todas | 108,5 (9,6 %) · 6,7 | 61,8 (48 %) · 6,4 | 28,2 (76 %) · 15,8 | 20,0 (83 %)* |
| Todas + subida sin frenar | 109,9 (8,4 %) · 4,9 | 76,8 (36 %) · 6,0 | 31,6 (74 %)* | 29,7 (75 %)* |
| `buildst` (+ cada mejora de la GPU) | — | 74,9 a 79,7 (34–38 %) · 6,2–7,3 | 31–32 (73 %)* | 29 (75 %)* |
| `buildst` + 4 ms de subida | — | 79,2 (34 %) · 7,0 | 35,1 (71 %) · 18,6 | 25,7 (79 %) · 20,8 |
| Todas + subida sin frenar + 4 ms | — | 79,6 (34 %) · 5,9 | **36,6 (70 %)** · 15,0 | 26,8 (78 %) · 19,4 |
| Todas + resolución dinámica | 109,2 (9 %) | 56,0 (53 %), a 60 Hz el 98 % del tiempo | 32,4 (73 %), a 60 Hz | 23,3 (81 %), a 60 Hz |

- **Mezclada a 120 Hz queda en unos 75 a 80 fps con el armado en hilos y la subida sin frenar, con cualquier mejora de la GPU.** La GPU tiene tiempo de sobra (6–7 ms). Lo que falta es hilo de UI: en la traza, cada cuadro usa 12 ms del hilo de UI (con la traza encendida, que agrega algo):

  | Paso | ms por cuadro |
  |---|---|
  | Grabar el cuadro (`sn.grabar`, en el worklet) | 3,9 |
  | Reproducirlo en la GPU (`sn.render`, sin el swap) | 3,4 |
  | Esperar en `eglSwapBuffers` | 2,5 |
  | Dibujar las vistas de Android (la FlashList, `traversal`, con la espera al RenderThread) | 1,6 |
  | Resto (Choreographer, eventos) | 0,6 |

  El 46 % de los cuadros el Choreographer los saltea ("resynced"). La espera en `eglSwapBuffers` es tiempo de la GPU y del compositor que el hilo de UI no puede usar, porque React Native Skia dibuja en el mismo hilo de UI.
- **Los Ejemplos a 120 Hz aprueban sin mejoras (118,2 fps) y con todas no (108–110 fps).** Las mejoras suman trabajo al hilo de UI (grabar pasa de 3,2 a 3,6 ms, más las subidas) y a 120 Hz eso alcanza para perder cuadros.
- **La resolución dinámica pasa a 60 Hz casi enseguida** en Mezclada, Toda extrema y Varios (porque pierde cuadros por el hilo de UI, no por la GPU), y ahí se queda.

## Barrido
Con todas las mejoras, a 60 Hz, 30 s por punto. El criterio de 60 fps es el de las otras pruebas (menos del 5 % de cuadros perdidos); colapso, menos de 30 fps.

| Barrido | Todas | Todas + subida sin frenar + 4 ms | App de la segunda prueba |
|---|---|---|---|
| Elementos chicos (Extremo) | 11 / colapso 104–113 | **36–40 / colapso 146–160** | 24 / 123–134 |
| Elementos grandes | 10 / 68–74 | **19 / 87–95** | 18 / 104–113 |
| Varios en pantalla | 12 / 62–68 | **33 / 95–104** | 40 / 113–123 |

- Con la subida sin frenar, los elementos chicos llegan bastante más lejos que con la app de la segunda prueba; los grandes, igual a 60 fps y antes al colapso; varios en pantalla, un poco menos. En el punto de 38 elementos chicos, Android pasó la app a segundo plano a mitad de la corrida (no fue un cierre de la app); repetido, va a 57,7 fps (3,9 %), 40 a 57,3 (4,6 %) y 44 a 55,0 (8,3 %).
- **Qué lo hace caer**, en el colapso (elementos chicos, 146): GPU 19 ms por cuadro, grabar 15 ms y reproducir 12 ms. Las dos cosas se pasan de 16,7 ms, el hilo de UI más. En el límite de 60 fps (36), GPU 8 ms, grabar 5 y reproducir 5,3: ninguna se pasa sola; se pierden cuadros sueltos.
- La memoria de la app quedó entre 330 y 700 MB en todos los puntos, sin cierres por memoria.

## Fidelidad
Las capturas sin mejoras y con todas (las mismas posiciones de Mezclada) están en `apps/mobile/results/t3/shots/` (en la rama de la prueba; `cmp2.png` y `cmp5.png`). Los posts armados se ven iguales. La diferencia: con todas, el post que entra desde abajo todavía se ve borroso (es el borrador, que no se terminó de reemplazar cuando se tomó la captura). La comparación contra la web de cada mejora no se hizo.

## Recomendación (tercera prueba)
1. **Seguir con React Native + Skia y el atlas**, con estas partes: la subida sin frenar (o `AHardwareBuffer`), el armado en hilos, el borrador y las mallas. Con eso Mezclada va a 57–58 fps con menos del 5 % perdidos y sin posts vacíos, y los barridos llegan más lejos que con la app de la segunda prueba.
2. **Lo que limita ahora es el hilo de UI**, no la GPU: grabar el cuadro (recorrer todos los nodos y armar los vértices en un worklet) y reproducirlo (las llamadas de Skia) suman lo mismo que la GPU o más. Lo que sigue tendría que atacar eso: armar los vértices fuera del worklet (en C++ o con un buffer que se arma una vez y se actualiza solo en lo que se mueve), menos llamadas de dibujo por cuadro (más cajas por página y por llamada) y, si se puede, dibujar en un hilo propio en lugar del hilo de UI (hoy la espera en `eglSwapBuffers` frena al hilo de UI).
3. **Dejar para después** lo quieto junto, el recorte con shader y lo desenfocado a baja resolución: en estas feeds no cambian nada medible. El desenfoque a baja resolución sí baja el área del Fondo en Toda extrema; se puede volver a mirar cuando el hilo de UI deje de ser el límite.
4. **Rehacer la resolución dinámica**: bajar la resolución del lienzo con una superficie intermedia empeora todo. Si se hace, tiene que ser bajando la resolución de la superficie de la pantalla (lo que hace el sistema con `setFrameRate` y el tamaño del buffer), y el paso a 60 Hz tiene que mirar el hilo de UI, no solo la GPU.
5. **120 Hz: no por ahora** salvo en feeds livianas (los Ejemplos llegan sin mejoras). Ninguna feed pesada se acerca, y el límite está en el hilo de UI.
6. **Presupuesto de subida por tiempo**, con un mínimo, para que el atlas no deje de llegar cuando la feed va lenta.
7. **Límite por post: sí, como presupuesto de costo.** A 60 fps entran unos 36–40 elementos Extremo chicos por post, 19 grandes, o 33 con varios posts en pantalla. Toda extrema (100 por post) no entra. El costo de un post tendría que sumar lo que cuesta en el hilo de UI (nodos animados, cajas y llamadas) además del área pintada. Lo decide el modo Claude.
8. **Umbral de costo para la feed:** con estos números, una pantalla tiene que costar como mucho lo de unos 35 elementos Extremo animados para ir a 60 fps en el Moto g84. Para fijarlo hace falta la cuenta de "costo de un post" del plan de render, que no se implementó en la prueba.

## Qué falta
- Repetir lo de 60 Hz sin cable y con la batería por encima del 80 %.
- Medir por separado la última versión de "Posts reducidos".
- Las capturas contra la web de cada mejora.
- Medir la ocupación y la frecuencia de la GPU (con Snapdragon Profiler o APA y un build *profileable*).
- Probar dibujar en un hilo propio y armar los vértices fuera del worklet, que es lo que limita ahora.
