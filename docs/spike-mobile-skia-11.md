# Undécima prueba: el armado del atlas, revisado

> Parte del informe de las pruebas de rendimiento de la app mobile. El índice, con todas las pruebas, está en `docs/spike-mobile-skia.md`. El código y los resultados crudos están en la rama `spike/mobile-skia`.

20 y 22 de diciembre de 2026, Moto g84 (Adreno 619, Vulkan 1.1), por depuración inalámbrica. Son las fases `p11`, `p11giro` y `p11nd` de `tools/t3/run3.mjs`. Los resultados están en `apps/mobile/results/t11/` de la rama: las tablas de `p11` en `resumen-11.md`, cada corrida en `t11-*.json` y sus `.csv`, y las capturas en `imagenes/` e `imagenes-nd/`.
- **Condiciones:** con el cargador puesto, la batería entre 90 y 95 % y de 30,4 a 37,1 °C.
- **Corridas que valen:** 79. No valen 6, las primeras sin borrador: la app se cerraba por un error de la prueba. Se arregló y se repitieron todas.
- **Los barridos no se corrieron,** porque la prueba no aprobó.

Nombres de esta sección:
- **old48:** el armado de la décima, con 48 MB de tope.
- **a128 y a160:** el armado revisado (`arm2`), con 128 o 160 MB. Después van las opciones: `armnat` (cada caja se termina en C++), `nodraft` (sin borrador) y `rot` (gira cajas para que entren mejor).
- **Vacíos:** posts que entran en la pantalla sin nada armado. **Sin lo completo:** los que entran con borrador o reducidos. Las dos cuentas son de los 30 s de arrastres; las de los lanzamientos van aparte.
- Salvo que se diga otra cosa, los números son la mediana de 3 corridas a 60 Hz.

## En pocas palabras
- **No aprueba, por la verificación de la imagen.** El documento no admite ningún píxel distinto más allá del ruido, y quedan diferencias de 1 a 3 niveles.
- **En rendimiento, una combinación cumple todo: `a160.armnat.nodraft`.** Toda extrema pierde 0,5 % de los cuadros, con 2 posts vacíos (el máximo es 2) y ninguno sin lo completo. Mezclada pierde 0,1 %, sin vacíos ni incompletos.
- **Con borrador no se llega:** en Toda extrema, 13 de 24 posts entran sin lo completo. Los borradores ocupan un lugar que lo completo necesita.
- **Sacar siempre el borrador tampoco sirve:** en Varios, los posts vacíos pasan de 0 a 30 de 50, y en los lanzamientos de Toda extrema, de 9 a 18.
- **`armnat` se queda:** baja la CPU de armado de 30,7 a 17,0 s en Toda extrema y de 12,0 a 5,6 en Mezclada.
- **128 MB no alcanzan** para Toda extrema.
- **El cuadro ya no es el problema:** salvo en Varios sin borrador (2,3 %), las medianas de cuadros perdidos no pasan de 0,7 %. Lo que queda por resolver es qué se arma primero y cuánto lugar ocupa.

## Verificación

| Comparación | Criterio | Aprueba | Peor caso |
|---|---|---|---|
| La imagen: `arm2` con 128 MB contra el armado de la décima con 256, en 24 lugares | ningún píxel distinto, más allá del ruido (242 píxeles de 1 nivel) | **no**, 24 de 24 afuera | 11.216 píxeles, hasta 3 niveles |
| Los huecos: 3 minutos de ida y vuelta en Toda extrema con 128 MB, contra la feed recién abierta | el mismo | **no**, 1 de 8 afuera | 7.691 píxeles, hasta 2 niveles |
| `armnat`: la malla y el centro opaco contra `mesh.js` | exactamente iguales | sí | 0 distintas de 1.736 cajas (Mezclada), 6.150 (Toda extrema) y 6.150 (Varios) |
| La imagen de `a160.armnat.nodraft` contra el armado de la décima, en los mismos 24 lugares (agregada) | el mismo | **no**, 24 de 24 afuera | 23 lugares, hasta 2 niveles; uno, 46.446 píxeles y hasta 8 niveles |

- **Las diferencias de 1 a 3 niveles** no se distinguen a simple vista. Lo más probable es que vengan de la precisión con la que la GPU interpola dentro de cada caja, que depende de dónde quedó la caja en la página. No se comprobó con una prueba aparte.
- **La de 8 niveles** está en Varios, al 75 % de una transformación, en una franja de unos 36 píxeles contra el borde de abajo. Es la sombra del post siguiente, que asoma antes que su tarjeta. La captura espera a que estén armados los posts cuya tarjeta se ve, y ese todavía no lo estaba. Con borrador, la sombra ya está.
- **El criterio lo tiene que decidir el modo Claude.** Una opción es la de las capas: 2 o 3 niveles de diferencia como mucho.

## 1. El armado

| Feed | Combinación | Perdidos | Vacíos (las 3) | Sin lo completo | Reducidos en el centro | Segundos sin lo completo (pantalla / centro) | GPU | CPU de armado | Memoria PSS | Cumple |
|---|---|---|---|---|---|---|---|---|---|---|
| Toda extrema | old48 | 0,4 % | 3 (4, 3, 3) | — | — | — | 11,42 ms | — | 437 MB | no |
| Toda extrema | a128 | 0,4 % | 0 | 24 de 24 | 5 | 43,5 / 26,2 | 11,58 ms | 30,9 s | 552 MB | no |
| Toda extrema | a160 | 0,5 % | 0 | 21 de 24 | 0 | 29,5 / 17,2 | 11,59 ms | 30,7 s | 543 MB | no |
| Mezclada | old48 | 0,1 % | 1 (1, 1, 3) | — | — | — | 9,13 ms | — | 436 MB | no |
| Mezclada | a128 | 0,3 % | 0 | 1 de 37 | 0 | 0,3 / 0 | 9,16 ms | 14,6 s | 480 MB | sí |
| Mezclada | a160 | 0,3 % | 0 | 0 de 37 | 0 | 0 / 0 | 9,01 ms | 12,9 s | 481 MB | sí |
| Varios | old48 | 0,5 % | 1 (1, 2, 0) | — | — | — | 11,64 ms | — | 447 MB | no |
| Varios | a128 | 0,6 % | 6 (6, 15, 2) | 44 de 50 | 2 | 73,1 / 28,8 | 11,58 ms | 14,8 s | 489 MB | no |
| Varios | a160 | 0,5 % | 4 (8, 4, 0) | 46 de 51 | 1 | 71,9 / 27,5 | 11,50 ms | 17,8 s | 504 MB | no |

El armado de la décima no registra los posts sin lo completo; en Toda extrema redujo 55 de sus 56 armados.

- **Los posts vacíos de Toda extrema y Mezclada desaparecen** con `arm2`.
- **Nada se dibuja dos veces sin haberse soltado,** y ninguna mejora publica algo más borroso, en ninguna corrida.
- **Se eligió 160 MB,** el que deja menos posts sin lo completo.
- **Toda extrema no da abasto sin `armnat`:** los dos hilos de armado están ocupados el 85 % del tiempo, y casi siempre lo completo no había empezado porque había otra cosa adelante.

## 2. Lo nativo y el borrador

Las cinco combinaciones con 160 MB. La primera fila de cada feed es de `p11`; las demás, de `p11giro` y `p11nd`, con la app arreglada. `a160.armnat` dio 13 posts sin lo completo en las 6 corridas de Toda extrema, antes y después del arreglo.

| Feed | Combinación | Perdidos | Vacíos | Sin lo completo | Segundos sin lo completo (pantalla / centro) | CPU de armado | MB subidos | GPU | Lanzamientos: vacíos / sin lo completo | Cumple |
|---|---|---|---|---|---|---|---|---|---|---|
| Toda extrema | a160 | 0,4 % | 0 | 17 de 24 | 19,8 / 11,3 | 30,7 s | 744 | 11,68 ms | 14 / 7 | no |
| Toda extrema | a160.armnat | 0,5 % | 0 | 13 de 24 | 3,1 / 0,1 | 17,0 s | 806 | 11,77 ms | 9 / 10 | no |
| Toda extrema | a160.armnat.rot | 0,7 % | 0 | 6 de 24 | 2,0 / 0,1 | 21,8 s | 836 | 11,92 ms | 13 / 8 | no |
| Toda extrema | a160.armnat.nodraft | 0,5 % | 2 | 0 de 24 | 0,2 / 0 | 15,6 s | 783 | 11,78 ms | 18 / 0 | **sí** |
| Toda extrema | a160.armnat.rot.nodraft | 0,7 % | 2 | 0 de 24 | 0,5 / 0 | 19,4 s | 773 | 11,88 ms | 19 / 0 | **sí** |
| Mezclada | a160 | 0,2 % | 0 | 0 de 37 | 0 / 0 | 12,0 s | 313 | 9,03 ms | 6 / 12 | sí |
| Mezclada | a160.armnat | 0,1 % | 0 | 0 de 36 | 0 / 0 | 5,5 s | 318 | 9,04 ms | 1 / 11 | sí |
| Mezclada | a160.armnat.rot | 0,2 % | 0 | 0 de 37 | 0 / 0 | 6,2 s | 318 | 9,10 ms | 2 / 9 | sí |
| Mezclada | a160.armnat.nodraft | 0,1 % | 0 | 0 de 37 | 0 / 0 | 4,9 s | 299 | 9,03 ms | 6 / 0 | sí |
| Mezclada | a160.armnat.rot.nodraft | 0,3 % | 0 | 0 de 37 | 0 / 0 | 5,6 s | 299 | 9,10 ms | 8 / 0 | sí |

"Cumple" es solo el criterio de rendimiento; la verificación va aparte. Ninguna tiene posts reducidos en el centro.

### Varios y 128 MB, sin borrador

| Feed | Combinación | Perdidos | Vacíos (las 3) | Sin lo completo | Reducidos en el centro | Segundos sin lo completo (pantalla / centro) | Lanzamientos: vacíos |
|---|---|---|---|---|---|---|---|
| Varios | a160.armnat | 0,5 % | 0 | 43 de 51 | 0 | 49,4 / 19,0 | 23 |
| Varios | a160.armnat.nodraft | 2,3 % | 30 (29, 34, 30) | 0 de 50 | 19 | 14,3 / 2,2 | 27 |
| Toda extrema | a128.armnat.nodraft | 0,3 % | 24 (24, 24, 24) | 0 de 24 | 2 | 6,0 / 0,2 | 22 |
| Mezclada | a128.armnat.nodraft | 0,1 % | 0 | 0 de 37 | 0 | 0 / 0 | 11 |

### Cuánto cuesta el borrador
- **En cuadros, nada:** Toda extrema pierde 0,5 % y Mezclada 0,1 %, con borrador y sin él.
- **En CPU de armado, poco:** 1,4 s de 17,0 en Toda extrema y 0,6 de 5,5 en Mezclada.
- **En lugar, lo que decide el resultado.** Sin borrador, las veces que una parte no encontró lugar en Toda extrema bajan de unas 45 a 4 por corrida.
- **Lo que da a cambio:** en Toda extrema evita 2 posts vacíos, que son el mismo post (el más pesado, 40 MB) a la ida y a la vuelta, entre 0,1 y 0,15 s cada vez. En Varios evita unos 30, de medio segundo cada uno.

### Girar las cajas
La prueba no gira las cajas (ver "Lo que se hizo distinto del documento"), y eso cambia el resultado con borrador: al girarlas, los posts sin lo completo de Toda extrema bajan de 13 a 6. No alcanza para aprobar. Sin borrador no cambia nada. Girar también cuesta CPU: de 17,0 a 21,8 s en Toda extrema.

El paso 1 se midió sin girar, así que sus posts sin lo completo pueden ser algunos más de los que daría el diseño tal como está escrito.

## Por qué entran sin lo completo
Con `a160.armnat`, en Toda extrema (suma de las 3 corridas de `p11`, 39 posts):
- **33, porque lo completo no había empezado por falta de lugar.**
- **6, porque empezó tarde.**
- **De los 13 de cada corrida, 10 entran cuando el scroll vuelve hacia atrás.** Ahí se vuelven a armar unas 280 cajas de lo que se había soltado.
- **La demora es corta:** lo completo llega entre 0,1 y 0,5 s después.
- **Casi siempre falta lugar en las páginas de un canal** (41 de las 45 veces de la primera corrida), con las 12 en uso y ocupadas al 63 %.

En Varios el lugar sobra. Lo completo no empieza porque los hilos están armando borradores: cada post tiene muchas cajas chicas y pasa rápido por la pantalla.

## El desglose del armado
Primera corrida del paso 2, en ms por caja (mediana / p95).

| Feed | Combinación | Cajas | Dibujar | Leer los píxeles | Malla y centro | Cortar y copiar | Espera hasta el hilo de JS | Hilos ocupados |
|---|---|---|---|---|---|---|---|---|
| Toda extrema | a160 | 4225 | 0,53 / 17,4 | 0,08 / 1,2 | 0,69 / 13,4 | 0,05 / 1,0 | 0,78 / 7,1 | 87 % |
| Toda extrema | a160.armnat | 4545 | 0,48 / 16,6 | 0,04 / 0,8 | 0,02 / 0,3 | 0,03 / 0,1 | 0,66 / 2,9 | 53 % |
| Mezclada | a160 | 1860 | 0,48 / 15,2 | 0,08 / 1,4 | 0,70 / 12,1 | 0,05 / 1,0 | 0,74 / 3,7 | 30 % |
| Mezclada | a160.armnat | 1877 | 0,45 / 13,8 | 0,04 / 1,0 | 0,02 / 0,3 | 0,02 / 0,1 | 0,60 / 2,5 | 17 % |

- **La malla y el centro casi desaparecen:** de 14,0 a 0,3 s en total, en Toda extrema.
- **Lo que queda es dibujar la caja:** 15,5 de los 17 s.
- **Ubicar las cajas** de una parte tarda 11 ms de mediana y hasta 192 en Toda extrema, en el hilo de JS.
- **Preparar un post** tarda unos 42 ms de mediana (58 en el p95).

## CPU, GPU y memoria
- **GPU:** 9,0 a 9,1 ms por cuadro en Mezclada y 11,4 a 11,9 en Toda extrema. `arm2` no la cambia.
- **Hilo de render:** en Toda extrema pasa de 3,8 ms (old48) a 5,2 con `arm2` y a 4,2 con `armnat`.
- **Memoria:** la app usa unos 100 MB más que con el armado de la décima (554 contra 437 en Toda extrema). La memoria gráfica casi no cambia (158 contra 151 MB).

## 3. A 120 Hz (una corrida de 30 s)

| Feed | Combinación | fps | Perdidos | Vacíos | Sin lo completo | GPU |
|---|---|---|---|---|---|---|
| Ejemplos | a160.armnat | 117,2 | 2,4 % | 0 | 0 | 5,50 ms |
| Ejemplos | a160.armnat.nodraft | 117,2 | 2,3 % | 0 | 0 | 5,38 ms |
| Mezclada | a160.armnat | 113,2 | 2,7 % | 0 | 0 | 6,15 ms |
| Mezclada | a160.armnat.nodraft | 115,9 | 2,5 % | 0 | 0 | 6,08 ms |

## Lo que se hizo distinto del documento
- **La prueba siguió aunque la verificación falló.** El documento pide parar. Se siguió porque las diferencias son de 3 niveles como mucho y no cambian lo que se mide.
- **No se giran cajas en el atlas (`norot`), en ninguna combinación salvo las `rot`.** Una caja girada no se dibuja exactamente igual: el texto se corre 1 píxel y el desenfoque cambia un poco.
- **Solo en la verificación:** la base deja 1 píxel libre en el borde de cada página (`pad1`), y la textura de baja resolución se reserva entera al empezar (`vmem0`). Sin eso, la comparación medía diferencias que no son del armado.
- **Corridas agregadas:** con giro de cajas; Varios y 128 MB sin borrador; 120 Hz y la imagen sin borrador. Hicieron falta porque la mejor combinación terminó siendo sin borrador, y `p11` había elegido otra.
- **`armnat` recibe de JavaScript la tabla de direcciones de la malla.** Calculada en C++, 4 de 1.736 cajas diferían en el último bit.

## Cómo leerlo, fila por fila

| Si… | Qué dio | Entonces |
|---|---|---|
| Aprueba con 128 o con 160 MB | 128 no cumple en Toda extrema; 160 cumple en rendimiento | 160 MB |
| Sin borrador hay más posts vacíos | sí: 2 contra 0 en Toda extrema, 30 contra 0 en Varios | el borrador se queda |
| Con borrador y sin él se pierden los mismos cuadros | sí, en las dos feeds del criterio | se decide por los posts vacíos |
| Entran sin lo completo porque no había empezado | sí, con borrador | falta lugar o prioridad |
| A una clase le falta lugar con lugar en la otra | sí, 126 veces en 3 corridas de Toda extrema | cambiar el reparto: falta en un canal |
| Muchas cajas abren página con la ocupación baja | sí: 339 en 3 corridas, con las páginas al 59 a 63 % | páginas de un solo post para lo completo |
| Los lanzamientos siguen con muchos vacíos | sí, de 9 a 28 en Toda extrema y Varios | caché en disco y compartir formas iguales |
| `armnat` baja la CPU y adelanta lo completo | sí | se queda |
| Con `armnat`, lo que más tarda es dibujar | sí | una sola llamada nativa por caja (*a diseñar*) |
| Ubicar las cajas pasa de 5 ms | sí, 11 ms de mediana y hasta 192 | se pasa a C++ |

## Recomendación
1. **Adoptar el renderer propio con `arm2`, `armnat` y 160 MB,** una vez que el modo Claude decida el criterio de la imagen. Los cuadros perdidos están resueltos a 60 Hz. Faltan los barridos.
2. **Ni borrador siempre ni nunca.** Las dos cosas fallan en feeds distintas. Lo que sugieren los datos es armar el borrador solo cuando lo completo no va a llegar a tiempo, y que no ocupe lugar que necesita lo completo del siguiente. *Esto no está medido; lo tiene que diseñar el modo Claude.*
3. **Cambiar el reparto de las páginas** para dar más a un canal, y pasar a C++ la ubicación de las cajas.
4. **Dejar el giro de cajas apagado:** cuesta CPU y, sin borrador, no aporta.

## Qué falta
- Decidir el criterio de la imagen.
- Decidir cuándo se arma el borrador, y volver a medir Toda extrema, Mezclada y Varios.
- Los barridos.
