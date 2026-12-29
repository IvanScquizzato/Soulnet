# Séptima prueba: renderer propio para el cuadro

> Parte del informe de las pruebas de rendimiento de la app mobile. El índice, con todas las pruebas, está en `docs/spike-mobile-skia.md`. El código y los resultados crudos están en la rama `spike/mobile-skia`.

14 de diciembre de 2026, Moto g84 (Adreno 619, Vulkan 1.1), por depuración inalámbrica. Es la fase `p7` de `tools/t3/run3.mjs`. Los resultados están en `apps/mobile/results/t7/` de la rama `spike/mobile-skia`: las tablas completas en `resumen-7.md`, las imágenes de la verificación en `imagenes/` y las trazas al lado.
- **Verificación, pasos 1 a 5 y barridos a 60 Hz:** de madrugada, **sin el cargador**, aunque las condiciones lo pedían. La batería bajó del 75 % al 57 % y la temperatura estuvo entre 38,2 y 39,8 °C. Skia y el renderer propio corrieron intercalados, en las mismas condiciones.
- **Barridos a 120 Hz:** a la tarde, con el cargador, entre 34,4 y 36,1 °C. A la noche se cortó la depuración inalámbrica en medio de ellos, y se repitieron desde el principio.

Nombres de esta sección:
- **Skia:** el cuadro de Skia en C++ con `inc`, `mclip` y `prelayer`, sin el hilo propio. Es la línea de base.
- **base:** el renderer propio con los puntos 1 a 5 de "Renderer propio para el cuadro" (opción `vk`).
- **Las partes:** `vtile` (punto 6), `vdepth` (7), `vlow` (8), `vsoft` (9) y `vastc` (10).
- **todas juntas** (`vall`): la base con las cinco partes, salvo `vastc` (ver "Verificación").

Hubo dos corridas anteriores que pararon en la verificación (en `results/t7/verif-1` y `verif-2`). Ver "Los tres errores que paró la verificación".

## En pocas palabras
- **No aprueba.** A 120 Hz, con todas juntas, Mezclada llega a 66,1 fps (44,9 % perdidos) y Toda extrema a 25,4 (78,8 %).
- **El renderer propio tarda más en la GPU que Skia**:

  | Feed | GPU con Skia | GPU con la base | fps con Skia | fps con la base |
  |---|---|---|---|---|
  | Toda extrema, 60 Hz | 10,5 ms | 24,3 ms | 55,6 | 38,0 |
  | Varios, 60 Hz | 9,8 ms | 23,8 ms | 54,0 | 39,1 |

  En Mezclada pierde menos (58,3 fps contra 59,7).
- **La CPU, en cambio, bajó como se esperaba.** El hilo de render trabaja unos 2 ms por cuadro en Toda extrema (nodos, grabar y enviar). Skia graba y reproduce durante unos 12 a 13 ms por cuadro. El resto del tiempo, el hilo espera a la GPU.
- **Lo que pesa es el shader de píxeles,** no lo que atacan los puntos 6 a 9. Con un shader plano, que solo pinta el color del vértice, la pasada principal de Toda extrema baja de 20,7 a 7,8 ms, y la feed llega a 59,7 fps a 60 Hz. Sin la tarjeta ni las máscaras baja a 13,8 ms.
- **Ninguna parte de la GPU baja lo suficiente:**
  - `vlow` baja de 0,6 a 1,2 ms.
  - `vdepth` y `vsoft` suben la GPU.
  - `vtile` la sube unos 13 ms. Por eso todas juntas rinden menos que la base.
  - `vastc` no la cambia: solo ahorra memoria, y se ve distinto.
- **120 Hz no entra en Toda extrema en este celular con ningún renderer.** Aun con el shader plano, la GPU de la base tarda 12,3 ms por cuadro, y el presupuesto a 120 Hz es de 8,3 ms.
- **Skia con `mclip` y `prelayer`, sin `cardsh`, se midió por primera vez:** en Toda extrema da 55,6 fps a 60 Hz, con 7,4 % perdidos (en la sexta prueba, los tres juntos daban 46,6). Es lo que mejor anduvo hasta ahora, y tampoco aprueba a 60 Hz.
- **La verificación aprueba entera** (57 comparaciones de la imagen y la cuenta del shader de vértices), sin `vastc`.

## Verificación
- **La cuenta** del motor da lo mismo que `animOut()`: 0 fallos en 600 casos, con una diferencia máxima de 1,3 × 10⁻⁴. El shader de vértices da lo mismo que la cuenta en C++, con una diferencia relativa máxima de 2,1 × 10⁻⁶, en todas las capturas (hasta 4693 vértices cada una).
- **La imagen:** el renderer propio contra Skia, con el mismo tiempo y el mismo scroll. En Mezclada, Toda extrema y Varios, a 10 %, 45 % y 80 % del scroll, con la base, cada parte y todas juntas.

| Comparación | Criterio | Aprueba | Peor caso |
|---|---|---|---|
| base, `vtile`, `vdepth` (bordes) | como mucho 0,5 % de los píxeles con más de 8 niveles | 27 de 27 | 0,015 % (Varios a 45 %); máximo 49 niveles, en bordes |
| `vlow`, `vsoft` y todas juntas (bordes, fuera de lo desenfocado) | ídem | 27 de 27 | 0,015 % |
| lo desenfocado a baja resolución y el desenfoque del Fondo en el shader | diferencia media en las zonas desenfocadas, como mucho 2 niveles | 27 de 27 | 1,27 niveles (Varios a 10 %, `vlow`) |
| `vastc` (texturas comprimidas) | el de los bordes | **5 de 9** | 1,31 % de los píxeles con más de 8 niveles (Toda extrema a 80 %); máximo 178 niveles (Mezclada a 45 %) |

En la base, la "zona desenfocada" ya cubre casi toda la pantalla en algunas capturas (el Fondo de Mezclada a 10 % y a 80 %, y el de Varios a 10 %). Ahí el criterio de los bordes se cuenta fuera de esa zona.

**`vastc` se ve distinto y quedó fuera de todas juntas,** según "Cómo leerlo" ("se ven distintas… no se usan"). Se midió igual, sola, en el paso 3. El compresor de la prueba es simple: una partición por bloque y 2 bits por peso. Los bloques con tres colores o más pierden detalle, sobre todo en los bordes de las letras y de los emojis. Un compresor de producción (astcenc, con particiones) se vería mejor, pero no se probó.

![Mezclada a 45 %: Skia (izquierda), con vastc (centro) y la diferencia (derecha)](spike-mobile-skia/septima-astc.png)

![Toda extrema a 10 %: Skia (izquierda), con todas juntas (centro) y la diferencia (derecha). Lo desenfocado a baja resolución difiere en la zona desenfocada, con 0,85 niveles de media](spike-mobile-skia/septima-extrema.png)

**El posible error de la página de capas** (ver "Antes de medir" en "Séptima prueba de rendimiento"): se armó un post con una figura sólida justo después de un grupo con `blink`. Con el cuadro de Skia como en la sexta prueba (`lbug`), la imagen es la misma que con `inc`, a 10 %, 45 % y 80 %: en este post el error no aparece. Igual quedó corregido: una figura sólida solo sigue en la página de la tanda si esa página tiene el bloque blanco.

### Los tres errores que paró la verificación
1. **Las capas no entraban en la página de capas** (primera corrida: Toda extrema a 45 % fallaba con la base, `vdepth` y `vsoft`).
   - **Qué pasaba:** la página de capas era una sola, de 2048 × 2048. Cada capa ocupa casi el ancho de la pantalla (unos 1080 px), así que entraban pocas. De 7 a 8 por cuadro no entraban y se resolvían con la opacidad por vértice, que se ve distinta donde lo de adentro se superpone.
   - **El arreglo:** 6 páginas de 2176 × 2432 en un arreglo de texturas. Entran dos capas del ancho de la pantalla por fila, y ahora no queda ninguna afuera. Cuestan unos 127 MB de memoria de la GPU.
2. **El recorte de cada capa** (segunda corrida: Varios a 45 % y a 80 %).
   - **Qué pasaba:** en la pasada de antes del cuadro, el recorte (*scissor*) era el rectángulo que juntaba todas las capas de una vuelta. Lo de adentro de una capa se salía y pintaba las capas vecinas de la misma página. El error dependía de dónde caía cada capa.
   - **El arreglo:** un recorte por capa.
3. **`vsoft` dibujaba mejor que Skia** (primera corrida: Mezclada a 10 % y a 80 %, con una diferencia media de 4,3 y 58,6 niveles en las zonas desenfocadas).
   - **Qué pasaba:** Skia no desenfoca en vivo las figuras desenfocadas que cambian de forma cuando son muy grandes (`softLive`). Las aproxima con la figura sin desenfocar (`geoApprox`). La fórmula del shader las desenfocaba bien, y por eso se veían distintas.
   - **El arreglo:** el shader usa el mismo límite que Skia. **Hay que decidir si en la app se quiere el desenfoque verdadero**, que con la fórmula no tiene ese límite.

## Límites del dispositivo
- **Texturas:** arreglos de hasta 2048 capas y de hasta 16384 px de lado, con ASTC LDR.
- **El arreglo de páginas del atlas:** 8 capas de 2048 × 2048 para las de un canal (32 MB) y otras 8 para las de color (129 MB; con ASTC, 32 MB).
- **Las páginas de capas:** 6 de 2176 × 2432 (127 MB).
- **Lo que ocupa la app (PSS, en Toda extrema):** 406 MB con la base y 637 MB con Skia. La memoria de Vulkan puede no estar contada entera en el PSS, así que no se comparan.

## 1 y 2. Skia y la base
fps de la pantalla (perdidos) · GPU media / p95, en ms. GPU con Skia: las consultas de tiempo de OpenGL. Con el renderer propio: las de Vulkan, de la primera a la última pasada.

| Feed | Skia, 60 Hz | base, 60 Hz | Skia, 120 Hz | base, 120 Hz |
|---|---|---|---|---|
| Mezclada | 59,7 (0,4 %) · 7,3 / 9,7 | 58,3 (0,7 %) · 10,8 / 13,3 | 98,9 (17,6 %) · 5,0 / 6,2 | 93,8 (19,9 %) · 8,7 / 11,6 |
| Toda extrema | 55,6 (7,4 %) · 10,5 / 11,8 | 38,0 (36,6 %) · 24,3 / 27,4 | 53,2 (55,7 %) · 10,9 / 11,8 | 38,1 (68,2 %) · 24,8 / 27,4 |
| Varios | 54,0 (10,0 %) · 9,8 / 10,8 | 39,1 (34,8 %) · 23,8 / 25,7 | 48,7 (59,4 %) · 10,0 / 11,2 | 38,9 (67,6 %) · 23,9 / 25,9 |

**La CPU, por cuadro (Toda extrema, 120 Hz):**
- **Skia:** 13,1 ms entre grabar en el hilo de UI y reproducir.
- **La base:** 1,9 ms de trabajo en el hilo de render: nodos 0,4, grabar 1,4, enviar 0,2 y subir 0,2. Además espera a la GPU 23,9 ms en `vkQueuePresentKHR`.

Según "Cómo leerlo", es el primer caso: **la CPU del hilo de render baja de 8,3 ms y la GPU no.** Lo que queda es la GPU.

**Llamadas de dibujo:** "una tanda por cuadro" no se logró. Hay 135 llamadas por cuadro en Toda extrema, contra 103 con Skia. Cada tramo usa la variante del shader con lo que tiene (ver "Cómo se llegó al shader actual"), y cada cambio de variante corta la tanda: unos 120 por cuadro. El dibujo indirecto casi nunca junta más de un dibujo por llamada, así que apagarlo no cambia nada. Grabar todo cuesta 1,4 ms de CPU, así que no es lo que limita.

## La GPU por pasada (media, ms; 120 Hz)
| Corrida | subida | suave | baja | capas | principal | total |
|---|---|---|---|---|---|---|
| Mezclada, base | 0,09 | 0,29 | — | 0,63 | 7,69 | 8,70 |
| Toda extrema, base | 0,07 | 0,48 | — | 3,72 | 20,51 | 24,77 |
| Varios, base | 0,07 | 0,59 | — | 3,73 | 19,47 | 23,86 |
| Toda extrema, todas juntas | 0,08 | 0,19 | 0,40 | — (en el mosaico) | 37,23 | 37,90 |
| Varios, todas juntas | 0,09 | 0,38 | 0,27 | — (en el mosaico) | 39,04 | 39,79 |

**Las pasadas:**
- **suave:** el desenfoque en vivo de la transformación del Fondo.
- **baja:** los tramos a baja resolución.
- **capas:** las capas armadas antes de la pasada principal. En Toda extrema son unas 15 por cuadro, y en Varios unas 26.

**De dónde salen los números:** son las consultas de tiempo de Vulkan entre pasadas. Snapdragon Profiler no se usó, así que **no hay una captura de un cuadro por pasada con contadores** (lo que pide el paso 5). Lo que dice cuánto cuesta cada cosa dentro de la pasada principal son los interruptores de abajo.

### Qué se lleva la pasada principal (Toda extrema, base, 60 Hz, corridas de 10 s)
| Interruptor | fps | GPU | capas | principal |
|---|---|---|---|---|
| ninguno | 37,0 | 25,1 | 3,8 | 20,7 |
| shader de píxeles plano (`vkd1`: el color del vértice, sin leer páginas) | **59,7** | 12,3 | 4,0 | **7,8** |
| sin la tarjeta ni las máscaras (`vkd2`) | 50,9 | 17,7 | 3,4 | 13,8 |
| los dos (`vkd3`) | 59,8 | 12,1 | 3,6 | 8,0 |
| sin el desenfoque en vivo del Fondo (`vkd8`) | 38,5 | 23,7 | 3,7 | 19,9 |
| sin el dibujo indirecto (`vkd4`) | 38,0 | 24,2 | 3,7 | 19,9 |
| Skia, para comparar | 52,6 | 10,7 (todo el cuadro) | | |

- **El shader de píxeles se lleva unos 13 de los 20,7 ms:** la tarjeta y las máscaras, unos 7, y leer las páginas con el tono, unos 6. Lo que queda con el shader plano (7,8 ms) es cubrir los píxeles: la mezcla y lo que se pinta varias veces.
- **El diseño suponía lo contrario.** "Los shaders se escriben a mano y son simples… Lo que baja la GPU son los puntos 6 a 9, no ajustar los shaders." En el Adreno 619, un shader con ramas, varias lecturas de textura y la distancia a la tarjeta en cada píxel cuesta más que pintar el doble de área.
- **Skia hace el mismo trabajo en 10,7 ms** para todo el cuadro: usa un programa chico por cada tipo de dibujo. Con el shader plano, la base tarda 12,3 ms, más que Skia entero. La pasada de capas (3,7 a 4 ms) también cuesta más que la de `prelayer` en Skia (de 1,5 a 3,3 ms en la sexta prueba).

### Cómo se llegó al shader actual
Antes de medir, una calibración: 10 rectángulos que cubren la pantalla.
- **Con un solo shader con todo adentro:** 23 ms. Con el shader plano: 4 ms. En el Adreno, un shader con todo reserva los registros del camino más caro para cada píxel, aunque ese píxel no lo use.
- **El shader, separado en variantes** (con constantes de especialización, según lo que tiene cada tramo: fuentes, tono, tarjeta y cuántas máscaras): la pasada principal de Toda extrema bajó de 46 a 33 ms.
- **Los datos de la tarjeta y de las máscaras, calculados en el shader de vértices** (en lugar de leerlos de un buffer en cada píxel): bajó de 33 a 19,6 ms.
- **Lo demás casi no cambió la pasada principal:** la pasada sin profundidad cuando no hace falta, las áreas de render justas y el desenfoque constante. La pasada del desenfoque en vivo sí bajó a la mitad.

## 3. Cada parte de la GPU (120 Hz)
fps (perdidos) · GPU media / p95, en ms. Entre corchetes, la diferencia de la GPU media con la base.

| Opción | Toda extrema | Varios |
|---|---|---|
| base | 38,1 (68,2 %) · 24,8 / 27,4 | 38,9 (67,6 %) · 23,9 / 25,9 |
| `vtile` | 25,2 (79,0 %) · 38,0 / 41,9 [+13,2] | 25,2 (79,0 %) · 38,2 / 41,5 [+14,3] |
| `vdepth` | 37,4 (68,8 %) · 25,2 / 28,2 [+0,5] | 38,0 (68,3 %) · 24,5 / 26,5 [+0,6] |
| `vlow` | **39,6** (67,0 %) · **23,6** / 28,2 [−1,2] | **39,7** (66,9 %) · **23,3** / 26,2 [−0,6] |
| `vsoft` | 36,3 (69,8 %) · 26,1 / 33,9 [+1,4] | 36,5 (69,6 %) · 25,7 / 35,6 [+1,8] |
| `vastc` | 38,2 (68,2 %) · 24,6 / 27,8 [−0,2] | 38,8 (67,7 %) · 23,9 / 25,9 [0,0] |

- **`vtile` (las capas en el mosaico):** la pasada de capas desaparece (−3,7 ms), pero la principal sube de 20,5 a 37,4 ms.
  - **Cómo está hecha:** una sola subpasada con la pantalla y dos superficies auxiliares. Cada capa se limpia en su rectángulo y se mezcla leyendo la auxiliar como *input attachment*, con una barrera por región al terminar cada capa (unas 15 por cuadro).
  - **Por qué cuesta tanto, lo más probable** (sin el profiler no se confirmó):
    - Con tres superficies del tamaño de la pantalla, el Adreno divide la pantalla en tres veces más bloques y repite la geometría en cada uno.
    - Las barreras dentro de la pasada lo obligan a vaciar lo que está en el mosaico.
- **`vdepth` (no pintar lo tapado):** en Toda extrema y en Varios no hay zonas opacas que tapen algo (0 % de píxeles descartados). Pintar primero lo opaco y probar la profundidad solo agrega trabajo. En los Ejemplos sí se descarta el 42 % de los píxeles.
- **`vlow` (lo desenfocado a baja resolución):** unos 3 tramos por cuadro se pintan a ¼ de resolución, en 0,3 a 0,4 ms. La principal baja de 1 a 1,6 ms. Es la única parte que baja la GPU, y poco.
- **`vsoft` (el desenfoque de la transformación en el shader):** la pasada del desenfoque en vivo baja de 0,48 a 0,14 ms, pero la principal sube 1,6 ms y el p95 de 27 a 34 ms. La fórmula del óvalo integra 12 muestras con `exp` en cada píxel de figuras grandes. Las mezclas de pasos (unos 4,7 por cuadro) son baratas.
- **`vastc` (las texturas comprimidas):**
  - **Lo que ahorra:** las páginas a color bajan de 129 a 32 MB.
  - **La GPU:** no cambia, porque leer las páginas no es lo que pesa.
  - **El armado:** no se alarga de forma visible. La mediana de un post va de 263 a 276 ms, con y sin compresión. Comprimir cuesta unos 11 ms por MB, unos 20 ms por post de mediana.
  - **La calidad:** falla la verificación (ver arriba).

## 4. Todas juntas (sin `vastc`)
| Feed | 60 Hz | 120 Hz |
|---|---|---|
| Ejemplos | 29,3 (51,2 %) · 32,6 / 48,6 | 32,7 (72,7 %) · 30,3 / 48,7 |
| Mezclada | 54,2 (9,7 %) · 14,6 / 31,1 | 66,1 (44,9 %) · 13,4 / 30,6 |
| Toda extrema | 25,3 (57,9 %) · 37,8 / 50,4 | 25,4 (78,8 %) · 37,9 / 48,5 |
| Varios | 24,4 (59,3 %) · 39,3 / 52,8 | 24,1 (79,9 %) · 39,8 / 56,4 |

**Todas juntas rinden menos que la base**, por `vtile`. Los Ejemplos llegan apenas a 29 fps, con una pasada principal de 32,5 ms. Los Ejemplos no se midieron con la base, así que no se sabe cuánto de eso es `vtile`. Sin `vtile`, todas juntas serían la base con `vdepth`, `vlow` y `vsoft`. Sumando lo que cambia cada una, darían unos 25 ms de GPU en Toda extrema. Esa combinación no se midió.

## 5. Traza (todas juntas, Toda extrema, 120 Hz)
- **`sn.render`:** trabaja el 7 % del tiempo. Tarda 40 ms por cuadro, y de eso 37 ms son `vkQueuePresentKHR` esperando a la GPU. Grabar le cuesta 1,5 ms, los nodos 0,4 y enviar 0,1.
- **El hilo principal:** espera al `RenderThread` de Android (`postAndWait`, 31 ms por cuadro). Con la GPU llena, la composición de las vistas de React Native también espera.
- **Los hilos de armado:** cada caja (`sn.caja`) tarda de 1,7 a 2,7 ms, y cada armado (`sn.armar`) 42 ms.
- **Archivos:** `t7-extrema-120-vall-traza.*` (el resumen por hilo, y trabajando y esperando por sección en `.estados.txt`). Hay además un `.pftrace` de FrameTimeline.

## 6. Barridos (todas juntas)
| Barrido | 60 fps | 120 fps | Colapso (menos de 30 fps) | Cuarta prueba (Skia con `inc`, 60 fps / colapso) |
|---|---|---|---|---|
| Elementos chicos | 28–30 | 12–13 | 68–74 | 62–68 / 174–190 |
| Elementos grandes | 19–20 | 10–11 | 44–48 | 40–44 / 113–123 |
| Varios en pantalla | 28–30 | 12–13 | 68–74 | 62–68 / 174–190 |

Con todas juntas, entra la mitad de elementos que con Skia en la cuarta prueba. Con pocos elementos sí llega a 120 Hz: 5 chicos dan 119,7 fps (0,2 % perdidos) y la GPU tarda 5,2 ms.

## Recomendación (séptima prueba)
1. **No adoptar el renderer propio tal como está.**
   - **Lo que sí logró:** la CPU que se buscaba. El hilo de render trabaja unos 2 ms por cuadro, contra 12 a 14 ms de Skia.
   - **Lo que no:** en la GPU tarda más del doble que Skia en Toda extrema y en Varios, y el cuello de botella ya era la GPU.
   - **Para seguir con él, haría falta lo mismo que hace Skia:** muchos programas chicos, uno por tipo de dibujo, con la tarjeta y las máscaras fuera de los píxeles que no las necesitan (por ejemplo, la tarjeta solo cerca de su borde). Ese ajuste de shaders es justo lo que el diseño daba por resuelto. No hay garantía de que baje de los 10,5 ms de Skia.
2. **120 Hz no es para todas las feeds en este celular.** En Toda extrema, aun con un shader de píxeles gratis, la GPU de la base tarda 12,3 ms, y el presupuesto es de 8,3 ms. Con Skia, ni Mezclada pasa a 120 Hz (98,9 fps, 17,6 % perdidos). 120 Hz solo puede ser para posts livianos, o con resolución dinámica.
3. **Las partes, si se sigue con el renderer:**
   - **`vlow` se queda:** es la única que baja la GPU, aunque poco.
   - **`vtile` no:** sube la GPU 13 ms. Las capas siguen armadas antes de la pasada.
   - **`vdepth` no:** en estas feeds no hay nada opaco que tape. Solo rinde en posts con zonas opacas grandes.
   - **`vsoft` no:** sube la GPU y el p95. Además, para verse igual que Skia tuvo que copiar su límite.
4. **Texturas comprimidas: no.** No bajan la GPU y se ven distintas. Lo único que ganan es memoria (129 → 32 MB). Si la memoria llega a ser un problema, se pueden probar solo en las páginas de las imágenes, con un compresor con particiones.
5. **Hace falta un límite por post**, y conviene sacarlo de Skia, no del renderer propio.
   - **Lo mejor medido hasta ahora:** Skia con `inc`, `mclip` y `prelayer`, que en Toda extrema da 55,6 fps a 60 Hz.
   - **El límite:** a 60 Hz, como presupuesto de costo, con al menos los números de la cuarta prueba (62 elementos chicos o 40 grandes por post). Toda extrema (100 por post) no entra.
   - **Falta:** los barridos con esa combinación, para fijarlo.
   - Lo decide el modo Claude.

## Qué falta
- **Los barridos con Skia** (`inc`, `mclip` y `prelayer`) a 60 Hz, para fijar el límite por post.
- **Una captura de un cuadro por pasada con Snapdragon Profiler** (no se hizo), para saber:
  - por qué `vtile` cuesta tanto;
  - por qué la pasada de capas cuesta más que la de Skia.
- **Medir la base con `vlow` y sin `vtile`.**
- **Repetir la línea de base con el cargador puesto,** como piden las condiciones, si los números de Skia se van a usar para el límite.
- **Decidir si en la app se quiere el desenfoque verdadero** de las figuras grandes que cambian de forma, que Skia aproxima.
- **Metal no se hizo.**

# Prueba rápida: por qué cuesta la GPU del renderer propio
14 de diciembre de 2026, Moto g84 (Adreno 619, Vulkan 1.1), por depuración inalámbrica. Es la fase `p7q` de `tools/t3/run3.mjs`. Los resultados están en `apps/mobile/results/t7q/` de la rama `spike/mobile-skia`: las tablas completas en `resumen-7q.md` y las imágenes de la verificación en `imagenes/`.
- **Condiciones:** las de la sexta prueba, **con el cargador puesto** en todas las corridas. La batería estuvo entre el 82 % y el 84 %, y la temperatura entre 36,2 y 36,5 °C.
- **Cómo se corrió:** Toda extrema y Varios a 60 Hz, corridas de 10 s. Skia corrió tres veces por feed, intercalada con el renderer propio: al principio, en el medio y al final.
- **Las corridas de conteo** (paso 1) son aparte y no se cronometran: el shader que cuenta va a unos 16 fps.

Nombres de esta sección:
- **Skia:** el cuadro de Skia con `inc`, `mclip` y `prelayer`, sin el hilo propio, como en la séptima prueba.
- **base:** el renderer propio con los puntos 1 a 5 (opción `vk`).
- **Los cambios:**
  - `vhue`: el tono armado en el shader de vértices y pasado como 3 vectores fijos.
  - `vhueb`: el tono armado en el hilo de render y leído del buffer de nodos.
  - `vcard`: la tarjeta, solo en las cajas que cruzan su borde.
  - `vcardg`: `vcard`, y además las cajas que cruzan un borde recto se recortan como geometría.

## En pocas palabras
- **Todo junto no baja de Skia.** La base con `vhue`, `vcardg` y `vlow` (paso 4) tarda en la GPU 24,3 ms en Toda extrema, contra 10,8 ms de Skia. En Varios tarda 23,3 ms, contra 9,7. Según "Cómo leerlo", **se vuelve a Skia** (`inc`, `mclip` y `prelayer`) a 60 Hz, con un límite por post.
- **El área no lo explica.**
  - **En los posts,** el renderer propio pinta un 18 % más que Skia en Toda extrema y un 22 % más en Varios. Es justo el borde del 20 % de "Cómo leerlo".
  - **Contando todo el cuadro** (Fondo, posts y capas), pinta solo un 10 a 11 % más.
  - **Para tardar el doble,** tendría que pintar el doble.
- **Las cuentas por píxel tampoco:**
  - **`vhue`** no cambia la GPU (−0,05 y +0,01 ms). Solo el 3 a 4 % de los píxeles de los posts lleva tono.
  - **`vcard` y `vcardg`** bajan 2,2 ms en Toda extrema y 0,3 en Varios, y junto con `vhue`, 0,5 y 0,1. Llegan a muy pocos píxeles, porque todas las tarjetas de estas feeds están inclinadas.
- **Lo que más pesa, por descarte, es la ocupación del shader.** Lo caro es tener la tarjeta, las máscaras y las lecturas en la variante, no cuántos píxeles las usan ni cuántas cuentas hacen.
  - **No se pudo medir directamente:** el driver no informa los registros de cada variante, y Snapdragon Profiler no está instalado.
  - **Lo que sí se sabe:** en la séptima prueba, sacar la tarjeta y las máscaras de la variante bajaba la pasada principal 7 ms.
- **La verificación aprueba entera:** 117 comparaciones de la imagen, y la cuenta del shader de vértices en todas las capturas.

## Verificación
Las mismas capturas que la séptima prueba (Mezclada, Toda extrema y Varios a 10 %, 45 % y 80 % del scroll), con la base, cada cambio y sus combinaciones con `vlow`. Son 13 opciones por captura.

| Comparación | Criterio | Aprueba | Peor caso |
|---|---|---|---|
| base, `vhue`, `vhueb`, `vcard`, `vcardg` y sus combinaciones (bordes) | como mucho 0,5 % de los píxeles con más de 8 niveles | 117 de 117 | 0,015 % (Varios a 45 %); máximo 49 niveles, en bordes |
| con `vlow`, en lo desenfocado | diferencia media en las zonas desenfocadas, como mucho 2 niveles | 36 de 36 | 1,27 niveles (Varios a 10 %) |
| shader de vértices contra la cuenta en C++ | | todas | 2,1 × 10⁻⁶ de diferencia relativa |

**`vhue`, `vhueb`, `vcard` y `vcardg` no cambian la imagen:** cada captura da exactamente los mismos números que la base. Con `vcardg`, los vértices recortados se saltean en la comparación del shader de vértices, porque se movieron a propósito.

## 1. El área pintada
**Cómo se cuenta, en pantallas por cuadro:**
- **Skia:** el área de cada caja, cortada con la pantalla y con el recorte geométrico puesto, en las corridas cronometradas. La tarjeta es un `clipRRect` y se corta por su rectángulo, así que las esquinas redondeadas cuentan como adentro: si algo, a Skia le sobra un poco.
- **Entre paréntesis, la cuenta de siempre** (`fillFondo` y `fillPosts`), sin cortar.
- **El renderer propio:** cada píxel que corre el shader de píxeles, contado en el shader. Una variante del shader suma en un buffer con operaciones atómicas, según la variante, la pasada y lo que le pasó al píxel. No tiene recortes geométricos: lo que cae fuera de la tarjeta o en una máscara en 0 se pinta igual, transparente.
- **El control:** en la pasada principal, las ejecuciones del shader de píxeles que informa Vulkan (`pipelineStatisticsQuery`) dan lo mismo que la cuenta del shader: 17,67 contra 17,50 en Toda extrema, y 16,39 contra 16,18 en Varios.

| Feed | Skia: capas | Skia: Fondo | Skia: posts | propio: capas | propio: Fondo | propio: posts | posts, propio / Skia | todo, propio / Skia |
|---|---|---|---|---|---|---|---|---|
| Toda extrema | 1,79 | 6,67 (17,5) | 9,03 (15,3) | 1,74 | 6,88 | 10,62 | **118 %** | 110 % |
| Varios | 1,44 | 7,14 (17,7) | 7,32 (10,9) | 1,42 | 7,22 | 8,96 | **122 %** | 111 % |

**El Fondo y las capas pintan lo mismo en los dos.** La diferencia está en los posts: unas 1,6 pantallas por cuadro. Coincide con lo que el renderer propio pinta fuera de la tarjeta (abajo).

### Lo que el shader pinta sin que se vea (posts, pasada principal y capas)
| Feed | Corrida | posts | con la distancia a la tarjeta | fuera de la tarjeta | en una máscara en 0 | sale transparente (por lo que sea) | con tono |
|---|---|---|---|---|---|---|---|
| Toda extrema | base | 12,36 | 8,61 (70 %) | 1,92 (16 %) | 0,56 (5 %) | 5,30 (43 %) | 0,41 (3 %) |
| Toda extrema | `vcard` | 12,24 | 8,12 (66 %) | 1,84 (15 %) | 0,58 (5 %) | 5,25 (43 %) | 0,41 (3 %) |
| Toda extrema | `vcardg` | 12,36 | 8,22 (67 %) | 1,87 (15 %) | 0,57 (5 %) | 5,28 (43 %) | 0,41 (3 %) |
| Varios | base | 10,38 | 7,47 (72 %) | 1,91 (18 %) | 0,46 (4 %) | 4,64 (45 %) | 0,40 (4 %) |
| Varios | `vcard` | 10,29 | 6,92 (67 %) | 1,82 (18 %) | 0,45 (4 %) | 4,54 (44 %) | 0,40 (4 %) |
| Varios | `vcardg` | 10,37 | 7,04 (68 %) | 1,85 (18 %) | 0,46 (4 %) | 4,59 (44 %) | 0,40 (4 %) |

**Cómo se lee:**
- **"Posts"** suma la pasada principal y la de capas. Por eso pasa de la columna de la tabla anterior, que es solo la principal.
- **Lo que no es extra:** lo que sale transparente por otra razón (el espacio entre las letras de una caja, el borde de un desenfoque) y lo que cae en una máscara en 0. Skia también lo pinta, porque dibuja las mismas cajas y con `mclip` recorta con un shader.
- **Lo que sí es extra:** lo de fuera de la tarjeta. Es el 16 % y el 18 % del área de los posts, más del 10 % que pedía el paso 3 para probar `vcardg`.

**Por qué `vcard` y `vcardg` casi no cambian el área ni la distancia a la tarjeta** (bajan del 70 % al 66 % de los píxeles):
- **Todas las tarjetas están inclinadas.** Todos los posts de Toda extrema y Varios tienen una inclinación de 1,5° y un radio de 22 (`extremo()` en `src/data/gen.js`).
- **Las cajas de las capas están alineadas con la pantalla,** porque las capas se arman en la pantalla. Esas cajas no quedan alineadas con la tarjeta, y `vcardg` solo recorta como geometría las cajas alineadas con ella. Las cajas de las capas son las que más pintan fuera de la tarjeta: 1,13 de 1,92 pantallas en Toda extrema.
- **Las demás cajas que cruzan el borde** solo se recortan si no tienen malla: `vcardg` no recorta las mallas.
- **"Adentro" exige alejarse del borde lo que mide el radio mayor** (22). Una caja que ocupa casi todo el ancho de la tarjeta nunca cumple, aunque no toque ninguna esquina.

## 2. Las variantes del shader de píxeles
**Los registros no se pudieron leer:**
- El driver del Adreno 619 no tiene `VK_KHR_pipeline_executable_properties`.
- Snapdragon Profiler, que trae el compilador del Adreno, no está instalado: pide una cuenta de Qualcomm.

Queda cuánto pinta cada variante, en pantallas por cuadro (Toda extrema, base, 123 cuadros contados). Varios da un reparto parecido, con el Fondo en vivo primero (4,71).

| Pasada | Tipo | Lo que tiene | píxeles | fuera de la tarjeta | máscara en 0 | transparente |
|---|---|---|---|---|---|---|
| principal | posts | a8 + tarjeta | 4,42 | 0,75 | — | 1,21 |
| principal | Fondo | en vivo | 3,67 | — | — | 0,91 |
| principal | posts | capa (con baja y auxiliar) + tarjeta | 3,56 | 1,13 | — | 2,78 |
| principal | Fondo | a8 | 3,21 | — | — | 0,11 |
| principal | posts | a8 | 1,61 | — | — | 0,35 |
| capas | posts | a8 | 0,98 | — | — | 0,18 |
| principal | posts | color + tono | 0,41 | — | — | 0,10 |
| capas | posts | a8 + 1 máscara | 0,32 | — | 0,13 | 0,16 |
| principal | posts | color + tono + tarjeta | 0,26 | 0,03 | — | 0,04 |
| principal | posts | a8 + tarjeta + 1 máscara | 0,21 | 0,01 | 0,13 | 0,15 |
| | | las otras 6 | 0,59 | | | |

**Cómo se lee:**
- **Casi todo el cuadro** (16 de las 19 pantallas) lo pintan 5 variantes. Dos de las tres que más pintan llevan la tarjeta.
- **Las cajas de las capas son las peores:** de cada 10 píxeles que pintan, 8 salen transparentes, y 3 caen fuera de la tarjeta.

## 3 y 4. Cada cambio y todo junto (60 Hz)
fps de la pantalla (perdidos) · GPU media / p95, en ms · pasada principal y de capas, en ms. Entre corchetes, la diferencia de la GPU media con la base.
- **Con Skia,** los fps son los de la app (sin el hilo propio) y la GPU, la de las consultas de OpenGL.
- **El runner eligió solo:**
  - `vhue` antes que `vhueb`, por ser la forma más rápida sumando las dos feeds (49,5 contra 50,3 ms).
  - `vcardg` antes que `vcard`, porque lo de fuera de la tarjeta pasa del 10 %.

### Toda extrema
| Corrida | fps (perdidos) | GPU media / p95 | principal | capas |
|---|---|---|---|---|
| Skia (al principio, en el medio, al final) | 53,1 (11,5 %) · 54,6 (9,0 %) · 52,7 (12,2 %) | 11,0 / 12,5 · 10,5 / 12,2 · 11,1 / 12,5 | | |
| base | 37,2 (37,9 %) | 25,5 / 29,2 | 21,1 | 3,9 |
| `vhue` | 37,7 (37,1 %) | 25,5 / 29,5 [−0,1] | 21,1 | 3,9 |
| `vhueb` | 37,4 (37,6 %) | 25,9 / 29,7 [+0,4] | 21,4 | 3,9 |
| `vcard` | 39,2 (34,7 %) | 23,4 / 29,1 [−2,2] | 19,3 | 3,6 |
| `vcardg` | 38,5 (35,8 %) | 23,4 / 28,5 [−2,1] | 19,4 | 3,6 |
| `vhue` + `vcardg` | 38,4 (35,9 %) | 25,1 / 29,3 [−0,5] | 20,7 | 3,8 |
| **todo junto** (`vhue` + `vcardg` + `vlow`) | **39,6** (33,9 %) | **24,3** / 29,6 [−1,2] | 19,6 | 3,8 (baja: 0,4) |

### Varios
| Corrida | fps (perdidos) | GPU media / p95 | principal | capas |
|---|---|---|---|---|
| Skia (al principio, en el medio, al final) | 53,8 (10,3 %) · 54,3 (9,5 %) · 54,1 (9,8 %) | 9,7 / 10,7 · 9,7 / 10,6 · 9,7 / 10,6 | | |
| base | 39,0 (35,0 %) | 24,0 / 25,7 | 19,6 | 3,7 |
| `vhue` | 39,0 (35,0 %) | 24,0 / 25,9 [0,0] | 19,6 | 3,8 |
| `vhueb` | 38,3 (36,2 %) | 24,4 / 26,5 [+0,4] | 19,9 | 3,9 |
| `vcard` | 39,2 (34,6 %) | 23,7 / 25,4 [−0,3] | 19,4 | 3,7 |
| `vcardg` | 39,2 (34,7 %) | 23,7 / 25,5 [−0,3] | 19,3 | 3,8 |
| `vhue` + `vcardg` | 39,2 (34,6 %) | 23,9 / 25,6 [−0,1] | 19,5 | 3,8 |
| **todo junto** (`vhue` + `vcardg` + `vlow`) | **39,8** (33,6 %) | **23,3** / 25,9 [−0,7] | 18,6 | 3,7 (baja: 0,3) |

**Cómo se lee:**
- **La base varía alrededor de 1 ms entre corridas.** En la séptima prueba dio 24,3 y 25,1 ms en Toda extrema, y acá 25,5.
- **`vcard` en Toda extrema (−2,2 ms) es lo único que pasa de eso,** pero no se repite:
  - en Varios baja 0,3 ms;
  - junto con `vhue` baja 0,5 ms;
  - quita la distancia a la tarjeta en solo el 4 % de los píxeles.
- **`vhueb`, leer el tono del buffer de nodos, cuesta un poco más** que armarlo en el shader de vértices (+0,4 ms en las dos feeds).
- **Todo junto baja de 0,7 a 1,2 ms,** y casi todo es de `vlow`, como en la séptima prueba.
- **Skia, ahora con el cargador puesto,** da en Toda extrema de 52,7 a 54,6 fps, con 10,8 ms de GPU de media. En la séptima prueba, sin el cargador, daba 55,6 fps con 10,5 ms. **Tampoco llega a 60.**

## Cuál de las tres explicaciones pesa más
1. **Pinta más área que Skia: pesa poco.**
   - **Lo que pinta de más:** en los posts, un 18 a 22 % más; en todo el cuadro, un 10 a 11 %.
   - **Lo que ahorraría como mucho:** con la misma área que Skia, y suponiendo que cada píxel cuesta igual, la GPU bajaría unos 2 a 2,5 ms de 24.
   - **Lo que no hace falta mirar:** la tarjeta y las máscaras en 0 que Skia también pinta.
2. **Cuentas por píxel que se podrían hacer una vez por caja: pesan poco.**
   - **El tono:** armarlo una vez por caja no cambia nada.
   - **La tarjeta:** `vcard` llegó a muy pocos píxeles, porque todas las tarjetas de estas feeds están inclinadas (ver arriba), así que la prueba de la tarjeta es débil.
   - **El techo, de la séptima prueba:** sacar la tarjeta y las máscaras del shader del todo (`vkd2`) dejaba la GPU en 17,7 ms, todavía 7 ms por encima de Skia. Ni una tarjeta perfecta alcanza.
3. **La ocupación (registros): es lo que queda, aunque no se pudo medir.**
   - **Cuánto cuesta el shader:** con la misma área, el shader plano tarda 7,8 ms en la pasada principal y el real, 20,7. Esos 13 ms no se explican por el área de más (2 a 2,5 ms) ni por las cuentas que se pueden sacar (casi 0).
   - **Lo que cuesta es que las lecturas y la tarjeta estén en la variante,** aunque cada píxel haga poco con ellas. Las cajas que caen enteras dentro de la tarjeta siguen en la variante con la tarjeta.
   - **Coincide con dos indicios de la séptima prueba:**
     - las texturas comprimidas leen 4 veces menos bytes y la GPU no cambia;
     - en la calibración, el shader con todo costaba 6 veces lo que el plano.
   - **Sin los registros es una deducción, no una medición.**

## Recomendación (prueba rápida)
1. **Volver a Skia** (`inc`, `mclip` y `prelayer`) **a 60 Hz, con un límite por post.** Es la última fila de "Cómo leerlo": todo junto deja la GPU del renderer propio en 24,3 ms en Toda extrema, más del doble que Skia (10,8).
2. **No seguir ajustando el renderer propio para cerrar la diferencia.**
   - **Lo que haría falta:** partir el shader en programas chicos, uno por tipo de dibujo, con la tarjeta solo en las cajas que cruzan su borde (en una variante aparte, no con una rama). Es lo que hace Skia.
   - **Por qué no:** incluso sin la tarjeta ni las máscaras, la GPU no bajaba de 17,7 ms. Para llegar a 10,8, también habría que bajar el costo de leer el atlas y de las capas, y no hay un camino medido para eso.
3. **Lo que se aprendió vale para Skia:**
   - **El área:** a Skia no le sobra (recorta la tarjeta como geometría).
   - **Lo que cuesta:** en el Adreno 619, el costo está en la complejidad de cada programa, más que en el área.
   - **Para el límite por post,** conviene contar lo que pide variantes caras (capas, máscaras, desenfoque en vivo), no solo los elementos.
4. **Lo que sigue:** los barridos con Skia (`inc`, `mclip` y `prelayer`) a 60 Hz y con el cargador, para fijar el límite. Lo decide el modo Claude.

## Qué falta
- **Los barridos con Skia** (`inc`, `mclip` y `prelayer`) a 60 Hz, para fijar el límite por post. Es lo mismo que quedó pendiente de la séptima prueba.
- **Los registros de cada variante:** solo hacen falta si se vuelve a considerar el renderer propio. Hay que instalar Snapdragon Profiler, que pide una cuenta de Qualcomm.
- **`vcard` y `vcardg` con tarjetas sin inclinar:** no se midieron. Con estas feeds casi no se aplican.
