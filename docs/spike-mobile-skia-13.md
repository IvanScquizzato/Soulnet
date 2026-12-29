# Decimotercera prueba: los lanzamientos, las capas y los 16 bits

> Parte del informe de las pruebas de rendimiento de la app mobile. El índice, con todas las pruebas, está en `docs/spike-mobile-skia.md`. El código y los resultados crudos están en la carpeta de trabajo de la rama `spike/mobile-skia`, sin commitear.

23 de diciembre de 2026, Moto g84 (Adreno 619, Vulkan 1.1), por depuración inalámbrica. Son las fases `p13check` y `p13` de `tools/t3/run3.mjs`. Los resultados están en `apps/mobile/results/t13/`: las tablas en `resumen-13.md`, cada corrida en `t13-*.json` y sus `.csv`, los videos en `t13-*-video.mp4` y las capturas en `imagenes/`.
- **Condiciones:** con el cargador puesto, la batería entre 90 y 100 % y de 31 a 37 °C.
- **Se midió aunque la verificación no aprobó** (falló `vlfit`). Se paró, se informó y el usuario pidió medir igual.
- **La app cambió con la prueba empezada,** a pedido del usuario: el scroll parejo y el arreglo de unas figuras que desaparecían (ver "Cambios durante la prueba"). Dos corridas de Mezclada son de antes: `base` r1 y `armlote` + `armhora` + `vplaca` r1. El resto es de después. La verificación de la imagen se repitió entera al final, con esos cambios, y dio lo mismo.
- **Siete corridas terminaron sin resultado** al principio, porque el registro del celular se desbordaba. Se corrigió y se repitieron. Después no se perdió ninguna.
- **Los barridos no se corrieron,** porque el paso 1 no aprobó.

Nombres: **base** es la de la duodécima (`arm3` y `vin`, 160 MB); **lotes** es la base con `armlote`; **las tres** es la base con `armlote`, `armhora` y `vplaca`. Salvo que se diga otra cosa, los números son la mediana de 3 corridas a 60 Hz.

## En pocas palabras
- **No aprueba,** por dos motivos: en los lanzamientos de Varios un post queda 300 ms sin su borrador (el máximo es 100), y `vlfit` no pasa la verificación de la imagen.
- **Todo lo demás del paso 1 cumple:** ninguna desaparición, menos del 5 % de cuadros perdidos en cada gesto, y al bajar y al subir y bajar ningún post vacío en las tres feeds. Toda extrema y Mezclada cumplen también los lanzamientos.
- **`armlote` sirve:** en Varios, el tiempo total sin borrador baja de 7,9 a 2,7 s por corrida, y Toda extrema pasa a cumplir.
- **`armhora` no se puede dar por buena:** mejora dos de las tres corridas de Varios y empeora mucho la otra (750 ms).
- **Con los posts ya preparados (`prepya`) no queda ningún vacío,** en una corrida de cada feed.
- **`vplaca` evita la pantalla negra** en los lanzamientos.
- **`vf16` se descarta:** no baja la GPU.
- **`vlfit` y `vlhalf` bajan la pasada de capas.** Juntas, a 120 Hz, un 43 % en Toda extrema y un 60 % en Mezclada.

## Verificación

Los números son los de la repetición, con la app final. Una parte (Toda extrema, opción por opción) se hizo dos veces, porque el usuario tocó la pantalla sin querer; vale la segunda.

| Comparación | Aprueba | Peor caso |
|---|---|---|
| La imagen, en 24 lugares | sí | 95 píxeles con más de 1 nivel y 3 con más de 3 |
| Las uniones, en 8 lugares | sí | 52 y 2 |
| Los mosaicos que se vuelven a usar | sí | 11 y 0 |
| `armlote` | sí, con un control nuevo | 6.603 píxeles distintos, 2 niveles |
| `vplaca` | sí | ninguna placa con todo armado, en 40 capturas |
| `vlfit` | **no,** 7 de 32 afuera | 3.946 píxeles distintos (0,15 %), 2 niveles |
| `vlhalf` | sí, con un control nuevo | 1.910 píxeles distintos, 2 niveles; lo copiado, idéntico |
| `vf16` | sí, después de un cambio | 1.091 píxeles con más de 1 nivel y ninguno con más de 3 |

- **El control es un cambio del criterio, para revisar.** El documento pide "ningún píxel distinto más allá del ruido". Contra dos capturas iguales, `armlote` falla en 10 de 24, `vlhalf` en 17 de 32 y `vlfit` en 31 de 32. Se agregó un control que solo cambia de lugar las cajas o las capas en su página, sin ninguna opción: mide el redondeo que da el lugar. `armlote` y `vlhalf` quedan dentro de ese ruido; `vlfit` lo pasa.
- **`vf16`** no cumplía con todo en 16 bits: el error se sumaba capa sobre capa. Quedaron en 16 bits solo la cobertura (la lectura de un canal, las máscaras y la tarjeta); el color y el tono siguen en 32.

## 1. El armado, por gesto

| Feed | Gesto | Armado | Perdidos | Más tiempo sin borrador (ms) | Posts a más de 100 ms | Vacíos | Sin lo completo | De |
|---|---|---|---|---|---|---|---|---|
| Toda extrema | bajar | base | 1,80 % | 0 | 0 | 0 | 0 | 24 |
| | | lotes | 1,30 % | 0 | 0 | 0 | 0 | 24 |
| | | las tres | 1,50 % | 0 | 0 | 0 | 0 | 24 |
| | subir y bajar | base | 0,40 % | 0 | 0 | 0 | 0 | 47 |
| | | lotes | 0,50 % | 0 | 0 | 0 | 0 | 45 |
| | | las tres | 0,32 % | 0 | 0 | 0 | 0 | 49 |
| | lanzamientos | base | 1,18 % | **184** (184 / 165 / 191) | 5 | 14 | 37 | 61 |
| | | lotes | 1,39 % | 100 (67 / 100 / 150) | 0 | 3 | 46 | 62 |
| | | las tres | 1,53 % | 81 (81 / 49 / 102) | 0 | 2 | 31 | 59 |
| Mezclada | bajar | base | 0,40 % | 0 | 0 | 0 | 0 | 36 |
| | | lotes | 0,30 % | 0 | 0 | 0 | 0 | 37 |
| | | las tres | 0,30 % | 0 | 0 | 0 | 0 | 36 |
| | subir y bajar | base | 0,00 % | 0 | 0 | 0 | 0 | 78 |
| | | lotes | 0,00 % | 0 | 0 | 0 | 0 | 79 |
| | | las tres | 0,02 % | 0 | 0 | 0 | 0 | 77 |
| | lanzamientos | base | 0,21 % | 0 | 0 | 0 | 21 | 85 |
| | | lotes | 0,21 % | 0 | 0 | 0 | 19 | 86 |
| | | las tres | 0,28 % | 0 | 0 | 0 | 25 | 85 |
| Varios | bajar | base | 3,30 % | 0 | 0 | 0 | 0 | 50 |
| | | lotes | 2,80 % | 0 | 0 | 0 | 0 | 50 |
| | | las tres | 2,40 % | 0 | 0 | 0 | 0 | 50 |
| | subir y bajar | base | 0,30 % | 0 | 0 | 0 | 0 | 105 |
| | | lotes | 0,30 % | 0 | 0 | 0 | 0 | 108 |
| | | las tres | 0,55 % | 0 | 0 | 0 | 0 | 106 |
| | lanzamientos | base | 1,39 % | **399** (701 / 383 / 399) | 27 | 31 | 18 | 95 |
| | | lotes | 1,39 % | **300** (320 / 300 / 300) | 10 | 20 | 28 | 95 |
| | | las tres | 0,90 % | **301** (301 / 750 / 169) | 7 | 19 | 23 | 96 |

Lotes cumple justo en Toda extrema: una de sus tres corridas llega a 150 ms.

**Al bajar se pierden más cuadros que en la duodécima** con la misma base: 1,8 contra 0,9 % en Toda extrema, 3,3 contra 2,3 % en Varios. Puede venir del scroll parejo, que entrega cada cuadro a una hora fija, pero no se midió por separado con corridas largas.

## Los lanzamientos de Varios

| Por corrida | base | lotes | las tres |
|---|---|---|---|
| Vacíos | 30 / 30 / 29 | 20 / 19 / 20 | 16 / 20 / 19 |
| Más de 100 ms sin borrador | 30 / 27 / 26 | 9 / 10 / 14 | 6 / 16 / 7 |
| Más de 250 ms | 24 / 16 / 19 | 3 / 4 / 1 | 1 / 11 / 0 |
| Suma del tiempo sin borrador (s) | 10,2 / 7,1 / 7,9 | 2,3 / 2,7 / 2,8 | 1,7 / 5,1 / 1,6 |
| El borrador no llegó mientras se veían | 13 / 4 / 7 | 0 / 0 / 0 | 1 / 8 / 0 |
| Con cuánto adelanto se empieza a preparar (ms) | −73 / −4 / −67 | 134 / 126 / 126 | 201 / 226 / 212 |

- **`armlote` ataca la causa:** lo que cuesta una caja en el hilo de JS (elegir, mandar y recibir) baja de 0,74 a 0,29 ms en los lanzamientos de Varios, y de 0,89 a 0,47 en Toda extrema. El borrador de Varios tarda 146 ms en lugar de 192. Con las tres, 101. No llega a los 80 del documento.
- **Preparar un post cuesta unos 50 ms del hilo de JS,** y es lo que falta sacar: los hilos de armado de Varios trabajan solo el 30 % del tiempo.
- **La segunda corrida de las tres** salteó 29 posts, 23 volvieron a la lista y 4 habrían llegado. En las otras dos salteó 12 y 7, y 1 y ninguno habrían llegado. La hora de entrada se equivoca 47 ms de mediana y hasta 336 (p95). Apunta a que saltear y volver atrás es lo que la empeoró, pero no se comprobó.

**El techo (`prepya`, una corrida de cada feed, solo lanzamientos):** ningún post vacío en Toda extrema ni en Varios. El borrador de Varios tarda 52 ms, y 95 en el p95.

## La placa
En los lanzamientos de Varios sin `vplaca`, cuando falta el post del centro la pantalla queda negra, a veces por casi un segundo. Con `vplaca` sigue el último Fondo y se ve una tarjeta lisa.

![Lanzamiento de Varios sin la placa (arriba) y con ella (abajo)](spike-mobile-skia/decimotercera-placa.jpg)

Algunas placas son casi blancas entre posts muy coloridos, y contrastan bastante. **El usuario decidió dejarla así,** sin fundirla con el post (23 de diciembre).

## 2. Las capas y los 16 bits

| Feed | Hz | Opción | GPU (ms) | Contra la base | Capas (ms) | Contra la base | Perdidos |
|---|---|---|---|---|---|---|---|
| Toda extrema | 60 | nada | 11,87 | | 3,47 | | 1,5 % |
| | | `vlfit` | 11,59 | −0,28 | 3,11 | −0,36 | 1,6 % |
| | | `vf16` | 11,95 | +0,08 | 3,47 | 0,00 | 1,0 % |
| Mezclada | 60 | nada | 9,03 | | 1,11 | | 0,4 % |
| | | `vlfit` | 8,70 | −0,33 | 0,77 | −0,34 | 0,5 % |
| | | `vf16` | 9,19 | +0,16 | 1,11 | 0,00 | 0,8 % |
| Toda extrema | 120 | nada | 11,81 | | 3,52 | | 39,5 % |
| | | `vlfit` | 11,30 | −0,51 | 3,09 | −0,43 | 37,1 % |
| | | `vlhalf` | 11,41 | −0,40 | 3,19 | −0,33 | 38,0 % |
| | | `vf16` | 11,89 | +0,08 | 3,52 | 0,00 | 39,9 % |
| | | las tres opciones | 10,39 | −1,42 | 1,99 | −1,53 | 32,4 % |
| Mezclada | 120 | nada | 6,00 | | 0,60 | | 4,8 % |
| | | `vlfit` | 5,86 | −0,14 | 0,46 | −0,14 | 5,0 % |
| | | `vlhalf` | 5,71 | −0,29 | 0,32 | −0,28 | 3,7 % |
| | | `vf16` | 6,01 | +0,01 | 0,60 | 0,00 | 5,3 % |
| | | las tres opciones | 5,67 | −0,33 | 0,24 | −0,36 | 4,0 % |
| Ejemplos (1 corrida) | 120 | las tres opciones | 5,39 | | 0,00 | | 1,5 % |

- **`vlfit`** reserva 2,65 pantallas de capas en lugar de 3,62 en Toda extrema, y 0,38 en lugar de 0,79 en Mezclada. Elegir las capas le cuesta 0,15 a 0,18 ms de CPU por cuadro en Toda extrema.
- **`vlhalf` sola casi no sirve en Toda extrema:** 13,8 de 14,6 capas se pintan fuera de turno, porque los dos turnos no entran en las páginas. Con `vlfit` sí entran, y se pintan 8,5 en lugar de 14,6.
- **La frecuencia de la GPU** no se pudo leer. Los ms a 60 y a 120 Hz no se comparan entre sí: Mezclada da 9,0 y 6,0 con el mismo trabajo.

**El modelo de costo** (ms por millón de fragmentos): 32 cuentas encadenadas cuestan 0,97 en 32 bits, 1,67 con `mediump` y 1,69 con `float16_t`. Con una lectura de textura, 1,27, 1,80 y 1,84. **En este celular, los 16 bits son más lentos,** también con las constantes convertidas. El dispositivo tiene `shaderFloat16` y no `storageInputOutput16`.

## Cambios durante la prueba
**El scroll parejo.** El usuario vio tirones que los cuadros perdidos no mostraban. El cuadro usaba la última posición anotada por el hilo de la interfaz, a veces vieja: uno no avanzaba y el siguiente avanzaba el doble. Ahora:
- la posición del scroll se calcula para la hora del cuadro;
- cada cuadro pide una hora de salida, con una demora constante;
- la frecuencia de la pantalla queda fija;
- se mide la regularidad del movimiento.

| Al bajar, corridas cortas | Cuadros que no avanzan | Avance disparejo | Perdidos |
|---|---|---|---|
| Mezclada, antes → después | 17,6 → 1,5 % | 36,1 → 6,1 % | 0,1 → 0 % |
| Toda extrema, antes → después | 18,5 → 1,5 % | 39,1 → 5,9 % | 0,5 → 0,8 % |

En las corridas de 3 vueltas se mantiene: 1,4 a 1,9 % no avanzan y 5 a 8,1 % son disparejos, a 60 Hz. La demora hasta la pantalla es de 41 ms, la misma que antes. Parte de lo que queda es del gesto simulado, que levanta el dedo entre arrastres. A 120 Hz, Toda extrema sigue muy despareja (47 a 56 %), porque pierde más de un tercio de los cuadros.

**Las figuras que desaparecían.** Una figura nítida del Fondo que se transforma pasa por un desenfoque muy chico. En ese tramo se buscaba en el atlas una imagen que esa figura no tiene, y no se dibujaba nada: así desaparecían los rectángulos de Rami y el color de fondo de otros ejemplos. Ahora se dibuja como polígono con el borde suavizado. En los videos de Mezclada, los Ejemplos y Varios no volvió a pasar. Quedan dos cosas: en Varios se ve un destello de una figura en un cuadro, sin causa confirmada, y el camino de Skia (`drawFondo`) tiene el mismo error sin corregir.

**Los resultados** se guardan en un archivo del celular antes de mandarse a la PC, y una corrida sin resultado se repite sola.

## Lo que se hizo distinto del documento
- **Las páginas de `vlhalf`:** puede usar hasta 4, lo que hoy usa Toda extrema. Con el límite literal, los dos turnos no entraban en las feeds livianas.
- **Si las capas no entran,** ese cuadro las pinta todas, no solo las que sobran.
- **El desvanecido del post** se corrige al copiar la capa.
- **Si falta el Fondo del post del centro,** queda el último dibujado, y el armado no suelta ese post.
- **Valores elegidos en `armhora`:** entre otros, 150 ms para dar el scroll por quieto y 2 posts protegidos a cada lado del destino.
- **El video de Toda extrema a 120 Hz no sirve para juzgar `vlhalf`:** al grabar, la app baja a unos 60 cuadros por segundo. El de la feed `capas` sí: va a unos 120.

## Cómo leerlo, fila por fila

| Si… | Qué dio |
|---|---|
| `armlote` lleva el borrador de Varios a menos de 80 ms | No llega: 146 ms (192 sin lotes). Pero elegir, mandar y recibir baja a menos de la mitad y los vacíos bajan un tercio. |
| `armlote` pierde más cuadros | No. |
| `armhora` baja el tiempo sin borrador sobre `armlote` | En dos de tres corridas. El peor caso no baja: 301 contra 300 ms. |
| `armhora` saltea posts que habrían llegado | **Sí:** 4 en la corrida mala. Hay que corregir la hora antes de decidir. |
| Quedan posts a más de 100 ms, y con `prepya` no | **Sí:** se hace la preparación en el servidor. |
| La placa se nota como un parpadeo | No: el usuario decidió dejarla como está. |
| `vlfit` baja las capas más de 0,3 ms en una feed y no las sube en la otra | **Sí:** 0,36 y 0,34 a 60 Hz. Se quedaría, pero no pasa la verificación. |
| `vlhalf` baja la pasada a la mitad y no se nota | En Mezclada, un 47 %. En Toda extrema, solo con `vlfit`. A ojo, lo decide el usuario. |
| `vf16` baja la GPU más de 0,5 ms | No: se descarta, y se cierra lo de la precisión en este celular. |
| No aprueba | Lo decide el modo Claude. |

## Recomendación
- **No adoptar el renderer propio todavía, pero queda un solo problema de rendimiento a 60 Hz:** preparar los posts a tiempo en los lanzamientos de Varios.
- **Preparar los posts en el servidor** (el plan de render). Es lo que indica `prepya`, con la reserva de que es una sola corrida por feed.
- **Quedarse con `armlote` y `vplaca`.** Dejar `armhora` apagada hasta corregir la hora de llegada, y volver a medirla sola: en esta prueba siempre fue junto con la placa.
- **Decidir si `vlfit` vale su diferencia de 1 o 2 niveles en el 0,15 % de los píxeles.** Sin ella, `vlhalf` no rinde en Toda extrema.
- **Descartar `vf16`.**

## Revisión de los datos crudos
Hecha por el modo Claude el 23 de diciembre, con los `t13-*.json`, las capturas y el código de `arm3.js`.
- **Preparar un post cuesta más que 50 ms.** Ese número no cuenta las plantillas ni mandar los descriptores a los hilos de armado. Con todo, son 74 a 79 ms de CPU del hilo de JS por post en Varios y 87 a 90 en Toda extrema. Elegir, mandar y recibir suman unos 53 más por post preparado en Varios.
- **Se prepara dos veces lo mismo.** Con `armlote`, en los lanzamientos de Varios hubo 48 a 50 preparaciones para 30 posts. De los 33 casos que pasaron los 100 ms en las tres corridas, 22 eran posts ya vistos en ese mismo gesto. Casi todos se habían visto además al bajar, así que esta prueba casi no midió posts nuevos.
- **Hay tiempo libre:** el armado ocupa unos 6,3 de los 24 s del hilo de JS.
- **`prepya`** preparó los 30 posts en unos 2,5 s, y la memoria de la app no subió (663 MB contra 692 en Varios).
- **`armhora` saltea posts que se ven.** En la segunda corrida, el post 13 se salteó y estuvo 750 ms en pantalla sin borrador; un borrador tarda unos 120. El código suma en fila la demora de cada borrador y no distingue los que ya se ven. Además, no puede prever que el dedo corte el lanzamiento.
- **`vlfit` cumple el criterio de la imagen.** En las 32 capturas, ningún píxel difiere en más de 2 niveles y como mucho 106 (el 0,004 %) en más de 1. El máximo del criterio es el 0,1 %.

## Qué se decidió
Está en "Lo que se decidió después" de la "Decimotercera prueba de rendimiento" y en "Preparar antes, y una sola vez", en `docs/tecnologia.md`. Lo mide la decimocuarta prueba. La recomendación de pasar la preparación al servidor queda en espera.
