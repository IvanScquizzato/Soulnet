# Décima prueba: lo que se transforma en el Fondo, a baja resolución

> Parte del informe de las pruebas de rendimiento de la app mobile. El índice, con todas las pruebas, está en `docs/spike-mobile-skia.md`. El código y los resultados crudos están en la rama `spike/mobile-skia`.

17 de diciembre de 2026, Moto g84 (Adreno 619, Vulkan 1.1), por depuración inalámbrica. Son las fases `p10` y `p10causa` de `tools/t3/run3.mjs`. Los resultados están en `apps/mobile/results/t10/` de la rama `spike/mobile-skia`: las tablas completas en `resumen-10.md`, el registro por cuadro de cada corrida en `<corrida>.scroll.csv` y `<corrida>.fling.csv`, y las imágenes de la verificación en `imagenes/` e `imagenes-ruido/`.
- **Condiciones:** con el cargador puesto y la batería al 100 % en todas las corridas, de 36,3 a 37,3 °C.
- **Cómo se corrió:** la verificación, el paso 2, el 2b y el 3. Como ninguno de los dos aprobó, también el paso 1. Los barridos no se corrieron, porque no aprobó. Las capturas con Snapdragon Profiler no se hicieron (son a mano).
- **Corridas que no valen:** ninguna. Como pide el documento, las corridas con posts vacíos no se repiten: cuentan.

Nombres de esta sección:
- **base:** el renderer propio con `vhue`, `vlow`, `vcardc`, `vsmall`, `vlaymesh` y `vwarm`, con los arreglos 1 y 3, a resolución completa.
- **Las partes:** `vlowm` (lo que se transforma en el Fondo, a baja resolución), `vsclear` (el desenfoque en vivo limpia su textura entera) y `vscr` (lo que queda entero fuera de la pantalla no se procesa).
- **La elegida:** la base con `vlowm` y `vscr`, la mejor de los pasos 2 y 2b.
- **Perdidos:** cuadros perdidos en la pantalla, medidos con SurfaceFlinger, en los 30 s de arrastres. **Posts vacíos:** los que entran en pantalla sin nada armado, en esos mismos 30 s (entre paréntesis, los de los lanzamientos, que no cuentan para el criterio).

## En pocas palabras
- **No aprueba, por los posts vacíos.** Con la elegida, los cuadros perdidos quedan muy por debajo del 5 % en las tres feeds: 0,6 % en Toda extrema, 0,8 % en Varios y 0,2 % en Mezclada. Pero Toda extrema tiene 4 posts vacíos (mediana de 3), y el límite es 2. Mezclada tiene 2, justo en el límite.
- **`vlowm` resuelve los cuadros perdidos.** En Toda extrema, la GPU de los cuadros en los que el Fondo se transforma baja de 15,4 a 11,9 ms, y la pasada principal de 11,2 a 6,8. Los cuadros perdidos bajan de 4,6 a 0,7 %, y en Varios de 7,9 a 1,2 %. Transformar el Fondo pasa a costar casi lo mismo que no transformarlo (11,9 contra 11,2 ms).
- **`vsclear` empeora:** la pasada de desenfoque sube de 0,47 a 0,66 ms y se pierden más cuadros (2,3 % en Toda extrema). No se queda.
- **`vscr` baja la CPU:** el trabajo del hilo de render baja 0,4 ms en Toda extrema y 0,3 en Varios, sin subir la GPU. Un tercio de los elementos de los posts queda entero fuera de la pantalla en Toda extrema, y un quinto en Varios. Se queda.
- **La causa (paso 1):** con `vlowm`, la transformación ya no hace perder cuadros: con y sin ella se pierde lo mismo (0,6 %). Lo que queda, menos de un punto, viene de la carga de posts nuevos: sin carga se pierde 0,3 %, y con una carga falsa del mismo tamaño, 1,2 %. Esos cuadros no se pierden por la GPU ni por la CPU del hilo de render. Pausar la carga mientras el Fondo se transforma no mejora nada.
- **Los posts vacíos vienen del tope del atlas.** Con los 48 MB de siempre no entran los posts de Toda extrema: el armado suelta posts y los vuelve a armar, y una mejora en curso no deja empezar a tiempo el borrador del post que viene. Con 256 MB no hubo ningún post vacío en Toda extrema, Varios ni Mezclada (9 corridas), con los cuadros perdidos entre 0,2 y 1,3 %. A cambio, la memoria de la GPU sube a unos 500 MB en Toda extrema y en Varios, y se suben 10 a 13 MB/s.
- **A 120 Hz:** los Ejemplos a 117 fps (1,2 % perdidos) y Mezclada a 102 (3,7 %). Toda extrema y Varios no entran (37 y 39 % perdidos), como se esperaba.

## Verificación

| Comparación | Criterio | Aprueba | Peor caso |
|---|---|---|---|
| La cuenta del shader de vértices contra `animOut()` | el de siempre | sí (600 casos) | diferencia máxima 1,3e-4 |
| La base contra Skia: en Mezclada, Toda extrema y Varios, al 10, 45 y 80 % del scroll y en 5 momentos de una transformación (25, 50 y 75 %, con un post entrando por abajo y otro saliendo por arriba) | criterio de los bordes, y lo desenfocado con la media | 24 de 24 | 0 píxeles con más de 8 niveles fuera de lo desenfocado; media en lo desenfocado, 1,25 niveles |
| `vlowm`, `vsclear` y `vscr` contra Skia, en los 3 lugares del scroll de las 3 feeds | el mismo | 27 de 27 | el mismo |
| `vlowm` contra la base, en la transformación | media en lo desenfocado, 2 niveles como mucho | 9 de 9 | 0,37 niveles (Toda extrema y Varios) |
| `vsclear` y `vscr` contra la base, píxel a píxel, en los 8 lugares de las 3 feeds | ningún píxel distinto | **no, estricto**; sí con el ruido de la captura | `vsclear`, 15 píxeles de 1 nivel (Varios, 80 %); `vscr`, lo mismo |

`vsclear` y `vscr` no pasan el criterio estricto, pero lo que cambia es ruido de la captura, no de las opciones:
- **La base contra sí misma:** tres capturas de la misma base, sin ninguna opción, en los mismos 24 lugares, ya difieren entre sí hasta en 40 píxeles de 1 nivel (Varios, 80 %), todos en la fila de arriba de la pantalla.
- **Las dos opciones entre sí:** en los lugares donde difieren de la base, `vsclear` y `vscr` dan la misma imagen entre sí. La que difiere es la captura de la base.

Se juzgaron con ese ruido (1 nivel como mucho y no más de 40 píxeles) y la prueba siguió (ver "Lo que se hizo distinto del documento").

## 2. Los dos cambios (30 s con lanzamientos, 3 corridas intercaladas)

Mediana de 3. GPU en ms por cuadro. "Con transf." y "sin transf." son los cuadros en los que el Fondo se transforma o no, según el registro por cuadro.

| Feed | Combinación | Perdidos (las 3) | Posts vacíos (las 3) | GPU media | GPU con transf. / sin transf. | Principal | Capas | Baja | Suave | Perdidos con transf. / sin |
|---|---|---|---|---|---|---|---|---|---|---|
| Toda extrema | base | 4,6 % (6,1, 4,4, 4,6) | 4 (3, 4, 4) | 13,48 | 15,43 / 10,94 | 9,36 | 3,25 | 0,39 | 0,44 | 7,5 % / 0,5 % |
| Toda extrema | `vlowm` | 0,7 % (0,4, 0,7, 1,3) | 4 (2, 4, 4) | 11,58 | 11,86 / 11,24 | 6,94 | 3,37 | 0,76 | 0,47 | 0,8 % / 0,3 % |
| Toda extrema | `vlowm` + `vsclear` | 2,3 % (2,3, 2,4, 0,6) | 4 (5, 4, 3) | 11,82 | 12,26 / 11,24 | 6,95 | 3,38 | 0,76 | 0,66 | 2,9 % / 1,6 % |
| Varios | base | 7,9 % (9,5, 7,9, 7,5) | 0 (0, 0, 0) | 14,49 | 15,96 / 10,96 | 10,32 | 3,30 | 0,27 | 0,55 | 10,2 % / 1,6 % |
| Varios | `vlowm` | 1,2 % (1,4, 0,8, 1,2) | 1 (2, 1, 1) | 11,78 | 12,02 / 11,19 | 6,97 | 3,39 | 0,79 | 0,57 | 1,0 % / 0,4 % |
| Varios | `vlowm` + `vsclear` | 1,8 % (2,8, 1,8, 0,8) | 3 (4, 1, 3) | 11,89 | 12,23 / 11,04 | 6,90 | 3,34 | 0,79 | 0,81 | 1,1 % / 0,4 % |
| Mezclada | base | 0,4 % (0,4, 0,1, 0,4) | 1 (1, 1, 3) | 9,13 | 10,10 / 7,58 | 7,51 | 0,97 | 0,13 | 0,33 | 0,4 % / 0,1 % |
| Mezclada | `vlowm` | 0,3 % (0,2, 0,3, 0,3) | 2 (1, 3, 2) | 9,21 | 10,02 / 7,91 | 7,25 | 1,07 | 0,35 | 0,34 | 0,4 % / 0,1 % |
| Mezclada | `vlowm` + `vsclear` | 0,2 % (0,2, 0,4, 0,2) | 2 (2, 2, 1) | 9,25 | 10,20 / 7,72 | 6,97 | 1,03 | 0,33 | 0,70 | 0,3 % / 0,1 % |

- **La mejor del paso 2 es `vlowm`.** Ninguna aprueba: en Toda extrema, las tres tienen 4 posts vacíos de mediana.
- **La pasada de capas, el control, casi no cambia** (de 3,25 a 3,37 ms en Toda extrema). Lo que cambia es la principal: la frecuencia de la GPU no cambió.
- **En la base, los cuadros perdidos están en la transformación:** en Toda extrema se pierde el 7,5 % de los cuadros con transformación y el 0,5 % de los demás. Con `vlowm`, 0,8 y 0,3 %.
- **El Fondo, desglosado** (pantallas desenfocadas por cuadro, Toda extrema): en la base, 6,3 en total, 2,7 a baja resolución y 3,1 en vivo, que son las que se transforman. Con `vlowm`, las 6,4 van a baja resolución: lo que se transforma (3,4) también. En Mezclada, con `vlowm`, hay 0,2 tramos por cuadro que necesitan más de ¼ de resolución por el desenfoque más fino, y 0,04 por cuadro en los que no convenía juntar las figuras; en Toda extrema y Varios, ninguno.
- **`vsclear`** limpia las tres texturas del desenfoque en vivo enteras (2048 × 1024) en lugar de la parte que usa. La GPU de esa pasada sube 0,2 a 0,4 ms: limpiar y guardar la textura entera cuesta más que lo que ahorra no traer el resto de cada mosaico. Además, los cuadros de más que pierde no son de la GPU: el hilo de render queda frenado sin trabajar ni esperar a la GPU ("sin núcleo", 43 de 99 en Toda extrema).

### 2b. Lo que queda fuera de la pantalla

| Feed | Combinación | Perdidos (las 3) | Posts vacíos (las 3) | GPU media | Trabajo del hilo de render | Elementos de los posts por cuadro (enteros afuera) |
|---|---|---|---|---|---|---|
| Toda extrema | `vlowm` | 0,7 % (0,7, 1,1, 0,3) | 5 (5, 4, 5) | 11,60 | 4,46 ms | 213 (69) |
| Toda extrema | `vlowm` + `vscr` | 0,6 % (0,7, 0,6, 0,6) | 4 (4, 4, 3) | 11,53 | 4,02 ms | 212 (68) |
| Varios | `vlowm` | 0,7 % (0,5, 0,7, 0,9) | 1 (1, 1, 2) | 11,81 | 5,31 ms | 341 (72) |
| Varios | `vlowm` + `vscr` | 0,8 % (0,6, 0,8, 1,1) | 0 (0, 1, 0) | 11,67 | 5,00 ms | 343 (73) |
| Mezclada | `vlowm` | 0,4 % (0,2, 0,5, 0,4) | 2 (2, 4, 2) | 9,21 | 1,97 ms | 80 (24) |
| Mezclada | `vlowm` + `vscr` | 0,2 % (0,2, 0,3, 0,2) | 2 (1, 4, 2) | 9,11 | 1,91 ms | 81 (24) |

- **`vscr` se queda:** baja el trabajo del hilo de render en las tres feeds, y la GPU no sube más que la diferencia entre las corridas.
- **Las figuras del Fondo:** ninguna queda entera fuera de la pantalla (el Fondo ocupa la pantalla).
- **No aprueba:** Toda extrema sigue con 4 posts vacíos.

## 3. La elegida: los Ejemplos a 60 Hz y las cuatro feeds a 120 Hz (30 s)

| Feed | Hz | fps | Perdidos | Posts vacíos | GPU media / p95 | Principal / capas | Trabajo del hilo |
|---|---|---|---|---|---|---|---|
| Ejemplos | 60 | 59,5 | 0,9 % | 0 (1) | 8,72 / 9,32 | 7,97 / 0 | 2,53 ms |
| Ejemplos | 120 | 117,0 | 1,2 % | 0 (0) | 5,45 / 6,03 | 4,95 / 0 | 1,32 ms |
| Mezclada | 120 | 102,3 | 3,7 % | 2 (0) | 6,11 / 7,98 | 4,95 / 0,59 | 2,13 ms |
| Toda extrema | 120 | 75,8 | 36,8 % | 4 (0) | 11,00 / 12,70 | 6,49 / 3,25 | 4,38 ms |
| Varios | 120 | 72,9 | 39,2 % | 1 (15) | 11,55 / 12,49 | 6,67 / 3,40 | 5,90 ms |

A 120 Hz, la GPU de Toda extrema y Varios no entra en los 8,3 ms de un cuadro: casi todos sus cuadros perdidos son de la GPU. En Mezclada, de los 82 cuadros perdidos del registro, 18 pasan los 8,3 ms de GPU; los demás no son ni de la GPU ni de la CPU del hilo de render.

## En qué etapa se va el tiempo

Medias del registro por cuadro, en ms, mediana de las 3 corridas.

| Feed | Combinación | GPU con transf.: total (subida, suave, baja, capas, principal) | Sin transf.: total (principal) | Cuadros con transf. perdidos / no perdidos | CPU del hilo: nodos, grabar, enviar, presentar | CPU real |
|---|---|---|---|---|---|---|
| Toda extrema | base | 15,43 (0,06, 0,77, 0,12, 3,24, 11,23) | 10,94 (6,92) | 16,64 / 15,33 | 2,77, 1,08, 0,15, 2,58 | 4,45 |
| Toda extrema | `vlowm` | 11,86 (0,06, 0,81, 0,79, 3,36, 6,84) | 11,24 (7,09) | 13,26 / 11,86 | 3,06, 1,16, 0,17, 0,86 | 4,74 |
| Toda extrema | la elegida | 11,91 (0,06, 0,81, 0,80, 3,40, 6,83) | 11,02 (6,86) | 12,09 / 11,90 | 2,75, 1,07, 0,17, 0,80 | 4,33 |
| Varios | base | 15,96 (0,07, 0,78, 0,08, 3,24, 11,80) | 10,96 (6,76) | 16,20 / 15,93 | 3,53, 1,37, 0,15, 3,13 | 5,46 |
| Varios | la elegida | 11,83 (0,07, 0,81, 0,83, 3,35, 6,77) | 11,28 (6,94) | 11,80 / 11,83 | 3,52, 1,29, 0,15, 0,79 | 5,25 |
| Mezclada | base | 10,10 (0,19, 0,53, 0,05, 0,89, 8,43) | 7,58 (6,03) | 9,77 / 10,11 | 1,18, 0,69, 0,17, 0,62 | 2,66 |
| Mezclada | la elegida | 9,88 (0,21, 0,55, 0,38, 1,00, 7,73) | 7,86 (6,19) | 9,56 / 9,88 | 1,07, 0,67, 0,17, 0,61 | 2,44 |

- **En la base, la principal es la que paga la transformación:** en Toda extrema, 11,2 ms con transformación contra 6,9 sin ella. Con `vlowm`, la principal queda igual con y sin transformación, y la pasada a baja resolución suma 0,7 ms.
- **Presentar baja de 2,6 a 0,8 ms con `vlowm`:** en la base, el hilo de render esperaba ahí un búfer libre, porque la GPU no llegaba.
- **Los perdidos de la base son de la GPU:** con transformación, los cuadros perdidos tienen 16,6 ms de GPU, en el límite del presupuesto. Con la elegida, la GPU de los perdidos es casi la misma que la de los demás (12,1 contra 11,9 ms): ya no es la GPU.

## Por qué se pierden los cuadros

El motivo de cada cuadro perdido se calcula con el registro por cuadro, sumando las 3 corridas del scroll:
- **GPU:** ese cuadro o el anterior pasó los 16,7 ms, o el hilo esperó a la GPU más de un cuarto del cuadro.
- **CPU:** el hilo trabajó más de ¾ del cuadro en tiempo de CPU.
- **Sin núcleo:** el tiempo de reloj del trabajo, sin las esperas, pasa al de CPU en más de 0,3 cuadros.
- **Pantalla:** nada de lo anterior.

Cuándo se mostró cada cuadro sale de `VK_GOOGLE_display_timing`, que el Moto g84 informa.

| Feed | Combinación | GPU | CPU | Sin núcleo | Pantalla |
|---|---|---|---|---|---|
| Toda extrema | base | 118 | 1 | 88 | 66 |
| Toda extrema | `vlowm` (6 corridas: pasos 2 y 2b) | 9 | 0 | 3 | 58 |
| Toda extrema | `vlowm` + `vsclear` | 6 | 0 | 43 | 50 |
| Toda extrema | la elegida | 2 | 0 | 3 | 26 |
| Varios | base | 153 | 3 | 158 | 129 |
| Varios | la elegida | 0 | 3 | 3 | 40 |
| Mezclada | base | 0 | 0 | 1 | 16 |
| Mezclada | la elegida | 0 | 0 | 1 | 12 |

Tabla cruzada de Toda extrema, base, 3 corridas:
- **Con transformación:** con armado en curso y dos posts en pantalla, se perdió el 8,2 % de los cuadros sin subida (144 de 1609) y el 8,0 % con subida (109 de 1259).
- **Sin transformación:** de 0,4 a 1,6 %.

La subida no cambia nada; la transformación sí. Con `vlowm` (6 corridas), las mismas celdas bajan a 0,9 y 0,6 %. El armado está en curso en casi todos los cuadros de las tres feeds, así que esa columna no separa nada.

## 1. Cuál es la causa (Toda extrema, la elegida, 30 s)

Las seis corridas van con el mismo tope del atlas, 256 MB. Con 3 posts armados de cada lado, ningún tope deja a C sin carga (ver "Lo que se hizo distinto del documento"). Por eso C, D y E arman 1 post de cada lado: con 256 MB, ninguno de sus cuadros sube ni arma nada. C, D y E van y vuelven entre 3000 y 4450 dp de scroll.

| Corrida | Perdidos (las 3) | Con transf. / sin | GPU media (con transf. / sin) | Cuadros con subida | MB/s subidos (en la transformación) | Trabajo del hilo | Posts vacíos | Motivos (las 3) |
|---|---|---|---|---|---|---|---|---|
| A: con carga, con transformación | 0,6 % (1,3, 0,6, 0,5) | 0,8 % / 0,5 % | 11,66 (12,09 / 11,05) | 31,5 % | 13,2 (52 %) | 4,76 ms | 0 | GPU 2, sin núcleo 3, pantalla 42 |
| B: con carga, sin transformación (`nomorph`) | 0,6 % (0,9, 0,6, 0,4) | — | 11,29 | 33,2 % | 14,2 | 4,51 ms | 0 | pantalla 37 |
| C: sin carga, con transformación | 0,3 % (0,3, 0,2, 0,3) | 0,3 % / 0 % | 12,19 (12,66 / 11,18) | 0 % | 0 | 4,32 ms | 0 | pantalla 13 |
| D: sin carga, sin transformación | 0,4 % (0,4, 0,4, 0,3) | — | 11,91 | 0 % | 0 | 4,22 ms | 0 | pantalla 18 |
| E: C con carga falsa (`upfake`) | 1,2 % (1,2, 1,2, 0,9) | 1,2 % / 0,7 % | 12,40 (12,92 / 11,28) | 27,1 % | 13,3 (67 %) | 5,03 ms | 0 | sin núcleo 4, pantalla 56 |
| F: A con la carga en pausa (`upwait`) | 0,8 % (0,3, 1,7, 0,8) | 0,3 % / 0,4 % | 11,44 (11,77 / 10,98) | 12,9 % | 8,9 (1 %) | 4,61 ms | 0 | sin núcleo 8, pantalla 35 |

En B y D, "con transformación" marca los cuadros en los que el Fondo se transformaría: con `nomorph` se dibuja el de un solo post.

- **La transformación ya no hace perder cuadros.** A y B pierden lo mismo (0,6 %), y C y D también (0,3 y 0,4 %). En la GPU suma 0,3 a 0,4 ms (A contra B, C contra D).
- **La carga suma un poco menos de un punto.** C pierde 0,3 %; E, que es C con una carga falsa de 13,2 MB/s (la de A), pierde 1,2 %. A, con la carga real, 0,6 %. La GPU de E sube apenas 0,2 ms, y el trabajo del hilo de render 0,7 ms. Lo que se pierde de más no es de la GPU ni de la CPU del hilo de render: es "pantalla", el cuadro estaba listo a tiempo y se mostró tarde.
- **Pausar la carga en la transformación no sirve.** F sube en la transformación el 1 % de lo que sube, contra el 52 % de A, y pierde 0,8 % contra 0,6 %. El efecto de la carga no depende de cuándo cae.
- **Parado a mitad de camino** (10 s en cada lugar, sin deslizar ni cargar), en los dos lugares donde más se perdía:
  - **Cuadros perdidos:** ninguno, en ningún momento de la transformación, con ella ni sin ella.
  - **La transformación, en el mismo lugar:** suma de −0,4 a +0,9 ms de GPU (+0,3 de media), contra los 5,5 ms de la captura con Trace de la novena.
  - **Quieto, la GPU tarda más que deslizando** (12,5 a 13,8 ms). Las capas, que no cambian, también suben (3,5 a 4,7 ms contra 3,4): la GPU baja la frecuencia cuando la app está quieta.

Tabla cruzada de A (3 corridas): con la elegida, lo que más pierde es sin transformación ni subida, con el armado en curso y un solo post en pantalla, el 2,5 % (15 de 582). Con transformación, 0,7 a 1,2 %.

## Los posts vacíos

En el scroll de los pasos 2 y 2b (todas las combinaciones juntas), hubo 58 posts vacíos en Toda extrema (15 corridas), 17 en Varios y 31 en Mezclada. Del detalle de cada uno (cuándo entró, cuándo empezó a armarse, cuánto tardó su borrador y qué se estaba armando):

| | Toda extrema | Varios | Mezclada |
|---|---|---|---|
| Posts vacíos | 58 | 17 | 31 |
| En los primeros 2 s | 12 | 0 | 9 |
| Después: empezó a armarse antes de entrar, pero tarde (mediana: cuánto antes) | 23 (157 ms) | 10 (154 ms) | 7 (40 ms) |
| Después: empezó después de entrar, detrás de una mejora (otro post pasando a resolución completa) | 19 | 4 | 10 |
| Después: empezó después de entrar, detrás de otro borrador | 3 | 3 | 5 |
| Sin dato de cuándo empezó | 1 | 0 | 0 |
| Su borrador tardó (mediana / p90) | 172 / 248 ms | 181 / 273 ms | 40 / 89 ms |
| Estuvo vacío (mediana / p90) | 204 / 417 ms | 202 / 622 ms | 84 / 150 ms |

- **Con 48 MB de tope, los posts de Toda extrema no entran.** El armado los suelta y los vuelve a armar, en general reducidos, e intenta mejorarlos cuando entran en pantalla. Una mejora no se interrumpe: el borrador del post que viene espera detrás (19 de 58).
- **También los suelta y los vuelve a armar en el tramo de ida y vuelta del paso 1:** con 3 posts de cada lado, en cada pasada.
- **Con 256 MB, ninguno.** En el paso 1, A (Toda extrema como siempre, con 256 MB) no tuvo ningún post vacío en las 3 corridas, ni en el scroll ni en los lanzamientos.
- **Lo mismo en las otras feeds**, con 3 corridas aparte de Mezclada y de Varios con 256 MB (no son del documento):

| Feed, 256 MB | Perdidos (las 3) | Posts vacíos | GPU media | MB/s subidos | Memoria de la GPU | Memoria de la app (PSS) |
|---|---|---|---|---|---|---|
| Toda extrema (A del paso 1) | 0,6 % (1,3, 0,6, 0,5) | 0 (0) | 11,66 | 13,2 | 498–510 MB | 547–563 MB |
| Varios | 1,2 % (1,1, 1,3, 1,2) | 0 (10–14) | 11,62 | 12,6 | 490 MB | 525–559 MB |
| Mezclada | 0,2 % (0,4, 0,2, 0,2) | 0 (0) | 8,97 | 10,2 | 349 MB | 434–469 MB |

Con 48 MB, en el paso 2b, la memoria de la app en Toda extrema era de 421 a 475 MB. Con 256 MB se arma y se sube mucho más (13 MB/s contra 4,5), porque casi todo queda a resolución completa, y aun así los cuadros perdidos no suben.

## Lo que se hizo distinto del documento
- **La verificación de `vsclear` y `vscr`, con el ruido de la captura:** el documento pide ningún píxel distinto. Difieren de la base en 1 a 15 píxeles de 1 nivel, pero dos capturas de la misma base ya difieren en hasta 40. Se juzgaron con ese ruido y la prueba siguió.
- **Una corrida de calentamiento por feed, antes del paso 2**, con las tres partes y sin contar. Así los programas nuevos de la GPU quedan en la caché de `vwarm` y no se crean en medio de una corrida. Ninguna corrida medida creó programas nuevos.
- **El paso 1 con 256 MB y, en C, D y E, 1 post armado de cada lado (`near1`).** El documento pide "el tope que haga falta para que entren los 3 posts". Con 3 posts de cada lado, ningún tope deja a C sin carga:
  - **Con 160 y 256 MB:** en cada pasada del tramo se suelta el post 0 o el 8 y se arma el otro.
  - **Con 384 MB:** carga todo el tiempo.

  Con 1 de cada lado y 256 MB, C, D y E no suben ni arman nada (0 a 0,1 % de los cuadros). A y B van con 256 MB y 3 de cada lado, como siempre. Por eso A tiene 0 posts vacíos, contra 4 en el paso 2b con 48 MB.
- **`upfake`** vuelve a armar, uno tras otro, los posts que se ven en el tramo, en un atlas aparte cuyas páginas no usa ningún programa. Se suben como siempre y se sueltan al terminar, al ritmo de A: llegó a 13,2 MB/s, lo pedido.
- **`upwait`** retiene lo que manda el armado mientras el Fondo se transforma y lo manda al terminar, en el mismo orden. Entre caja y caja, el armado espera. Lo de un post que va a entrar en pantalla (el siguiente o el anterior a los que se ven) va enseguida, con lo retenido antes.
- **Parado:** los dos lugares se ubican con la transición más cerca del medio de cada tramo (3250 y 4125 dp). En el segundo, el 0 % cae en la transformación anterior, que todavía no terminó.
- **Las corridas aparte de Mezclada y Varios con 256 MB** no son del documento: se sumaron para saber si un tope más grande resuelve los posts vacíos en todas las feeds.
- **Las capturas con Snapdragon Profiler no se hicieron.** Son a mano y no se pidieron en esta tanda. Con el registro por cuadro y la feed quieta del paso 1 se ve lo mismo que iban a mostrar: la principal baja de 11,2 a 6,8 ms en la transformación.
- **Los lanzamientos de C y D** tienen 15 a 17 posts vacíos: con 1 post armado de cada lado, al salir del tramo no hay nada armado. No se usan.

## Cómo leerlo, fila por fila
- **Perdidos:** la mediana de las 3 corridas. Entre paréntesis, las 3. Menos del 5 % equivale a más de 57 fps.
- **GPU con transf. / sin:** la media de la GPU en los cuadros en los que el Fondo se transforma y en los demás, del registro por cuadro (las consultas de tiempo de Vulkan, anotadas en el cuadro al que corresponden).
- **Trabajo del hilo de render:** nodos, grabar y enviar, en tiempo de reloj. La CPU real es el tiempo de CPU del hilo (`CLOCK_THREAD_CPUTIME_ID`).
- **Una diferencia de GPU menor que la que hay entre las 3 corridas de la base cuenta como ninguna:** 0,1 ms en Toda extrema.

## Recomendación (décima prueba)
- **Adoptar `vlowm` y `vscr`; descartar `vsclear`.** Con `vlowm`, la GPU entra con margen en 60 Hz en todas las feeds (11,5 a 12 ms en Toda extrema y en Varios, con el p95 en 13), y los cuadros perdidos quedan por debajo del 1,5 %.
- **El renderer propio cumple a 60 Hz en lo que toca al cuadro.** Lo que falta para aprobar no es el cuadro, son los posts vacíos, y dependen del tope del atlas. Con 256 MB no hubo ninguno en las tres feeds, y los cuadros perdidos siguieron entre 0,2 y 1,3 %. Si el modo Claude acepta ese tope (unos 500 MB de memoria de la GPU en las feeds pesadas), el renderer propio cumple el criterio y se puede adoptar.
- **El tope del atlas** sigue "pendiente" en "Render por atlas" (`docs/tecnologia.md`). Esta prueba es el primer dato de cuánto hace falta con el renderer propio. Hay dos alternativas para no subirlo tanto, sin medir:
  - **El armado:** que una mejora se pueda interrumpir cuando un post va a entrar vacío, o que los borradores vayan antes que las mejoras.
  - **Texturas comprimidas** (la parte 10 de "Pintar menos y armar sin tirones").
- **Lo que queda de cuadros perdidos** (menos de un punto) viene de la carga y no es de la GPU ni de la CPU del hilo de render. Pausar la carga en la transformación (`upwait`) no lo mejora.

## Qué falta
- **Decidir el tope del atlas**, o un cambio en el armado que evite los posts vacíos con menos memoria. Lo decide el modo Claude.
- **Las capturas con Snapdragon Profiler** de Toda extrema quieta a mitad de una transformación, con la base, con `vlowm` y con `vlowm` y `vsclear`, si todavía hacen falta.
- **Los barridos** (elementos chicos, grandes y varios en pantalla), que se corren cuando la prueba aprueba.

## Revisión de los datos crudos (17 de diciembre)
La hizo el modo Claude sobre los JSON de `results/t10/` y el código del armado (`App.js` y `src/render/atlas.js`), sin corridas nuevas.
- **Con 48 MB, los posts no estaban a resolución completa.** "A resolución completa" vale para la pantalla (sin `vdyn` ni `vdynfs`), no para el atlas. En Toda extrema salieron reducidos casi todos los armados de cada corrida (de 43 a 55), hasta 0,12 de escala, y ninguno llegó completo. En Mezclada, 88 a 101 de 113 a 125.
- **Los cuadros perdidos se sostienen con los posts completos:** en A del paso 1 (256 MB), Toda extrema pierde 0,6 % con la GPU en 11,66 ms, lo mismo que con 48 MB; Mezclada y Varios con 256 MB, también.
- **Cada post se arma más de una vez.** Con 48 MB, Toda extrema hizo unos 51 armados por corrida para 24 posts que entraron (unos 2 por post), y Mezclada unos 118 para 37 (unos 3). Con 256 MB, menos de uno por post.
- **Con 256 MB también quedan reducidos:** 8 o 9 de los 22 armados de Toda extrema en A. La ventana (3 posts de cada lado, que se sueltan recién a 5) no entra. Lo completo tarda de 3,7 a 4,4 s (mediana).
- **Los posts vacíos de los lanzamientos se contaron con otra cuenta:** la de los posts que esperaron, no la del registro por cuadro que se usa en los arrastres. Con la del registro, Varios con 256 MB tiene de 19 a 23 por corrida, no de 10 a 14.
- **La memoria:** con 48 MB de tope, la GPU ya reserva 160 MB para el atlas (8 páginas de cada clase). Con 256 MB, 321: los arreglos crecen copiándose y no achican.
- **Por qué:** el armado reserva lo completo de toda la ventana, suelta los posts más lejos antes de reducir, puede soltar sin liberar memoria (las páginas se comparten), y la mejora rearma el post entero. El detalle está en "El armado del atlas, revisado" (`docs/tecnologia.md`).

**Lo que se decidió después (17 de diciembre):** se adoptan `vlowm` y `vscr`, y se descarta `vsclear`. El armado se revisa (`arm2`: el borrador y lo completo por separado, bajar a borrador en lugar de soltar, los huecos que se vuelven a usar, la ventana en MB con prioridades, la mejora de a cajas y el destino de los lanzamientos), con un tope de 160 MB reservado al empezar y repartido por clase. Lo mide la undécima prueba, que mide también cuánto cuesta el borrador. Ver "Undécima prueba de rendimiento" en `docs/tecnologia.md`.
