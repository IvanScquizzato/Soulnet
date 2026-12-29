# Quinta prueba: lo que no son tandas

> Parte del informe de las pruebas de rendimiento de la app mobile. El índice, con todas las pruebas, está en `docs/spike-mobile-skia.md`. El código y los resultados crudos están en la rama `spike/mobile-skia`.

11 y 12 de diciembre de 2026, Moto g84, por depuración inalámbrica y con el cargador puesto (a pedido), con la batería siempre al 100 % y la temperatura entre 32,4 y 34,5 °C. Son 32 corridas de 30 s a 60 Hz, más la verificación. La fase es `p5` de `tools/t3/run3.mjs`. Los resultados están en `apps/mobile/results/t5/` de la rama `spike/mobile-skia`, con las tablas completas en `resumen-5.md` y las trazas al lado. Todo corre sobre `inc`, sin el hilo propio (**ui**) y con él (**hilo**). Una corrida (Toda extrema, ui, `noclip`) se cortó porque el celular se desconectó, y se repitió entera.

## En pocas palabras
- **Las llamadas que no son tandas sí son lo grande.** Con todas apagadas, Toda extrema pasa de 47,2 a 59,9 fps sin el hilo propio (0,2 % perdidos), y Varios de 45,3 a 59,9. La CPU del cuadro baja de unos 16 ms a 2, y la GPU de 16 a 11 ms.
- **Lo primero a cambiar son los recortes con forma**: cuestan en la CPU. Sacarlos solos da +8,5 fps sin el hilo propio y +12 con él, y baja la CPU del cuadro de 4 a 8 ms. Pero la llamada de recorte en sí casi no cuesta (0,2–0,3 ms por cuadro): lo caro son las tandas que se dibujan con un recorte con antialias puesto.
- **Lo segundo son las capas**: cuestan en la GPU. Sacarlas baja la GPU 4,2 ms sin el hilo propio (y el p95 de 25,8 a 14,5 ms), porque cada capa dibuja en otra superficie en medio del cuadro (41 veces por cuadro en Toda extrema; sin capas, 5). Solas casi no suben los fps, porque la CPU sigue pasada; juntas con los recortes, sí.
- **Las máscaras, el tono y el desenfoque en vivo quedan como están.** Cada uno cambia 2 fps o menos, y sacar el desenfoque en vivo empeora: la aproximación con cajas del atlas cuesta más en la GPU (+1,5 a +3,3 ms).
- **Con el hilo propio, mandar las otras páginas cuesta 3,5–5,8 ms de CPU por cuadro** (sin él, 0,9–1,1), y el hilo espera unos 6,6 ms por cuadro un búfer libre. Sigue sin convenir.

## Verificación
La cuenta en C++ da lo mismo que `animOut()`: 0 fallos en 600 casos, con una diferencia máxima de 1,3 × 10⁻⁴. El reordenamiento no cambia la imagen.

## 1. Qué hay en cada cuadro
Veces por cuadro · ms de CPU por cuadro, sin las tandas que se dibujan adentro. Los ms por tipo valen solo con el hilo propio: sin él, miden lo que tarda grabar la llamada en el SkPicture, no lo que tarda ejecutarla (salvo el desenfoque en vivo). La baja resolución y los recortes del Fondo no aparecen (0 o casi 0 en estas feeds).

| Corrida | fps (perdidos) | GPU mediana / media | CPU del cuadro | capas | recortes | máscaras | tono | desenfoque en vivo | mandar las otras páginas | otras superficies | llamadas |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Toda extrema, ui | 47,2 (21,3 %) | 14,4 / 16,1 ms | 15,8 ms | 35,9 · 0,06 | 49,4 · 0,08 | 13,5 · 0,02 | 15,7 · 0,03 | 4,9 · 0,40 | 0,5 · 0,87 | 40,8 | 102 |
| Toda extrema, hilo | 37,8 (37,1 %) | 15,1 / 16,6 ms | 18,2 ms | 35,7 · **4,04** | 49,1 · 0,23 | 13,4 · 0,05 | 15,6 · 0,14 | 5,0 · 0,56 | 0,6 · **3,51** | 40,7 | 102 |
| Varios, ui | 45,3 (24,4 %) | 14,0 / 14,5 ms | 16,6 ms | 53,3 · 0,08 | 73,3 · 0,10 | 20,0 · 0,02 | 23,3 · 0,03 | 6,4 · 0,49 | 0,7 · 1,06 | 59,7 | 175 |
| Varios, hilo | 39,9 (33,4 %) | 14,4 / 14,6 ms | 18,3 ms | 53,4 · **3,29** | 73,4 · 0,29 | 20,0 · 0,08 | 23,4 · 0,20 | 6,5 · 0,63 | 0,7 · **5,80** | 59,9 | 175 |
| Mezclada, ui | 59,6 (0,6 %) | 9,6 / 10,6 ms | 4,6 ms | 6,3 · 0,02 | 11,1 · 0,02 | 2,3 · 0,00 | 1,0 · 0,00 | 0,8 · 0,14 | 0,6 · 0,32 | 7,1 | 33 |
| Mezclada, hilo | 58,2 (3,0 %) | 9,3 / 10,5 ms | 5,9 ms | 6,3 · 0,59 | 11,1 · 0,07 | 2,3 · 0,01 | 1,0 · 0,01 | 0,8 · 0,21 | 0,6 · 1,02 | 7,1 | 32 |

Con el hilo propio, los tipos suman unos 8,5 ms de los 18 del cuadro en Toda extrema. Casi todo es de las capas (4 ms) y de mandar las otras páginas (3,5 ms). Los recortes, las máscaras y el tono, contados como llamadas, son casi nada.

## 2. Apagando uno por vez y todos juntos
fps (perdidos) · GPU media · CPU del cuadro, con la diferencia respecto de no apagar nada.

| Apagado | Extrema, ui | Extrema, hilo | Varios, ui | Varios, hilo |
|---|---|---|---|---|
| (nada) | 47,2 (21,3 %) · 16,1 · 15,8 | 37,8 (37,1 %) · 16,6 · 18,2 | 45,3 (24,4 %) · 14,5 · 16,6 | 39,9 (33,4 %) · 14,6 · 18,3 |
| `nolayers` | +1,6 · **−4,2** · −0,9 | +1,7 · **−2,4** · +0,7 | −0,6 · +0,1 · +0,2 | −1,6 · +1,4 · +1,4 |
| `noclip` | **+8,5** · −0,7 · **−4,4** | **+12,0** · −1,1 · **−7,9** | **+8,5** · −1,3 · **−3,6** | **+6,5** · −0,8 · **−6,3** |
| `nomask` | +1,2 · −0,3 · −0,4 | +1,9 · −0,4 · −1,4 | −0,2 · −0,5 · −0,1 | −2,2 · −0,2 · −0,2 |
| `nohue` | +1,8 · −0,1 · −0,6 | +2,1 · −0,4 · −1,2 | +0,3 · −0,4 · −0,2 | −2,6 · 0,0 · −0,1 |
| `nosoft` | −0,2 · +1,5 · 0,0 | +1,2 · +1,2 · −1,6 | −0,1 · +3,3 · −0,1 | −1,1 · +3,0 · −0,5 |
| todos | **59,9 (0,2 %)** · −4,8 · −13,8 | **56,6 (0,5 %)** · −4,9 · −15,2 | **59,9 (0,2 %)** · −3,9 · −14,2 | 48,5 (0,3 %) · −3,2 · −14,4 |

- **`noclip`** baja la CPU del cuadro mucho más que lo que cuestan los recortes como llamadas (0,2 ms con el hilo propio contra 7,9 ms menos). Lo que se ahorra está dentro de las tandas: con un recorte con antialias puesto, Skia no puede juntar las tandas (las llamadas bajan de 102 a 78) y procesa el recorte en cada una. En la GPU casi no cambia nada.
- **`nolayers`** baja la GPU porque las otras superficies pasan de 41 a 5 por cuadro, y en Toda extrema sin el hilo propio el p95 baja de 25,8 a 14,5 ms. En Varios no cambia la media, pero sí el p95. Sola casi no sube los fps, porque la CPU sigue por encima del presupuesto.
- **Todos juntos dan más que la suma**: con los recortes y las capas fuera, la CPU y la GPU entran a la vez en los 16,7 ms.
- En Varios, con todos apagados y el hilo propio, la pantalla cuenta 48,5 fps y el hilo de render 59,7, con el 0,3 % perdidos. Sin el hilo propio, la pantalla también cuenta menos que la app en Varios (52,5 contra 59,9). Puede ser que, con varios posts, la consulta de cada 0,3 s pierda cuadros. Se mira antes de confiar en la pantalla para Varios.

## 3. Trazas (Toda extrema, 60 Hz)
El búfer alcanzó para unos 2,4 s de cada una. `estados.py` las resume por hilo y por sección.
- **Sin el hilo propio:** el hilo de UI pasa 13,2 ms por cuadro en `renderToCanvas` (`sn.render`), y está **trabajando el 93 %** del tiempo: no espera a la GPU. Grabar el cuadro (`sn.vertices+tandas`) lleva 2,6 ms. El RenderThread de Android, el de las vistas, trabaja el 29 % del tiempo.
- **Con el hilo propio:** `sn.cuadro` tarda 22,4 ms de media: trabaja el 66 % y duerme el 29 %. `sn.vertices+tandas` lleva 14,2 ms trabajando (93 %). Además, en cada cuadro `dequeueBuffer` espera 6,6 ms un búfer libre, y lo despierta un hilo binder (el aviso de SurfaceFlinger). `sn.swap` lleva 3,5 ms, y a la GPU (un kworker) se la espera poco. El hilo corre el 82 % del tiempo en los núcleos grandes, a 2135 MHz de media.
- **Los hilos de armado** (`mqt_v_js`) usan del 26 % al 31 % de la CPU cada uno, entre el 47 % y el 71 % del tiempo en los núcleos grandes. Hermes casi no recolecta basura (5 ms).

## Recomendación (quinta prueba)
En la tabla de "Cómo leerlo", los recortes caen en "suma muchos ms con el hilo propio" (aunque esos ms caen dentro de las tandas), y las capas en "apagarlo baja la GPU bastante más que sus ms de CPU". La fila "todos apagados casi no cambia los fps" no se da, así que no hace falta pasar todavía a `SkMesh` ni a OpenGL propio.
1. **Primero, los recortes con forma**: el recorte con shader (`shader`, de la tercera prueba) en lugar de `clipPath` y `clipRRect` con antialias, para que las tandas de adentro se junten y no paguen el recorte cada una. Es lo que más fps da solo (+8,5).
2. **Después, las capas**: opacidad por vértice cuando lo de adentro no se superpone y, si no, el contenedor con lo de adentro en el atlas mientras está quieto. Baja la GPU de 4 a 5 ms, sobre todo en el p95.
3. **Las máscaras, el tono y el desenfoque en vivo quedan como están.**
4. **El hilo propio sigue sin convenir a 60 Hz**: mandar las otras páginas le cuesta 3,5–5,8 ms y espera 6,6 ms por cuadro un búfer libre.
5. Después de los cambios 1 y 2, repetir Toda extrema y Varios con `inc`. Si llegan a 60 fps, volver a correr el barrido para el límite por post.

## Qué falta
- Saber por qué, en Varios, la pantalla cuenta menos cuadros que la app.
- Ver la imagen con los arreglos 1 y 2 contra la web: los interruptores de esta prueba dejan la imagen mal a propósito.
