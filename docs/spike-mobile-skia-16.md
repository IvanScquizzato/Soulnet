# Decimosexta prueba: pintar menos en los posts, a 120 Hz

> Parte del informe de las pruebas de rendimiento de la app mobile. El índice, con todas las pruebas, está en `docs/spike-mobile-skia.md`. El código y los resultados crudos están en la carpeta de trabajo de la rama `spike/mobile-skia`, sin commitear.

26 y 27 de diciembre de 2026, Moto g84 (Adreno 619, Vulkan 1.1), por depuración inalámbrica. Son las fases `p16check` (la verificación), `p16` (las mediciones) y `p16fin` (las dos partes juntas en las otras feeds) de `tools/t3/run3.mjs`. Los resultados están en `apps/mobile/results/t16/`: las tablas en `resumen-16.md` y cada corrida en `t16-*.json` y sus `.csv`.

Las cuatro partes: **`vmesh3`** (mallas con solo los lados que ahorran más de lo que cuestan, con umbral de 250, 1.000 o 4.000 píxeles), **`vnucleo`** (una malla interior opaca que descarta lo tapado), **`vfondoc`** (el Fondo recortado en la CPU debajo de la tarjeta) y **`vdesv`** (el desvanecido del post entero).

## En pocas palabras
- **Queda `vfondoc`.** Baja la GPU en los 4 pares de las dos feeds: 0,14 ms quieta en Toda extrema y 0,10 al bajar en Varios.
- **`vmesh3` a 250 baja siempre, pero no llega a los 0,1 ms** que pide la regla (0,04 quieta y 0,08 al bajar). Con 1.000 y 4.000 casi no cambia nada.
- **`vnucleo` no queda.** Con un post en el centro descarta un 19 % de los fragmentos en Toda extrema y un 9 % en Varios, y aun así la GPU sube.
- **`vdesv` no queda.** Sube la GPU 0,2 a 0,3 ms, suma alrededor de 1 ms de CPU y pierde más cuadros en los 8 pares.
- **`vmesh3` a 250 y `vfondoc` juntas** son lo mejor: Toda extrema baja 0,22 ms quieta y 0,12 al bajar; Varios, 0,13 y 0,15.
- **120 Hz sigue lejos.** Toda extrema pasa de 9,65 a 9,49 ms al bajar y pierde el 26,6 % de los cuadros. La media tendría que quedar cerca de 7. Todo junto baja menos de 0,3 ms: según la regla de la prueba, recortar ya no rinde.

## 0. Verificación: aprueban las cuatro
En 8 lugares de Toda extrema, Varios, Mezclada y `capas`, con el tiempo quieto (32 capturas por opción). El límite es el 0,1 % de los píxeles (unos 2.590) con más de 1 nivel de diferencia, 10 con más de 3 y ninguna recta.

| Opción | Píxeles con más de 1 nivel, peor lugar | Con más de 3 | ¿Cumple? |
|---|---|---|---|
| Control (dos capturas de la base) | 0 | 0 | |
| `vmesh3` a 250 / 1.000 / 4.000 | 122 / 184 / 222 | 1 / 2 / 2 | sí |
| `vnucleo` | 1 | 1 | sí |
| `vfondoc` | 1 | 1 | sí |
| Las tres juntas (`vmesh3` a 1.000) | 194 | 3 | sí |
| Las dos adoptadas (`vmesh3` a 250 y `vfondoc`), verificadas después de encenderlas | 125 | 2 | sí |

- **`vdesv`,** contra el post armado en una capa: como mucho el 0,001 % de los píxeles con más de 3 niveles (el límite es 0,5 %). Las celdas donde se pisan dos posts, aparte: 32.768 píxeles, 5.860 con más de 3 niveles.
- **`vdesv` no actúa donde el Fondo no va entero a baja resolución:** en 6 de los 8 lugares de Mezclada y en los 8 de `capas`. Ahí la imagen es la de hoy.
- **`vfondoc` no recortó nada en los 8 lugares de Mezclada.** En Toda extrema y en Varios recortó en 3 de los 8, y en `capas`, en 4.
- **Las mallas,** en 22.170 cajas (las feeds y 120 posts al azar): la de menos lados contiene a la de hoy, la interior cae entera sobre píxeles opacos y C++ da lo mismo que JavaScript.
- **El Fondo debajo de la tarjeta ahora se recorta de verdad:** en todos los cuadros de Toda extrema con un post en el centro, 0,54 pantallas por cuadro. Es el error que se había escapado.

## 1 a 4. Cuánto baja la GPU
GPU media por cuadro, en ms: la mediana de las diferencias de 4 pares, y entre paréntesis en cuántos baja. Negativo es mejor.

| Paso | Feed | Parte | Contra | Quieta | Con un post en el centro | Entre dos | Bajando | Perdidos al bajar |
|---|---|---|---|---|---|---|---|---|
| 1 | Toda extrema | `vmesh3` a 250 | base | −0,035 (4) | −0,036 | −0,035 | −0,075 (4) | 27,4 → 26,8 % |
| 1 | Toda extrema | `vmesh3` a 1.000 | base | −0,017 (3) | −0,024 | −0,010 | −0,001 (2) | 27,2 → 27,2 % |
| 1 | Toda extrema | `vmesh3` a 4.000 | base | −0,005 (3) | −0,011 | +0,005 | −0,005 (2) | 27,9 → 27,8 % |
| 2 | Toda extrema | `vnucleo` | base | +0,071 (0) | +0,159 | −0,001 | +0,158 (0) | 27,3 → 28,5 % |
| 2 | Varios | `vnucleo` | base | +0,686 (0) | +1,369 | +0,013 | +0,641 (0) | 28,4 → 32,1 % |
| 2 | Toda extrema | `vfondoc` | base | **−0,135 (4)** | −0,314 | +0,041 | −0,086 (4) | 27,4 → 26,7 % |
| 2 | Varios | `vfondoc` | base | −0,081 (4) | −0,148 | −0,017 | **−0,101 (4)** | 28,8 → 28,2 % |
| 3 | Toda extrema | `vmesh3` a 250 + `vfondoc` | base | **−0,218 (4)** | −0,402 | −0,034 | **−0,122 (4)** | 27,5 → 26,6 % |
| 3 | Varios | `vmesh3` a 250 + `vfondoc` | base | **−0,132 (4)** | −0,199 | −0,059 | **−0,147 (4)** | 28,6 → 27,7 % |
| 4 | Toda extrema | lo del paso 3 + `vdesv` | paso 3 | +0,223 (0) | +0,073 | +0,362 | +0,270 (0) | 26,7 → 29,6 % |
| 4 | Varios | lo del paso 3 + `vdesv` | paso 3 | +0,274 (0) | +0,200 | +0,345 | +0,272 (0) | 28,1 → 30,5 % |

La base tarda de 8,6 a 8,7 ms quieta y de 9,6 a 9,75 al bajar, en las dos feeds.

## Lo que se pinta
De corridas aparte, porque contar los fragmentos cambia los tiempos. Son de la pasada principal, por cuadro.

| Feed y lugar | Variante | Fragmentos (M) | Vértices | Pedazos |
|---|---|---|---|---|
| Toda extrema, con un post en el centro | base | 19,64 | 3.884 | 729 |
| | `vmesh3` a 250 / 1.000 / 4.000 | 19,60 / 19,64 / 19,79 | 3.357 / 3.198 / 3.112 | 730 / 733 / 739 |
| | `vnucleo` (27 mallas interiores) | 15,85 | 3.885 | 729 |
| | `vfondoc` | 18,26 | 3.884 | 729 |
| Toda extrema, entre dos | base | 19,27 | 4.742 | 889 |
| | paso 3 | 19,23 | 4.105 | 893 |
| | paso 3 + `vdesv` (repinta 0,91 pantallas) | 20,31 | 4.096 | 891 |
| Varios, con un post en el centro | base | 16,59 | 6.182 | 1.068 |
| | `vmesh3` a 250 / 1.000 / 4.000 | 16,53 / 16,59 / 16,83 | 4.984 / 4.733 / 4.583 | 1.072 / 1.081 / 1.096 |
| | `vnucleo` (26 mallas interiores) | 15,08 | 6.184 | 1.068 |
| | `vfondoc` | 16,04 | 6.182 | 1.068 |

## Por qué dio así
- **`vmesh3`: quedaban pocos vértices para sacar.** La simulación esperaba la mitad; bajan entre un 14 y un 26 %. Los mosaicos del atlas ya parten cada caja en pedazos, y cada pedazo tenía 5,3 vértices de media en Toda extrema. Con umbrales más altos se pintan más fragmentos, que se comen lo que se gana.
- **`vnucleo`: la profundidad cuesta más de lo que ahorra.** Donde no hay nada opaco no se usa, y ahí la GPU no cambia. Donde se usa, sube solo la pasada principal: 0,15 ms en Toda extrema y 1,34 en Varios, aunque pinta 3,8 y 1,5 millones de fragmentos menos. *No se separó* cuánto es de tener la imagen de profundidad y cuánto de comparar cada fragmento.
- **`vfondoc`: ahorra poco porque el Fondo es barato.** Saca 1,38 millones de fragmentos con un post en el centro y baja 0,31 ms: unos 0,22 ms por millón, contra los 0,37 de media con los que se había estimado. Entre dos posts no hace nada, porque los dos están desvanecidos. Le cuesta 0,03 ms a la CPU.
- **`vdesv`: repintar el Fondo cuesta más de lo que ahorra.** Entre dos posts repinta 0,91 pantallas y se saltea 0,50. El diseño contaba con que `vnucleo` descartara además lo tapado dentro del post, y `vnucleo` no quedó. `vdesv` con `vnucleo` no se comparó contra la base.

## 5. Que nada empeore
Una corrida de cada una: GPU media en ms y cuadros perdidos.

| Feed | Variante | Al bajar | En los lanzamientos |
|---|---|---|---|
| Mezclada | base | 5,62 · 1,82 % | 5,86 · 2,51 % |
| | `vfondoc` | 5,45 · 1,66 % | 5,74 · 2,54 % |
| | `vmesh3` a 250 + `vfondoc` | 5,54 · 1,71 % | 5,74 · 2,48 % |
| Ejemplos | base | 5,14 · 0,33 % | 5,49 · 0,38 % |
| | `vfondoc` | 5,19 · 0,83 % | 5,36 · 0,28 % |
| | `vmesh3` a 250 + `vfondoc` | 5,12 · 0,39 % | 5,33 · 0,24 % |
| Toda extrema | base | 9,82 · 28,77 % | 9,68 · 27,00 % |
| | `vfondoc` | 9,65 · 27,73 % | 9,50 · 25,86 % |
| | `vmesh3` a 250 + `vfondoc` | 9,55 · 27,13 % | 9,45 · 25,74 % |
| Varios | base | 9,69 · 28,28 % | 9,46 · 23,56 % |
| | `vfondoc` | 9,71 · 25,90 % | 9,52 · 23,86 % |
| | `vmesh3` a 250 + `vfondoc` | 9,65 · 28,46 % | 9,33 · 22,74 % |

- **Ninguna desaparición** en ninguna corrida.
- **Una duda chica:** con `vfondoc` sola, los Ejemplos perdieron 0,83 % al bajar, contra 0,33 % de la base. Con `vfondoc` y `vmesh3` juntas, 0,39 %. Se tomó como ruido, porque es una sola corrida y la GPU casi no cambió, pero *no se repitió para confirmarlo*.

## 6. A ojo: no se hizo
Solo servía para decidir si se aceptaba cómo se ve `vdesv`, y `vdesv` ya no queda por la GPU.

## 7. Revisión de los datos crudos
Hecha el 27 de diciembre por el modo Claude, con los `.csv` de esta prueba, sin corridas nuevas.

**Al deslizar sobran 1,9 ms por cuadro que la GPU de nuestro renderer no explica.** Es el tiempo medio entre cuadros menos la GPU media, en tramos de 24 cuadros con más de 8,8 ms de GPU:

| Feed | Gesto | Entre cuadros | GPU | Sobra |
|---|---|---|---|---|
| Toda extrema | quieta | 9,73 ms | 9,69 ms | 0,04 ms |
| | bajando | 11,67 ms | 9,81 ms | **1,86 ms** |
| Varios | quieta | 9,19 ms | 9,06 ms | 0,13 ms |
| | bajando | 11,69 ms | 9,73 ms | **1,96 ms** |

- **No son las subidas al atlas ni la CPU:** sin subidas sobran 1,7 ms en Toda extrema, y con la CPU siempre por debajo de 5 ms, 1,6.
- **Explica cerca de la mitad de los cuadros perdidos.** Una simulación de la cola de cuadros con ese tiempo da 26,9 % en Toda extrema y 28,1 % en Varios (medido: 26,8 y 27,7). Sin él, de 14 a 19 % y de 15 a 21 %.
- **Causa probable, sin confirmar:** Android redibuja la ventana de la FlashList en cada cuadro del scroll. En la traza de Mezclada de la decimoquinta, las ventanas de Android hicieron unos 2 dibujos por cada cuadro nuestro, y uno era de la barra de navegación.
- **Quieta y con un post en el centro, Toda extrema ya cumple a 120 Hz:** 7,8 ms y 0,3 % de cuadros perdidos.
- **La transformación del Fondo** suma 1,35 ms en sus cuadros (10,07 contra 8,72), que son el 58 % de los del scroll en Toda extrema; 0,9 son de volver a desenfocar las figuras. Con la feed quieta entre dos posts también se rehace en casi todos los cuadros (5.245 de 5.258), y el diseño decía que no.
- **A 90 Hz** (*simulado*), Toda extrema perdería de 4 a 7 % y Varios de 4 a 8 %; sin el tiempo de más, de 1 a 2 %.

Lo mide la decimoséptima prueba (ver "El tiempo de más al deslizar y la transformación por pasos" en `docs/tecnologia.md`).

## Qué se queda

| Parte | Verificación | ¿Baja 0,1 ms en 3 de 4 pares? | ¿Se queda? |
|---|---|---|---|
| `vfondoc` | cumple | sí, en las dos feeds | **sí** |
| `vmesh3` a 250 | cumple | no: 0,075 como mucho | no, según la regla (ver la recomendación) |
| `vmesh3` a 1.000 y 4.000 | cumple | no | no |
| `vnucleo` | cumple | no, sube | no |
| `vdesv` | cumple | no, sube | no |

## Recomendación
> **Lo que se decidió después** (27 de diciembre de 2026, el usuario): se adoptan `vfondoc` y `vmesh3` a 250, las dos encendidas por defecto en la app de prueba. Para 120 Hz se sigue con la decimoséptima prueba, que sale de "7. Revisión de los datos crudos"; lo del punto 4 queda para después.

1. **Adoptar `vfondoc`.**
2. **Adoptar también `vmesh3` a 250, aunque sola no llegue al mínimo.** Bajó en los 4 pares, en los dos gestos; cumple la verificación de la imagen, no sube la CPU, y con ella `vfondoc` baja más (en Toda extrema, 0,22 ms quieta en lugar de 0,14). Es una excepción a la regla, y la decide el usuario.
3. **Descartar `vnucleo` y `vdesv`.** Sigue sin resolver el pendiente de si el desvanecido va por vértice o por capa.
4. **Dejar de recortar y pasar a "Lo que queda para después",** como dice la regla de la prueba. A Toda extrema le faltan unos 2,5 ms de GPU, y las dos partes que sirven, juntas, dieron 0,2 como mucho. Lo que puede cerrar esa diferencia es otra cosa: no volver a pintar lo que casi no cambió, bajar la frecuencia de la pantalla en las feeds pesadas o limitar los elementos.

## Cómo se midió, y qué fue distinto del documento
- **Condiciones:** desenchufado y con la app de prueba al frente. Las otras apps cerradas, a pedido (no se comprobó cuáles). La batería, de 90 a 54 %, una recarga, y de 85 a 51 %. De 27,7 a 36,5 °C. En total, 118 corridas.
- **Un primer arranque se descartó,** a pedido del usuario: había empezado solo, con 58 % de batería. No llegó a dar ningún dato.
- **La espera para enfriar cambió dos veces.** Al principio cada corrida esperaba hasta 4 minutos para volver a los 29,5 °C; después, solo por encima de 35, y al final, de 36. El primer cambio cayó en medio del segundo par de `vmesh3` a 1.000 (sus dos corridas empezaron con 0,1 °C de diferencia); el segundo, cuando ya no quedaban pares.
- **La recarga cayó entre el segundo y el tercer par** del paso 3 en Toda extrema. Ningún par quedó partido.
- **Los dos gestos van en la misma apertura de la app,** primero quieto y después bajando.
- **La malla interior** se hace solo si mide 1.000 píxeles o más, y también para las cajas de `merge`.
- **De más:** `vmesh3` a 250 con `vfondoc` en el paso 5, para poder decidir sobre las dos juntas.
