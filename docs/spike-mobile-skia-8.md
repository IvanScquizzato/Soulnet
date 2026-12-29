# Octava prueba: menos fragmentos y fragmentos más baratos

> Parte del informe de las pruebas de rendimiento de la app mobile. El índice, con todas las pruebas, está en `docs/spike-mobile-skia.md`. El código y los resultados crudos están en la rama `spike/mobile-skia`.

14 y 15 de diciembre de 2026, Moto g84 (Adreno 619, Vulkan 1.1), por depuración inalámbrica. Son las fases `p8` y `p8tres` de `tools/t3/run3.mjs`. Los resultados están en `apps/mobile/results/t8/` de la rama `spike/mobile-skia`: las tablas completas en `resumen-8.md`, las imágenes de la verificación en `imagenes/` y capturas del atlas (Mezclada, Toda extrema y Varios, con todas las partes) en `atlas/`.
- **Condiciones:** las de la sexta prueba, **con el cargador puesto** en todas las corridas. La batería estuvo entre el 97 % y el 100 %, y la temperatura entre 32,2 y 34,3 °C. A mitad de la prueba el cargador se desconectó; el corredor esperó sin medir hasta que se volvió a conectar.
- **Cómo se corrió:** los pasos 0 a 6 del documento. El paso 7 (barridos) no se corrió, porque Toda extrema no llegó a 60 fps. Se agregó una corrida que el documento no prevé: las tres partes que bajan la GPU, juntas (ver "6b").

Nombres de esta sección:
- **Skia:** el cuadro de Skia con `inc`, `mclip` y `prelayer`, sin el hilo propio.
- **base:** el renderer propio con `vhue` y `vlow`.
- **Las partes:** `vocc` (oclusión entre elementos), `vcardc` (la tarjeta recortada en la CPU), `vlaymesh` (mallas justas para las capas), `vmesh2` (mallas más ajustadas al armar), `vsmall` (programas chicos) y `vfast` (el shader de píxeles revisado). `vfaste` es `vfast` más las distancias a los bordes de las máscaras calculadas en el shader de píxeles en lugar de interpoladas.
- **Todas juntas:** la base con las seis partes (sin `vfaste`).
- **Las tres juntas:** la base con `vcardc`, `vsmall` y `vlaymesh`.
- **La CPU del hilo de render:** lo que trabaja en cada cuadro (nodos, que incluye los recortes, grabar y enviar). En `resumen-8.md`, la columna "CPU (cuadro)" suma además la espera a la GPU y a la pantalla, así que cuando la GPU limita, se acerca al tiempo del cuadro.

## En pocas palabras
- **No aprueba.** Con todas juntas, a 60 Hz, Toda extrema va a 52,6 fps con 12,4 % de cuadros perdidos, y Mezclada a 58,9 fps con 1,8 %. La verificación aprueba entera.
- **Tres partes bajan la GPU y tres no:**
  - **Bajan:** `vcardc` (−8,1 ms en Toda extrema, −6,9 en Varios), `vsmall` (−4,3 y −3,4) y `vlaymesh` (−3,7 y −3,6).
  - **No bajan:** `vocc` (−0,6 y +0,2, dentro del ruido), `vmesh2` (+1,2 y +0,8) y `vfast` (+1,4 y +0,7; `vfaste`, +0,8 y +0,8).
- **Las tres que bajan, juntas, andan mejor que todas juntas.** En Toda extrema a 60 Hz: 57,2 fps con 4,7 % de cuadros perdidos, y la GPU en 13,6 ms de media (17,1 de p95), contra 24,4 de la base. Es la primera vez que el renderer propio supera a Skia en fps en Toda extrema (Skia: 53,6, 53,9 y 45,7 fps), aunque su GPU sigue 2,5 ms por encima (Skia: 11,0 a 11,5 ms).
  - **Lo que todavía limita es la GPU en los picos:** el p95 (17,1 ms) pasa el presupuesto de 16,7. La CPU del hilo de render trabaja 3,4 ms por cuadro.
  - **Con todas juntas anda peor** porque `vmesh2` y `vfast` suben la GPU, y porque `vmesh2` multiplica lo que corta `vcardc` en la CPU (937 pedazos por cuadro, contra 540 con las tres).
- **A 120 Hz, Toda extrema queda lejos:** 65,1 fps con las tres juntas (la GPU tarda 13,1 ms y el presupuesto es de 8,3). Los Ejemplos y Mezclada sí andan cerca: 119,6 y 111,3 fps con todas juntas.
- **Lo que cuesta en cada fragmento es traer los números interpolados, no lo que el shader hace con ellos:**
  - En el modelo de costo, interpolar y leer 8 vec4 cuesta 5 veces la base, y lo mismo sin leerlos no cuesta nada.
  - Reemplazar cualquier variante por el shader plano (que lee todos sus números) baja la GPU 1 ms como mucho.
  - Lo que más baja, `vcardc`, saca la tarjeta (y sus números) de la mayoría de las cajas.
- **El techo de la oclusión es chico:** en los posts, un 9 % de los fragmentos en Toda extrema, 2,5 % en Mezclada, 0 en Varios y 10 % en los Ejemplos. Hay entre 0,5 y 1 centro opaco por cuadro, menos de lo esperado (ver "Qué falta").
- **La predicción no sirve:** se pasa del 460 al 490 %. Según "Cómo leerlo", al modelo le falta algo, y lo que sigue es leer los registros con Snapdragon Profiler.
- **Después de la prueba se midió el piso** (ver "8. Después de la prueba"). Con las tres juntas, el shader cuesta solo unos 3 ms en la pasada principal de Toda extrema (antes, 12,6), y con un shader gratis la GPU tardaría 11,2 ms. **Lo que queda es sobre todo cantidad de fragmentos:** a 60 Hz falta poco, y a 120 Hz Toda extrema no entra con ningún shader.

## Verificación
Las mismas capturas que la séptima prueba (Mezclada, Toda extrema y Varios a 10 %, 45 % y 80 % del scroll), con la base, cada parte y todas juntas: 81 comparaciones con la imagen de Skia.

| Comparación | Criterio | Aprueba | Peor caso |
|---|---|---|---|
| base, cada parte y todas juntas, contra Skia (bordes) | fuera de lo desenfocado, como mucho 0,5 % de los píxeles con más de 8 niveles | 81 de 81 | 0,000 % fuera de lo desenfocado; máximo 253 niveles en algún píxel de borde, con `vmesh2` |
| con `vlow`, en lo desenfocado | diferencia media en las zonas desenfocadas, como mucho 2 niveles | 81 de 81 | 1,28 niveles (Varios a 10 %, con `vmesh2`) |
| `vocc` contra la base, píxel a píxel | ningún píxel con más de 1 nivel | 9 de 9 | 1 nivel |
| shader de vértices contra la cuenta en C++ | | todas | 5,8 × 10⁻⁶ de diferencia relativa |
| la cuenta en C++ contra `animOut()` | 1 × 10⁻⁴ | 600 de 600 | 1,3 × 10⁻⁴ (absoluta, en un valor grande) |

- **`vfast` cumple el criterio con 16 bits,** así que no hizo falta pasar nada a 32 bits.
- **`vmesh2` cambia los bordes de algunas cajas:** la malla nueva corta los píxeles de alfa 1/255 o menos, que antes se pintaban. Por eso sube la mayor diferencia, aunque la cantidad de píxeles distintos no cambia.

## 1. El modelo de costo
Rectángulos de pantalla completa en una textura del tamaño de la pantalla, con mezcla salvo `noblend`, con 2 y con 8 pantallas, 5 veces cada uno (la mediana). Lo que sigue son los ms por millón de fragmentos (una pantalla son 2,59 millones).

| Qué | Configuración | ms por millón | Lo que dice |
|---|---|---|---|
| La base (4 números interpolados que se leen, una mezcla) | `base` | 0,19 | |
| Sin mezcla | `noblend` | 0,19 | La mezcla no cuesta. |
| Cuentas (multiplicaciones y sumas encadenadas) | `alu8`, `alu32`, `alu64`, `alu128` | 0,42, 1,23, 2,02, 3,89 | Unos 0,03 por cuenta encadenada. |
| Cuentas en 16 bits | `alu32m`, `alu128m` | 1,72, 6,56 | **`mediump` es más lento** en este driver. |
| Lecturas parejas | `tex1`, `tex2`, `tex3` | 0,38, 0,57, 0,80 | Unos 0,19 por lectura. |
| Lecturas de capas distintas del arreglo | `tex3L` | 0,74 | La capa no cuesta. |
| Lecturas dispersas | `tex1S`, `tex3S`, `tex3LS` | 22,9, 76,3, 84,2 | Muy caras (la caché); el atlas no lee así. |
| `textureLod` y `texelFetch` | `tex1lod`, `tex3lod`, `tex1fetch`, `tex3fetch` | 0,39, 0,74, 0,41, 0,80 | Igual que `texture`. |
| Números interpolados (vec4) | `nv2`, `nv4`, `nv8` | 0,30, 0,52, 0,97 | **Lo caro:** unos 0,1 por vec4. |
| Los mismos, fijos (*flat*) | `nv1f`, `nv2f`, `nv4f`, `nv8f` | 0,15, 0,22, 0,37, 0,67 | Fijos cuestan un 30 % menos. |
| 8 vec4 que no se leen | `nv8u` | 0,15 | Lo que no se lee no cuesta. |
| Interpolados en 16 bits | `nv4m`, `nv8m` | 0,43, 0,80 | Un 17 % menos. |
| Valores vivos a la vez (con sus cuentas) | `live8`, `live16`, `live24`, `live24m` | 6,6, 12,1, 17,6, 13,5 | Muy caros: el shader real no llega a tanto (ver la predicción). |
| Una rama pareja y una que no | `br1`, `br2` | 0,47, 0,49 | Cuestan lo mismo. |
| Combinadas | `tex1alu32`, `tex3alu32nv8` | 1,27, 2,25 | Casi la suma de las partes. |

El modelo corrió dentro de la app, al principio de una corrida de Toda extrema (sin medir esa corrida). En 20 s no llegó a 7 de las 39 configuraciones (las de lecturas dispersas tardan unos 24 s), así que se corrió otra vez con 60 s y se juntaron las dos.

## 2. Qué variante se lleva el tiempo
Cada una de las 5 variantes que más pintan, reemplazada por el shader plano, en Toda extrema y Varios a 60 Hz (10 s). Se comprobó con una captura que el reemplazo se aplica (el texto de la variante se ve como cajas lisas).

| Variante | Toda extrema: pantallas por cuadro | GPU (base: 24,37) | Varios: pantallas por cuadro | GPU (base: 23,94) |
|---|---|---|---|---|
| posts: capa + baja + aux + tarjeta | 4,44 | 24,19 (−0,18) | 3,86 | 23,21 (−0,73) |
| posts: a8 + tarjeta | 3,74 | 23,86 (−0,51) | 3,14 | 22,91 (−1,03) |
| Fondo: vivo | 3,61 | 25,72 (+1,35) | 4,58 | 26,93 (+2,99) |
| capas y baja: a8 | 1,11 | 25,08 (+0,71) | 0,75 | 23,65 (−0,29) |
| posts: a8 | 0,98 | 25,69 (+1,32) | 0,92 | 23,74 (−0,20) |

- **Ninguna variante baja más de 1 ms.** Lo que cada variante calcula con sus números casi no cuesta.
- **Algunas suben:** el shader plano lee todos los números que pasan de vértices a píxeles, también los que esa variante no usa. Por eso no es un piso para las variantes que usan pocos (como el Fondo vivo), y esas filas no dicen cuánto cuestan.

## 3. El techo de la oclusión
Fragmentos que corre el shader de píxeles en la pasada principal (pantallas por cuadro), contados con el shader que cuenta y la prueba de profundidad antes del shader, sin `vocc` y con `vocc`. El shader que cuenta no funciona con `vhue`, así que estas corridas son sin `vhue` (pintan los mismos fragmentos).

| Feed | Todo: sin → con | Menos | Posts: sin → con | Menos (posts) | Fondo: sin → con |
|---|---|---|---|---|---|
| Ejemplos | 6,52 → 5,60 | 14,0 % | 3,08 → 2,76 | 10,3 % | 3,44 → 2,84 |
| Mezclada | 6,48 → 6,18 | 4,6 % | 3,78 → 3,68 | 2,5 % | 2,70 → 2,49 |
| Toda extrema | 15,63 → 13,64 | 12,8 % | 11,02 → 10,03 | 9,0 % | 4,61 → 3,61 |
| Varios | 14,86 → 15,04 | −1,2 % | 9,29 → 9,47 | −1,9 % | 5,57 → 5,58 |

- **Hay pocos centros:** 0,5 por cuadro en Toda extrema, 0,9 en Mezclada y 1,1 en Varios. Lo que más descarta es el Fondo (−22 % en Toda extrema).
- **En las corridas cronometradas,** `vocc` no cambia la GPU (−0,55 ms en Toda extrema y +0,21 en Varios).

## 4. La predicción
Por variante: los fragmentos de la base por su costo en el modelo, con la base, los números interpolados (`nv8`), una lectura por la fuente y por cada máscara (`tex1`), y cuentas (`alu32`): 1 por la cobertura y el color, 1 por la tarjeta, 1 por el tono y ½ por máscara. Esa forma de pasar del shader real a las unidades del modelo no está en el documento: es mía.

| Feed | Predicción | Medido (pasada principal) | Diferencia |
|---|---|---|---|
| Toda extrema | 115,7 ms | 19,6 ms | +490 % |
| Varios | 107,3 ms | 19,2 ms | +460 % |

- **No es solo la forma de contar las cuentas.** La pasada principal de Toda extrema corre 40 millones de fragmentos en 19,6 ms: 0,48 ms por millón. Eso es la mitad de lo que el modelo da solo por interpolar 8 vec4 (0,97), y el shader real interpola más.
- **Así que la escena sintética no se parece al cuadro real** en algo que no se midió (quizá cómo el Adreno reparte los rectángulos de pantalla completa en sus mosaicos). El modelo sirve para comparar una cosa con otra, no para sumar.

## 5. Cada parte por separado (60 Hz, 10 s)

| Corrida | Toda extrema: fps (perdidos) | GPU media / p95 | principal / capas | CPU del hilo de render | Varios: fps (perdidos) | GPU media / p95 |
|---|---|---|---|---|---|---|
| Skia | 53,6 (10,6 %), 53,9 (10,2 %), 45,7 (23,8 %) | 11,0 a 11,5 / 12,6 a 13,4 | | | 52,9 (11,8 %), 55,1 (8,2 %), 55,9 (6,8 %) | 9,6 a 9,8 / 10,6 a 10,8 |
| base | 37,0 (38,6 %) | 24,37 / 29,40 | 19,62 / 3,81 | 1,2 ms | 37,7 (37,1 %) | 23,94 / 26,97 |
| `vocc` | 38,8 (35,3 %) | 23,82 / 30,30 | 19,34 / 3,64 | 1,5 ms | 38,4 (35,9 %) | 24,15 / 26,80 |
| `vcardc` | 53,0 (11,6 %) | **16,26** / 20,39 | 11,60 / 3,74 | 2,3 ms (recortes: 0,9) | 51,2 (14,6 %) | **17,04** / 19,47 |
| `vlaymesh` | 44,2 (26,4 %) | **20,71** / 26,47 | 16,14 / 3,68 | 1,9 ms (celdas: 0,8) | 44,8 (25,3 %) | **20,31** / 22,97 |
| `vmesh2` | 37,1 (38,1 %) | 25,57 / 30,53 | 20,71 / 3,94 | 1,5 ms | 37,9 (36,8 %) | 24,75 / 28,12 |
| `vsmall` | 44,6 (25,6 %) | **20,09** / 25,64 | 15,86 / 3,34 | 1,3 ms (agrupar: 0,2) | 44,1 (26,5 %) | **20,56** / 23,06 |
| `vfast` | 37,4 (37,6 %) | 25,73 / 31,39 | 20,88 / 3,94 | 1,5 ms | 37,8 (36,9 %) | 24,63 / 27,30 |
| `vfaste` | 37,8 (37,0 %) | 25,21 / 31,19 | 20,41 / 3,87 | 1,4 ms | 37,6 (37,3 %) | 24,71 / 27,75 |

- **`vcardc`:** en Toda extrema, por cuadro, 73 cajas se cortan en 292 pedazos, 53 quedan enteras adentro (y pasan a una variante sin tarjeta) y 1 queda afuera. Las llamadas suben de 139 a 237. No se separó cuánto baja por los fragmentos que quedan afuera y cuánto por las variantes sin tarjeta.
- **`vlaymesh`:** las capas pintan 3574 de sus 9542 celdas de 32 px (el 37 %). Lo que baja es la pasada principal (donde se pintan las capas), no la de capas.
- **`vsmall`:** 114 programas por cuadro en Toda extrema (127 en la base) y 0,2 ms de CPU para agruparlos.
- **`vmesh2` y `vfast` suben la GPU.** `vmesh2` suma triángulos, y en el Adreno `mediump` no ayuda (ver el modelo de costo).
- **Skia varía mucho entre corridas:** en Toda extrema, la tercera fue a 45,7 fps, con la GPU parecida y más CPU.

## 6. Todas juntas (30 s, con lanzamientos)

| Feed | 60 Hz: fps (perdidos) | GPU media / p95 | CPU del hilo de render (recortes) | 120 Hz: fps (perdidos) | GPU media / p95 |
|---|---|---|---|---|---|
| Ejemplos | 60,8 (1,1 %) | 8,73 / 9,76 | 1,5 ms (0,7) | 119,6 (0,4 %) | 4,88 / 5,23 |
| Mezclada | 58,9 (1,8 %) | 9,32 / 12,92 | 2,5 ms (1,2) | 111,3 (6,2 %) | 6,17 / 8,46 |
| Toda extrema | 52,6 (12,4 %) | 15,68 / 19,75 | 4,3 ms (3,0) | 56,3 (53,1 %) | 15,46 / 19,41 |
| Varios | 49,7 (17,2 %) | 16,91 / 19,70 | 5,6 ms (3,9) | 52,2 (56,5 %) | 16,91 / 19,77 |

- **Los recortes se triplican con `vmesh2`:** cada caja tiene más pedazos de malla, y `vcardc` corta cada uno (937 pedazos por cuadro en Toda extrema, 1152 en Varios).
- **En Mezclada,** lo que se pierde no es por el cuadro (la GPU tarda 9,3 ms): son unos pocos cuadros muy largos (el peor, 150 ms), mientras se arman posts.

## 6b. Las tres juntas (30 s, con lanzamientos)
No está en los pasos del documento. Se corrió porque `vocc`, `vmesh2` y `vfast` no bajaron la GPU por separado, y `vmesh2` triplicaba los recortes.

| Feed | 60 Hz: fps (perdidos) | GPU media / p95 | principal / capas | CPU del hilo de render (recortes) | 120 Hz: fps (perdidos) | GPU media / p95 |
|---|---|---|---|---|---|---|
| Ejemplos | 59,4 (1,0 %) | 9,03 / 9,76 | 8,45 / 0 | 1,6 ms (0,7) | 112,8 (1,8 %) | 5,50 / 6,09 |
| Mezclada | 56,4 (2,2 %) | 9,17 / 12,44 | 7,52 / 0,96 | 2,8 ms (0,8) | 103,6 (5,4 %) | 6,03 / 8,23 |
| Toda extrema | **57,2 (4,7 %)** | **13,59** / 17,15 | 9,44 / 3,27 | 3,4 ms (2,1) | 65,1 (45,8 %) | 13,11 / 17,10 |
| Varios | 55,2 (8,0 %) | 14,60 / 17,03 | 10,36 / 3,35 | 4,9 ms (3,1) | 60,9 (49,3 %) | 14,22 / 16,95 |

- **Lo que bajan juntas no es la suma de lo que bajan por separado:** en Toda extrema, −10,8 ms contra −16,1. `vcardc` y `vsmall` sacan en parte lo mismo (la tarjeta de las variantes).
- **En Toda extrema, la media de la GPU entra en el presupuesto de 60 Hz y el p95 no.** Los cuadros perdidos (4,7 %) ya están por debajo del 5 %, pero los fps no llegan a 59.
- **En Mezclada y los Ejemplos, los fps bajan respecto de todas juntas** (56,4 contra 58,9, y 59,4 contra 60,8), con la GPU igual. En los Ejemplos es ruido, pero en Mezclada no: se repite en las tres corridas (ver "8. Después de la prueba").
- **La memoria** queda entre 275 y 452 MB (PSS máxima), contra 522 a 593 de Skia.

## 7. Barridos
No se corrieron: el documento los pide solo si Toda extrema llega a 60 fps con menos del 5 % de cuadros perdidos.

## 8. Después de la prueba: el piso y las repeticiones
Dos mediciones que no están en el documento, corridas el mismo día con la misma app y las mismas condiciones (batería al 100 %, de 32,8 a 33,9 °C).

### El piso de la GPU con las tres juntas
El shader plano (`vkd1`, el de la séptima prueba: el color del vértice, sin leer el atlas) en la pasada principal. Como en la séptima prueba, sin `vhue` (el shader plano no lo usa), así que cada piso se compara con la misma corrida sin `vhue` y con el shader real. 60 Hz, 10 s.

| Feed | Corrida | fps (perdidos) | GPU media / p95 | principal | capas | Lo que cuesta el shader en la principal |
|---|---|---|---|---|---|---|
| Toda extrema | base | 38,5 (35,7 %) | 24,60 / 29,40 | 19,91 | 3,79 | |
| | base, shader plano | 59,9 (0,1 %) | 12,26 / 14,85 | 7,33 | 3,95 | 12,6 ms |
| | las tres juntas | 56,2 (6,4 %) | 13,83 / 17,68 | 9,50 | 3,38 | |
| | las tres juntas, shader plano | 59,0 (1,6 %) | 11,22 / 14,39 | 6,53 | 3,70 | **3,0 ms** |
| Varios | base | 39,5 (34,2 %) | 23,46 / 26,15 | 18,86 | 3,72 | |
| | base, shader plano | 59,8 (0,3 %) | 11,97 / 13,82 | 7,20 | 3,82 | 11,7 ms |
| | las tres juntas | 56,4 (6,0 %) | 14,57 / 16,68 | 10,29 | 3,39 | |
| | las tres juntas, shader plano | 59,8 (0,3 %) | 11,40 / 13,10 | 6,91 | 3,55 | **3,4 ms** |

- **El piso de la base se repite:** 12,3 ms, como en la séptima prueba.
- **Las tres juntas bajan sobre todo el costo, no la cantidad.** Lo que cuesta el shader en la pasada principal baja de 12,6 a 3,0 ms en Toda extrema, y la pasada principal con el shader plano, solo de 7,3 a 6,5 ms. Así que lo que bajan `vcardc` y `vlaymesh` es casi todo por el costo (variantes sin tarjeta, menos números interpolados), y poco por los fragmentos que dejan de pintar.
- **Lo que queda es sobre todo cantidad:** con las tres juntas, la GPU tarda 13,8 ms, y 11,2 serían igual con un shader gratis: 6,5 de la pasada principal, 3,4 a 3,7 de las capas (que el shader plano no toca) y 0,4 de la baja resolución. Es lo mismo que tarda todo el cuadro de Skia (11,0 a 11,5 ms).
- **A 60 Hz alcanza con un poco:** con el shader plano, Toda extrema va a 59,0 fps y Varios a 59,8, con el p95 de la GPU en 14,4 y 13,1 ms. Bajar 1 ms del p95 de las tres juntas (17,7 sin `vhue`) ya lo deja dentro de los 16,7 ms.
- **A 120 Hz no alcanza ningún shader:** el piso (11,2 ms) pasa el presupuesto de 8,3. Para Toda extrema a 120 Hz habría que pintar menos área.

### Mezclada y los Ejemplos, repetidas
60 Hz, 30 s con lanzamientos, como el paso 6.

| Feed | Corrida | fps (perdidos) | GPU media | Cuadros perdidos después de una subida al atlas | Peor cuadro |
|---|---|---|---|---|---|
| Ejemplos | las tres juntas (3 corridas) | 59,4, 59,4, 59,3 (1,0 a 1,1 %) | 8,9 a 9,0 | 0 | 267 a 284 ms |
| | todas juntas (2 corridas) | 60,8, 59,4 (1,1 y 1,0 %) | 8,7 y 9,3 | 0 | 267 ms |
| Mezclada | las tres juntas (3 corridas) | 56,4, 56,5, 56,4 (2,1 a 2,2 %) | 9,0 a 9,2 | 81 a 87 | 183 a 233 ms |
| | todas juntas (2 corridas) | 58,9, 58,7 (1,8 y 2,2 %) | 9,3 | 6 y 7 | 150 y 183 ms |

- **En los Ejemplos es ruido:** las tres juntas y todas juntas dan lo mismo.
- **En Mezclada no:** con las tres juntas va 2,4 fps más lenta en las tres corridas, con la GPU igual. La diferencia está en los cuadros que siguen a una subida al atlas: se pierden 81 a 87, contra 6 o 7 con todas juntas. No se midió cuál de las otras tres partes (`vocc`, `vmesh2` o `vfast`) lo evita, ni por qué.
- **Lo que se pierde en Mezclada no es el cuadro:** la GPU tarda 9 ms. Son los cuadros con subidas al atlas (en las dos combinaciones hay cuadros de 150 a 233 ms).

## Lo que se hizo distinto del documento
- **La corrida de las tres juntas** (6b) no estaba en los pasos.
- **Los centros opacos se validan:** además de calcularse con la forma, el polígono se comprueba contra los píxeles de la caja (todos opacos, con 1,5 texeles de margen). Las imágenes se recortan a su destino.
- **La tarjeta se parte en hasta 11 pedazos, no 9:** las franjas de 1 px de los bordes rectos también llevan la tarjeta, por el antialias del borde, que si no se perdería.
- **`vmesh2` va como rectángulos apilados** (hasta 16 por franja, en una grilla de 8 px, con hasta 24 franjas, una por renglón en los textos), que juntos forman el polígono no convexo sin superponerse, en lugar de un polígono simplificado de 64 vértices.
- **`vfast` no pasa a 32 bits solo:** no hizo falta, porque cumple el criterio con 16 bits. Lo de calcular las distancias a los bordes de las máscaras en el shader de píxeles es una opción aparte (`vfaste`), para medirlo por separado.
- **El conteo de fragmentos se hizo sin `vhue`** (el shader que cuenta no funciona con él).
- **La predicción** usa una forma de pasar del shader real a las unidades del modelo que no está en el documento (ver el paso 4).
- **La frecuencia de la pantalla** se lee al terminar cada corrida. En algunas corridas a 60 Hz se leyó 120, pero los fps de la pantalla coinciden con 60 Hz, así que no parece un error de la medición.
- **El armado de un post no se puede leer:** la mediana va de 162 a 3775 ms entre corridas con el mismo armado (por ejemplo, 1983 en la base y 266 con `vfaste`), porque incluye la espera en la cola. El criterio de `vmesh2` sobre el armado no se pudo aplicar, pero `vmesh2` no queda igual (sube la GPU).

## Cómo leerlo, fila por fila
| Si… | Pasó | Entonces… |
|---|---|---|
| La predicción se aleja más del 20 % | Sí: +460 a +490 %. | Instalar Snapdragon Profiler y leer los registros de cada variante. |
| El techo de la oclusión es chico en Toda extrema y grande en los Ejemplos | Chico en las dos: 9 % y 10 % de los fragmentos de los posts. | La fila pide los dos; con un techo chico también en los Ejemplos, y sin bajar la GPU, queda la de abajo. |
| Una parte no baja la GPU | `vocc`, `vmesh2`, `vfast` y `vfaste`. | No se usan. |
| `vmesh2` alarga el armado más de un 20 % | No se pudo leer (ver arriba). | — |
| `vsmall` lleva la CPU por encima de 4 ms | No: 1,3 ms solo. Con todas juntas, la CPU pasa de 4 ms (4,3 en Toda extrema, 5,6 en Varios), pero por los recortes, no por `vsmall`. | — |
| Todas juntas llegan a 60 fps en Toda extrema | No: 52,6. Las tres juntas, 57,2. | — |
| No llegan | | Leer con el modelo qué queda (abajo). Lo decide el modo Claude. |

**Qué queda:** el modelo de costo no lo puede decir (la predicción no sirve), pero el piso medido después sí (ver "8. Después de la prueba"). Con las tres juntas, de los 13,8 ms de la GPU de Toda extrema, unos 3 son lo que cuesta el shader y 11,2 son la cantidad. Según "Cómo leerlo", lo que queda es sobre todo pintar menos área, y lo decide el modo Claude.

## Recomendación (octava prueba)
1. **Quedan `vcardc`, `vsmall` y `vlaymesh`.** Bajan la GPU de Toda extrema de 24,4 a 13,6 ms y la llevan a 57,2 fps con 4,7 % de cuadros perdidos. Con ellas, el renderer propio supera a Skia en fps en Toda extrema y Varios.
2. **No quedan `vmesh2`, `vfast` ni `vfaste`:** suben la GPU. Tampoco `vocc` por ahora: no baja la GPU y su techo es chico, aunque hay menos centros de los esperados (ver "Qué falta").
3. **El renderer propio todavía no aprueba,** pero está cerca a 60 Hz: falta bajar los picos de la GPU (p95 de 17,1 ms en Toda extrema) a menos de 16,7. A 120 Hz, Toda extrema no entra (13,1 ms contra 8,3): 120 Hz, solo en las feeds livianas.
4. **Lo que queda es sobre todo cantidad** (ver "8. Después de la prueba"):
   - **A 60 Hz:** el shader ya cuesta solo unos 3 ms en Toda extrema, y con un shader gratis iría a 59 fps. Falta poco: bajar 1 ms del p95. Lo más grande que queda son las capas (3,4 ms), que el shader plano no toca, y la pasada principal (6,5 ms con el shader plano).
   - **A 120 Hz:** el piso (11,2 ms) pasa el presupuesto (8,3). Solo se llega pintando bastante menos área.
   - **Snapdragon Profiler** ya no hace falta para decidir esto: el piso dice lo mismo sin los registros.
5. **Mezclada con las tres juntas pierde cuadros después de las subidas al atlas** (81 a 87 por corrida, contra 6 o 7 con todas juntas), en las tres corridas. Antes de quedarse con las tres, hay que saber cuál de las otras partes lo evita.
6. **Si se adopta el renderer propio y cómo seguir lo decide el modo Claude.** El límite por post sigue siendo el último recurso.

## Qué falta
- **Cuál de `vocc`, `vmesh2` y `vfast` evita los cuadros perdidos después de las subidas al atlas en Mezclada,** y por qué.
- **Por qué hay tan pocos centros opacos** (0,5 a 1 por cuadro). Puede que el armado descarte centros válidos (por la validación contra los píxeles, o porque en estas feeds casi todo está animado, en capas o dentro de otro elemento). Si se arregla, el techo de la oclusión puede ser más alto.
- **Cuánto de `vcardc` es por los fragmentos de afuera** y cuánto por las variantes sin tarjeta, por separado. Juntas con `vlaymesh`, los fragmentos que dejan de pintar ahorran unos 0,8 ms y el resto es costo.
- **Los registros de cada variante,** con Snapdragon Profiler: solo si hace falta saber qué parte del shader son los 3 ms que quedan.
- **Una medida del armado de un post que no incluya la espera en la cola.**
- **Los barridos,** cuando Toda extrema llegue a 60 fps.
- **Metal no se hizo.**

## Revisión de las capturas del atlas (15 de diciembre)
Después de la prueba se revisaron las capturas del atlas de Toda extrema (`results/t8/atlas/extrema`: 4 páginas de un canal, 3 a color, las 6 páginas de capas y la textura de baja resolución) y un cuadro del renderer propio.
- **Bien:** cada cosa va en la página que le toca (el texto sin efectos en un canal; el texto con efectos y `blink`, y las imágenes, a color), el empaquetado (también los textos girados), los desenfoques se desvanecen enteros dentro de su caja (el margen de 4 desvíos alcanza), los bordes de las tarjetas van en tiras y no en una caja del tamaño de la tarjeta, el recorte de la tarjeta inclinada en las capas, y el alfa premultiplicado.
- **Un error que se ve:** las imágenes de los elementos se agrandan con el píxel más cercano, y en pantalla se ven en escalones. `draw.js` las dibuja con `drawImageRect`, que en React Native Skia usa `SkSamplingOptions()` (sin filtrado). La web las suaviza. La verificación no lo ve porque Skia y el renderer propio leen el mismo atlas.
- **Memoria de más:** las 6 páginas de capas (2176 × 2432 a color, unos 127 MB de la GPU) se reservan al empezar; en Toda extrema se usaron 4 y en Mezclada 2. La textura de baja resolución (16 MB) usa cerca de un 30 % del ancho.
- **La pasada de capas carga memoria que no necesita:** cada vuelta empieza cargando el rectángulo que ocupan sus capas en la página (`rpOffLoad`) y después limpia cada capa. Las celdas de las capas suman unos 9,5 millones de píxeles por cuadro (3,7 pantallas) y solo 3,4 millones tienen algo.
- **Lo transparente que queda es poco:** solo el 7 a 9 % de los píxeles con algo tienen un alfa de 2/255 o menos (15 a 20 %, de 8/255 o menos).
- **Cortes rectos** en el desenfoque de algunas capas: coinciden con el recorte a la pantalla. La verificación del cuadro aprobó 81 de 81, así que no se ven como error, aunque desde la captura sola no se puede confirmar del todo.

Lo que se hace con esto está en "Después de la octava prueba: arreglos y menos fragmentos" y "Novena prueba de rendimiento" (`docs/tecnologia.md`).
