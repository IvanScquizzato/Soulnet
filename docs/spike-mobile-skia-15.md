# Decimoquinta prueba: los posts a su propio ritmo, a 120 Hz

> Parte del informe de las pruebas de rendimiento de la app mobile. El índice, con todas las pruebas, está en `docs/spike-mobile-skia.md`. El código y los resultados crudos están en la carpeta de trabajo de la rama `spike/mobile-skia`, sin commitear.

25 de diciembre de 2026, Moto g84 (Adreno 619, Vulkan 1.1), por depuración inalámbrica. Son las fases `p15check` (la verificación), `p15m` (las mediciones) y `p15v` (el filtro de Vello) de `tools/t3/run3.mjs`. Los resultados están en `apps/mobile/results/t15/`: las tablas en `resumen-15.md`, cada corrida en `t15-*.json` y sus `.csv`, y las capturas en `imagenes/`. Los diagnósticos cortos están en `results/t15-prueba/`.
- **Condiciones de las mediciones:** desenchufado, la batería de 100 a 90 %, de 33,7 a 35,5 °C y las otras apps cerradas a pedido (no se comprobó cuáles). El filtro de Vello, al 87 % y a 35 °C.
- **Con el cargador puesto** se hicieron la verificación de la imagen y el primer desglose del costo (se aclara abajo).

Nombres: **directo** es sin `vritmo`, con cada post dibujado en la pantalla en todos los cuadros; **automático** es `vritmo`; **60**, **80** y **90** son `vritmo` fijo para todos los posts.

## En pocas palabras
- **No aprueba.** Toda extrema pierde el 28 % de los cuadros al bajar y el 38 % en los lanzamientos (el máximo es 5 %). Los posts de Mezclada pasan a 120 el 65 y el 33 % del tiempo (se pedía el 90 %). La verificación de la imagen tampoco cumple el criterio escrito.
- **Bajar el ritmo no baja la GPU.** Toda extrema tarda 9,6 ms por cuadro tanto con todo a 120 como con todo a 60. El diseño estimaba 7,6 a 60. A 90 y a 80 tarda más que a 120.
- **Por qué:** pintar un píxel en la textura cuesta un 19 % más que en la pantalla, y un 40 % más si el post se parte en dos; copiar los posts suma 1,4 ms; y las capas no bajan, porque a 120 ya se pintan cada dos cuadros (`vlhalf`).
- **`vrapido` no alcanza:** Toda extrema sigue perdiendo un 24 % al bajar y un 27 % en los lanzamientos.
- **Mezclada y los Ejemplos ya van bien a 120 Hz sin `vritmo`:** Mezclada pierde 1,6 % al bajar y 2,3 % en los lanzamientos.
- **Vello se descarta:** en la escena con grupos tarda 326 ms de GPU, contra 29 del renderer propio.
- **Ninguna desaparición** ni posts a más de 100 ms de su borrador, en ninguna corrida.
- **A ojo,** el usuario no distinguió los ritmos: dos aperturas de Toda extrema a 60 le parecieron una la mejor y otra de las peores. En `capas` las cuatro se vieron perfectas.

## 0. Verificación

En 8 lugares de cada feed, con el tiempo quieto, contra la imagen a 120. El criterio: como mucho el 0,1 % de los píxeles con más de 1 nivel de diferencia, como mucho 10 con más de 3 y ninguna recta.

| Feed | Peor lugar, píxeles con más de 1 nivel | Píxeles con más de 3 | ¿Cumple? |
|---|---|---|---|
| Mezclada | 2,9 % | hasta 221 | no |
| Toda extrema | 12,4 % | hasta 2.410 | no |
| Varios | 5,7 % | hasta 1.394 | no |
| `capas` | 0,11 % | 0 | no, por poco |

- **El control** (dos capturas a 120) da de 0 a 2 píxeles.
- **La causa es el redondeo:** el post pasa por una textura de 8 bits por canal antes de llegar a la pantalla, y donde más se nota es en los posts desvanecidos. En una simulación, ni una textura de 16 bits llega al 0,1 %. Promediada en bloques de 16 × 16, la diferencia es de 2,75 niveles como mucho.
- **Se midió igual, por decisión del usuario.** El documento pedía parar si la verificación fallaba. El criterio no se cambió.
- **Al deslizar da bien** en las cuatro feeds: lo copiado es lo pintado, sin bordes vacíos y sin renovaciones a medias. Esta comprobación no mira el color mientras cambia el desvanecido, y por eso no vio el error de los posts quemados (ver "Errores que aparecieron").
- **Cambiar de ritmo** con el tiempo quieto da la misma diferencia de redondeo, así que tampoco cumple.

## 1. La curva, al bajar

| Corrida | GPU media (ms) | p95 | Pintar los posts | Pasada principal, con las copias | Perdidos |
|---|---|---|---|---|---|
| Toda extrema, 120 | 9,6 | 11,5 | (en la principal) | 6,7 | 27,1 % |
| Toda extrema, 90 | **12,7** | 15,3 | 6,9 | 2,1 | 43,1 % |
| Toda extrema, 80 | **11,6** | 14,1 | 6,1 | 2,1 | 38,3 % |
| Toda extrema, 60 | 9,6 | 11,7 | 4,7 | 2,1 | 27,2 % |
| Varios, 120 | 9,9 | 11,6 | (en la principal) | 6,8 | 29,4 % |
| Varios, 60 | 9,2 | 10,7 | 4,3 | 2,1 | 25,2 % |

A 120 Hz hay 8,33 ms por cuadro. Casi todos los cuadros perdidos son por la GPU.

## 2. El ritmo automático

| Feed | Gesto | Perdidos (mediana) | Cada corrida | GPU media | Tiempo de los posts a 120 | ¿Cumple? |
|---|---|---|---|---|---|---|
| Ejemplos (1 corrida) | bajar | 0,3 % | | 5,3 | 100 % | sí |
| | lanzamientos | 0,2 % | | 5,5 | 95,5 % | sí |
| Mezclada (3) | bajar | 2,0 % | 2,4 / 2,0 / 1,9 | 5,7 | **65 %** (51 / 66 / 65) | no |
| | lanzamientos | 3,0 % | 3,0 / 2,6 / 3,0 | 6,0 | **33 %** (29 / 35 / 33) | no |
| Toda extrema (3) | bajar | **28,0 %** | 28,0 / 28,1 / 27,3 | 9,7 | 0 %, siempre a 60 | no |
| | lanzamientos | **37,7 %** | 37,4 / 39,1 / 37,7 | 11,5 | 0 %, siempre a 60 | no |
| Varios (1; se anota) | bajar | 24,6 % | | 9,1 | 0 %, siempre a 60 | |
| | lanzamientos | 25,6 % | | 9,8 | 0 %, siempre a 60 | |

- **Más tiempo sin borrador:** 76 ms, en Varios. Desapariciones: ninguna.
- **Los cambios de ritmo** en Mezclada: de 1,6 a 2,7 por segundo.
- **En los lanzamientos, `vritmo` empeora Toda extrema:** 38 % contra 27 % sin él (una corrida). Cuando el scroll salta, lo pintado no alcanza a cubrir la pantalla y el post se pinta entero en un cuadro.

**Sin `vritmo`, para comparar** (corridas cortas, después de las oficiales):

| Feed | Bajar | Lanzamientos |
|---|---|---|
| Mezclada (mediana de 3) | 1,6 % (1,3 / 2,8 / 1,6) | 2,3 % (2,2 / 2,8 / 2,3) |
| Toda extrema (1) | 26,9 % | 27,0 % |

En Mezclada la diferencia con el automático cae dentro de lo que varía entre corridas: `vritmo` no ayuda, y tampoco se puede decir que empeore.

## 3. `vrapido`

| Feed | Bajar | Lanzamientos |
|---|---|---|
| Toda extrema | 24,2 % (GPU, 9,2 ms) | 27,2 % (9,6 ms) |
| Varios | 23,3 % (9,0 ms) | 20,1 % (9,0 ms) |

Baja los lanzamientos de Toda extrema de 38 a 27 %, lo mismo que sin `vritmo`.

## 4. Los cuadros perdidos de Mezclada
- **No los causa la GPU:** solo entre el 6 y el 21 % de los perdidos tiene un cuadro de GPU de más de 8,33 ms en los dos cuadros anteriores o en el mismo.
- **Lo que más los acompaña es la espera al presentar:** entre el 34 y el 56 % tiene una de más de 5 ms, contra el 5 a 9 % de todos los cuadros. La medición no dice si es la causa o la consecuencia.
- **También aparecen más con** subidas al atlas de más de 1 MB (16 a 24 % contra 5 a 6 %) y con más de 6 ms de CPU (11 a 31 % contra 4 a 7 %).
- **En la traza,** el hilo de render pasa la mitad del tiempo (53 %) en los núcleos grandes, y un cuadro tarda 3,9 ms de mediana y 9,3 en el p95.
- **`vadpf` no se pudo probar:** el celular no tiene esa función (`PerformanceHintManager`).

## 5. El filtro de Vello

Vello 0.12.1, en un programa aparte, y el renderer propio, uno después del otro, con la misma escena. GPU por cuadro, en ms:

| Escena | Renderer propio (antes / después) | Vello, lectura más barata | Vello, lectura de siempre |
|---|---|---|---|
| 2 capas de imagen | 3,7 / 3,6 | 36,8 | 40,6 |
| 8 capas | 18,3 / 18,3 | 135,0 | 152,1 |
| 8 capas y 14 grupos con opacidad | 29,2 / 29,4 | **325,5** | 434,1 |

- **No pasa:** tenía que usar un 20 % menos y usa 11 veces más.
- **La CPU:** armar la escena, 0,06 ms (pedía menos de 2). Codificarla suma unos 6 ms, que el criterio no contaba.
- **La imagen** sale bien (1,1 niveles de diferencia como mucho) y no faltó memoria.
- **Casi todo se va en el último paso** de Vello (`fine_area`), el que calcula el color de cada píxel.

## 6. A ojo

El usuario abrió cada feed cuatro veces, 30 segundos cada una, en un orden al azar que no conocía.

| Orden | Toda extrema | Lo que dijo |
|---|---|---|
| A | automático (queda a 60) | igual que B: el scroll no muy fluido, tardaba un poco más en cargar |
| B | 80 | igual que A |
| C | directo, a 120 | un poco mejor, y cargaba mejor |
| D | 60 | la mejor, sin llegar a ser perfectamente fluida |

- **A y D dibujan lo mismo** (en Toda extrema el automático queda siempre a 60) y le parecieron de las peores y la mejor. Lo que cambió entre las aperturas pesa más que el ritmo; puede ser el orden. No se puede elegir un ritmo con esto.
- **No mencionó animaciones a saltos** en ninguna.
- **En `capas`,** las cuatro "se vieron perfectas".
- **En dos aperturas de Toda extrema** vio un cuadrado blanco sobre el párrafo por unos milisegundos (ver "Errores que aparecieron").

## Por qué bajar el ritmo no ahorra

El mismo gesto, corridas de 6 a 8 segundos. GPU por cuadro en Toda extrema:

| | Directo | A 60 |
|---|---|---|
| Dibujar los posts | 6,2 | 4,9 |
| Copiarlos a la pantalla | 0 | 1,4 |
| Capas | 1,8 | 1,7 |
| Fondo y lo demás | 2,0 | 1,9 |
| **Total** | **10,0** | **9,9** |

Después se contaron los píxeles que dibuja la GPU (*fragmentos*):

| Los posts de Toda extrema | Millones de fragmentos por cuadro | ms | ms por millón |
|---|---|---|---|
| Enteros, directo a la pantalla | 17,8 | 6,6 | 0,37 |
| Enteros, en la textura | 18,8 | 8,3 | 0,44 |
| Por mitades, en la textura | 9,5 | 4,9 | 0,52 |
| Uno entero por cuadro, alternados | 9,3 | 4,2 | 0,45 |

- **No se pinta de más** (un 6 %): cada fragmento cuesta más.
- **No es la memoria:** sin cargar la textura, sin guardarla y sin ninguna de las dos cosas, pintar tarda lo mismo (4,9 ms).
- **No es la cantidad de pasadas:** pintar todos los posts en una sola baja entre 0,1 y 0,3 ms, y la imagen da lo mismo en la verificación. Queda como opción de diagnóstico, apagada.
- **Alternar los posts enteros** baja 0,7 ms de media, pero los cuadros quedan desparejos: el p95 sube de 11,4 a 13,6 ms.
- **Sin confirmar:** por qué esta GPU cobra más cada fragmento en la textura. Hacen falta sus contadores internos (Snapdragon Profiler).

## Errores que aparecieron
- **Posts quemados al deslizar rápido, con `vritmo` (de esta prueba).** Cuando un post se aclara entre que se pinta y se copia, sus colores se multiplicaban por más de 1 y se pasaban de blanco por uno o dos cuadros. Se ve en una grabación, y no aparece sin `vritmo`. Puede ser el cuadrado blanco que vio el usuario; no se confirmó. Corregido en el shader que copia: en dos grabaciones más de 22 segundos no hay ninguno, y la verificación con el tiempo quieto da lo mismo que antes.
- **Una franja de un post sin pintar (de esta prueba):** 9 cuadros en los lanzamientos de Toda extrema de las corridas oficiales. Con un salto grande, la textura se recortaba del lado que se ve. Corregido: 0 errores al repetirlos. Las tablas son de antes de estos dos arreglos; no deberían cambiar la GPU.
- **Mezclada corría a 60 Hz en los primeros ensayos,** porque ya estaba abierta al cambiar las opciones. Corregido antes de las corridas oficiales.
- **Lo que va a baja resolución** ahora se recorta a su lugar. Antes, un elemento que salía de la pantalla podía pintar sobre el de al lado. En los dos lugares que se revisaron, la imagen a 120 no cambia.

## Lo que se hizo distinto del documento
- **Se midió aunque la verificación no cumplió,** por decisión del usuario.
- **Las páginas de las capas son más altas** (3.072 px en lugar de 2.432), para que entre la franja de más del deslizamiento: unos 5 MB más por página. Las texturas de los posts suman entre 51 y 103 MB. En Toda extrema, la memoria total de la GPU pasa de 359 a 402 MB.
- **Los costos con los que decide el automático** se ajustaron con corridas cortas antes de medir.
- **Se agregaron** las corridas de Mezclada y Toda extrema sin `vritmo`, y los diagnósticos de la textura.

## Cómo leerlo, fila por fila

| Si… | Qué dio |
|---|---|
| A 60, Toda extrema queda cerca de los 7,6 ms estimados | No: 9,6. |
| A 60 baja bastante menos | **Sí:** no baja nada. Lo que cuesta de más es cada fragmento en la textura y la copia. |
| A 60 cumple y en automático pierde más | No: a 60 no cumple. |
| Los ritmos 80 y 90 se ven peor que 60 | A ojo no se puede decir. En la GPU sí son peores. |
| Se notan los cambios de ritmo | Nadie los mencionó, pero no se miró Mezclada, que es donde cambian. |
| Toda extrema a 60 no cumple | **Sí.** `vrapido` tampoco alcanza, y el filtro de Vello no pasa. |
| La traza muestra picos del hilo de render en los cuadros perdidos de Mezclada | En parte: ver "4. Los cuadros perdidos de Mezclada". `vadpf` no está en este celular. |
| Vello dibuja la escena con grupos con al menos un 20 % menos de GPU | No: 11 veces más. |
| Vello no llega a ese 20 % | **Sí: se descarta.** |
| Aprueba | No. |

## Recomendación

La decisión es del modo Claude y del usuario.
- **No adoptar `vritmo` ni `vrapido`.** No bajan la GPU, suman memoria y código, y empeoran los lanzamientos de Toda extrema.
- **Mezclada y los Ejemplos a 120 Hz, sin `vritmo`:** ya pierden menos del 5 %.
- **Toda extrema a 120 Hz necesita pintar menos fragmentos.** Le faltan al menos 1,3 ms de media, y más para los picos.
- **Juntar elementos en una caja no le sirve** (ver "Lo quieto, junto" en `docs/tecnologia.md`). Se contaron, sin mirar si se superponen, los que van seguidos y están quietos o tienen las mismas animaciones: en Toda extrema y en los posts pesados de Mezclada son el 0 %, porque cada elemento tiene sus propias animaciones. En los Ejemplos, el 53 %, pero esa feed ya cumple. (26 de diciembre de 2026: lo quieto junto quedó activado, a pedido del usuario. Contando solo los que se superponen, en los Ejemplos se juntan 8 de 59, y la GPU no cambia de forma medible.)
- **Mientras tanto,** queda por decidir qué hacer con los posts tan pesados a 120 Hz. Una opción es que la app baje la pantalla a 60 Hz cuando la feed no llega: a 60 Hz ya cumplen.
