# Duodécima prueba: el atlas en mosaicos

> Parte del informe de las pruebas de rendimiento de la app mobile. El índice, con todas las pruebas, está en `docs/spike-mobile-skia.md`. El código y los resultados crudos están en la carpeta de trabajo de la rama `spike/mobile-skia`, sin commitear.

22 de diciembre de 2026, Moto g84 (Adreno 619, Vulkan 1.1), por depuración inalámbrica. Son las fases `p12check` y `p12` de `tools/t3/run3.mjs`. Los resultados están en `apps/mobile/results/t12/`: las tablas en `resumen-12.md`, cada corrida en `t12-*.json` y sus `.csv`, y las capturas en `imagenes/`.
- **Condiciones:** con el cargador puesto, la batería al 100 % y unos 35 a 36,5 °C.
- **Se midió aunque la verificación no aprobó.** El diseño dice que si falla se para. Se paró, se informó y el usuario pidió medir igual.
- **Dos corridas de `arm2` terminaron sin resultado** (`extrema` r2 y `varios` r3): se cortaron en el tercer gesto, sin un error registrado, y no se sabe por qué. Se repitieron al final y salieron bien.
- **Los barridos no se corrieron,** porque la prueba no aprobó.

Nombres:
- **`arm2`:** el armado de la undécima, con `armnat`, 160 MB y borrador. **`arm3`:** el atlas en mosaicos, sin `vin`.
- **Vacíos:** posts que entran en la pantalla sin nada armado. **Sin lo completo:** los que entran con borrador.
- Salvo que se diga otra cosa, los números son la mediana de 3 corridas a 60 Hz.

## En pocas palabras
- **No aprueba,** por dos motivos: los posts vacíos en los lanzamientos (13 en Toda extrema y 35 en Varios; el máximo es 2) y la verificación de la imagen, con el criterio tal como está escrito.
- **Ningún post desapareció,** en ninguna corrida, y el armado nunca quiso soltar algo de un post que se ve.
- **Al bajar y al subir y bajar cumple todo, en las tres feeds:** ningún vacío y ninguno sin lo completo. Con `arm2`, en Toda extrema entran sin lo completo 13 de 24 al bajar y 33 de 46 al subir y bajar.
- **Mezclada cumple los tres gestos.**
- **Los cuadros perdidos cumplen en todos los gestos:** el peor es Varios al bajar, 2,3 %, que con `arm2` daba 0,5 %.
- **Los vacíos son por falta de tiempo, no de lugar:** en Toda extrema el borrador llega unos 100 ms tarde; en Varios, unos 270, y a 9 a 11 posts por corrida no les llega (corregido: ver "Revisión de los datos crudos").
- **`vin` se queda:** en Vidriera baja la GPU de 9,85 a 8,32 ms, y en Toda extrema no cambia nada.

## Verificación

| Comparación | Aprueba | Peor caso |
|---|---|---|
| La imagen, en 24 lugares | **no**, 5 de 24 afuera | 1,26 % de los píxeles; 83 niveles en un píxel |
| Las uniones, en 8 lugares con elementos girados y agrandados | **no**, 8 de 8 afuera | 4,2 % de los píxeles; 37 niveles en un píxel |
| Los mosaicos que se vuelven a usar, después de 3 minutos | sí | 0,24 % de los píxeles, 2 niveles |
| La malla partida contra la entera | sí | 17.954 cajas, ninguna mal |
| `vin`, en Vidriera y Toda extrema | sí | ningún píxel distinto |
| La página de capas contra Skia, con la feed `capas` corregida | sí | 0,005 % de los píxeles con más de 8 niveles |

El criterio es 3 niveles como mucho, en no más del 1 % de los píxeles. Lo que queda afuera:
- **Diferencias de 1 nivel.** Son casi todas. En la imagen, las de más de 1 nivel son 97 píxeles como mucho por captura; en las uniones, 52. Pasan del 1 % en dos lugares de Toda extrema y en los 8 de las uniones (del 2 al 4,2 %).
- **Píxeles sueltos con más de 3 niveles:** 6 en la imagen, en 3 lugares, y 4 en las uniones, en bordes de figuras. En 5 de los 6 de la imagen, el que desentona es el de la referencia, no el de `arm3`.
- **Rectas:** las diferencias de más de 1 nivel no forman ninguna. Las de 1 nivel dan 48, contra 0 con `arm2` como control. Se atribuyen a las rayas de las texturas, pero no se comprobó una por una.

El corredor calcula además un criterio más flexible, agregado **después** de ver los primeros datos: para el 1 % cuenta solo las diferencias de más de 1 nivel, y en las uniones acepta 2 píxeles sueltos por captura. Con ese, las uniones aprobarían y la imagen no. No se usó para el resultado.

**Se encontró y se corrigió una unión visible.** Los pedazos recortados en la CPU por la tarjeta y los que ubica el shader no caían exactamente en el mismo lugar, y quedaban píxeles sin pintar o pintados dos veces. Ahora la caja que cruza el borde de la tarjeta sale entera de la CPU.

## 1. El armado, por gesto

| Feed | Gesto | Armado | Perdidos | Vacíos | Sin lo completo | De |
|---|---|---|---|---|---|---|
| Toda extrema | bajar | `arm2` | 0,90 % | 0 | 13 | 24 |
| | | `arm3` | 0,90 % | 0 | 0 | 24 |
| | subir y bajar | `arm2` | 0,35 % | 0 | 33 | 46 |
| | | `arm3` | 0,37 % | 0 | 0 | 48 |
| | lanzamientos | `arm2` | 1,11 % | 23 | 32 | 62 |
| | | `arm3` | 0,97 % | **13** (13 / 14 / 12) | 36 | 60 |
| Mezclada | bajar | `arm2` | 0,30 % | 0 | 0 | 37 |
| | | `arm3` | 0,20 % | 0 | 0 | 37 |
| | subir y bajar | `arm2` | 0,00 % | 0 | 0 | 79 |
| | | `arm3` | 0,02 % | 0 | 0 | 77 |
| | lanzamientos | `arm2` | 0,21 % | 4 | 22 | 85 |
| | | `arm3` | 0,35 % | 0 | 25 | 85 |
| Varios | bajar | `arm2` | 0,50 % | 1 | 43 | 50 |
| | | `arm3` | 2,30 % | 0 | 0 | 50 |
| | subir y bajar | `arm2` | 0,17 % | 0 | 4 | 109 |
| | | `arm3` | 0,22 % | 0 | 0 | 107 |
| | lanzamientos | `arm2` | 0,76 % | 47 | 28 | 95 |
| | | `arm3` | 0,90 % | **35** (34 / 35 / 35) | 18 | 95 |

**Las desapariciones** dan 0 en todas las corridas, también con `arm2`: estos gestos no reprodujeron los posts que quedaban sin nada al usar la app. Lo que sí registra el contador con `arm2` son posts que se ven y bajan de lo completo al borrador: 16 o 17 por corrida al bajar en Toda extrema. Con `arm3`, ninguno.

## Por qué quedan vacíos en los lanzamientos

| | Toda extrema | Varios |
|---|---|---|
| Vacíos por corrida | 12 a 14 | 34 o 35 |
| Con cuánto adelanto se empieza a preparar el post | 144 a 263 ms | 95 a 102 ms |
| Cuánto después de entrar llega el borrador, cuando llega (registro del motor) | 83 a 131 ms | 251 a 283 ms |
| Vacíos a los que el borrador no les llega mientras se ven (registro del motor) | ninguno | 9 a 11 |
| Los hilos de armado trabajan | 60 % del tiempo | 28 % |

(Medianas de los posts vacíos de cada corrida.)
- **Es tiempo.** En Varios nunca faltó lugar. En Toda extrema las páginas de color sí se llenan (8 a 12 veces por corrida en los lanzamientos), pero eso demora lo completo: a los vacíos el borrador les llega siempre, tarde.
- **En Varios los hilos sobran:** trabajan el 28 % del tiempo. Eso apunta al hilo de JS, que prepara cada post (unos 50 ms) y reparte las cajas. Los avisos del scroll le llegan hasta 282 ms tarde.
- **En Toda extrema** pesa además el orden: el borrador del post donde va a frenar va antes que el del que está por entrar, y los hilos están ocupados con lo completo de otros posts (unos 480 ms de CPU por post), que no se interrumpe a mitad de una caja.

## CPU, GPU y memoria (al bajar)

| Feed | Armado | GPU (ms) | Capas | Principal | Vértices por cuadro | Hilo de render (ms) | CPU de armado (s) | Memoria (MB) |
|---|---|---|---|---|---|---|---|---|
| Toda extrema | `arm2` | 11,83 | 3,45 | 6,81 | 7.963 | 4,78 | 18,8 | 563 |
| | `arm3` | 11,94 | 3,51 | 6,94 | 9.106 | 5,39 | 23,6 | 587 |
| Mezclada | `arm2` | 9,03 | 1,07 | 7,12 | 3.014 | 2,09 | 6,2 | 517 |
| | `arm3` | 9,05 | 1,11 | 7,17 | 3.684 | 2,37 | 6,0 | 516 |
| Varios | `arm2` | 11,79 | 3,42 | 6,77 | 11.031 | 5,68 | 14,0 | 563 |
| | `arm3` | 12,02 | 3,49 | 6,97 | 13.344 | 6,62 | 18,3 | 574 |

- **La GPU sube 0,23 ms como mucho,** menos que los 0,5 del límite.
- **El hilo de render trabaja hasta 0,9 ms más por cuadro.** Incluye recortar en la CPU la caja entera, que no se midió por separado.
- **La CPU de armado sube** en Toda extrema y Varios: `arm3` arma lo completo de posts que con `arm2` entraban con borrador.

| Contador de `arm3` (las 3 corridas, los tres gestos) | Toda extrema | Mezclada | Varios |
|---|---|---|---|
| Quiso soltar algo de un post que se ve | 0 | 0 | 0 |
| Faltó lugar | 375 | 0 | 0 |
| Faltó un bloque para una máscara | 0 | 0 | 0 |
| Mosaicos libres, mínimo: un canal (de 1.024) / color (de 384) | 1 / 0 | 152 / 40 | 0 / 52 |
| Asignar los mosaicos: mediana / p95 / máximo (ms) | 0 / 1 / 33 | 0 / 2 / 5 | 1 / 5 / 15 |
| Calcular la plantilla (ms) | 6 | 2 | 5 |
| Avisos del scroll tarde (más de 50 ms) | 100 de 4.541 | 2 de 4.678 | 116 de 4.623 |

Con `arm2`, ubicar las cajas tardaba hasta 233 ms en Toda extrema y 583 en Varios.

## 2. Lo de adentro que cae fuera de su contenedor (`vin`)

| Feed | `vin` | GPU (ms) | Principal | Pedazos descartados | CPU de probarlos | Píxeles con la máscara en 0 |
|---|---|---|---|---|---|---|
| Vidriera | no | 9,85 | 9,00 | — | — | 34,1 % de la pasada principal |
| | sí | 8,32 | 7,37 | 122 de 189 | 0,07 ms | 21,7 % |
| Toda extrema | no | 11,97 | 6,97 | — | — | 3,1 % |
| | sí | 11,95 | 6,98 | 3 de 68 | 0,06 ms | 2,9 % |

Los píxeles con la máscara en 0 se cuentan en una corrida aparte de 10 s, sin `vhue`, porque el shader que cuenta no lo tiene.

## 3. A 120 Hz (una corrida de 30 s)

| Feed | fps | Perdidos | Vacíos | Sin lo completo | GPU (ms) |
|---|---|---|---|---|---|
| Ejemplos | 118,8 | 1,0 % | 0 | 0 | 5,38 |
| Mezclada | 115,7 | 2,2 % | 0 | 0 | 6,01 |

## Lo que se hizo distinto del documento
- **La caja que cruza la tarjeta se recorta entera en la CPU,** no solo los pedazos que cruzan (ver "Verificación").
- **Los tres gestos van seguidos en una misma corrida:** son 18 corridas en lugar de 54. Los lanzamientos duran 24 s, porque ahora son 20.
- **La feed `uniones`** es nueva: 12 posts con elementos que giran, laten y se estiran.
- **Un post cuenta como visible con un margen** de 40 dp alrededor de lo que pinta, y para soltarlo se piden 48 dp más.
- **La referencia de las capturas** no pone cajas contra el borde de la página (`pad1`): ahí el muestreo repite el borde y daba una línea falsa.

## Cómo leerlo, fila por fila

| Si… | Qué dio |
|---|---|
| Hay alguna desaparición | No hay. |
| Falta lugar en una clase | Sí, en las páginas de color de Toda extrema. No causa los vacíos. |
| Falta un bloque para una máscara | No. |
| La GPU sube más de 0,5 ms | No: 0,23 como mucho. |
| Los hilos esperan más de lo que trabajan | **Sí,** sobre todo en Varios: una cola más larga por hilo; si no alcanza, el armado sale del hilo de JS. |
| En los lanzamientos quedan posts vacíos | **Sí, por tiempo:** lo que sigue es la caché en disco y compartir formas iguales. |
| `vin` baja la GPU en Vidriera y no la sube en Toda extrema | **Sí:** se queda. |
| Quedan más del 15 % de píxeles con la máscara en 0 en Vidriera | **Sí,** 21,7 %: lo que sigue es recortar contra la caja del contenedor los pedazos que cruzan su borde. |
| Se ve alguna unión | Se vio y se corrigió. |
| No aprueba | Lo decide el modo Claude. |

## Recomendación
- **No dar por adoptado el renderer propio todavía:** la prueba no aprueba. Pero lo que falta ya no es del cuadro, sino de cuándo está listo el borrador.
- **Quedarse con `arm3` y `vin`,** y dejar `arm2`: `arm3` cumple todo al bajar y al subir y bajar, y mejora los vacíos de los lanzamientos en las tres feeds.
- **Para los lanzamientos,** empezar por el hilo de JS: en Varios los hilos de armado están libres el 72 % del tiempo, así que hacer más barato el dibujo no alcanza.

## Revisión de los datos crudos
Hecha por el modo Claude el 22 de diciembre, con los `t12-*.json`, los `.csv` y el código de `arm3.js`. Corrige tres cosas del informe, ya cambiadas arriba:
- **Cuánto tarda el borrador en Varios.** El informe decía 140 a 147 ms. Salía del registro del armado, que no reconoce los posts que se empiezan a preparar más de 50 ms después de entrar, justo los más atrasados. El motor, cuadro por cuadro, da 251 a 283 ms de mediana y hasta 431.
- **A cuántos no les llega.** Decía 19 a 22, por lo mismo. Son 9 a 11 por corrida.
- **El orden.** Decía que lo completo de los posts que se ven va antes que el borrador del que viene. En `tasks()`, los borradores de los dos posts más cercanos van antes que cualquier completo; lo que pasa adelante es el borrador del post donde va a frenar.

El mismo registro, además, pisa la hora del primer borrador si se suelta y se vuelve a armar: en Toda extrema hace parecer que 2 o 3 posts estuvieron vacíos casi 1 s. Según el motor, ninguno pasó de 184 ms.

| Lanzamientos, por corrida | Toda extrema `arm2` | Toda extrema `arm3` | Varios `arm2` | Varios `arm3` |
|---|---|---|---|---|
| Vacíos | 20 / 23 / 25 | 13 / 14 / 12 | 49 / 47 / 47 | 34 / 35 / 35 |
| Más de 100 ms sin borrador | 18 / 21 / 22 | 4 / 6 / 9 | 44 / 43 / 44 | 31 / 30 / 32 |
| Más de 250 ms | 17 / 19 / 20 | 0 / 0 / 0 | 36 / 37 / 36 | 23 / 21 / 22 |
| Suma del tiempo sin borrador (s) | 8,4 / 9,6 / 9,8 | 1,1 / 1,4 / 1,4 | 20,4 / 20,7 / 20,8 | 9,9 / 9,5 / 9,9 |

**La causa en Varios es el ritmo.** Durante un lanzamiento entra un post cada 120 ms, más o menos, y los borradores salen uno cada 170: unos 50 de preparar el post, 5 de la plantilla y unos 115 de sus 135 cajas. Esas cajas suman unos 85 ms de CPU, que entre los dos hilos serían 43. La diferencia es la espera entre caja y caja: cada una vuelve al hilo de JS, que elige la siguiente. Es una deducción: lo que cuesta cada vuelta no se midió.

**Un post sin armar en el centro deja también sin Fondo a toda la pantalla** (`fondo()` en `SpikeVk.h`): no se dibuja nada si falta el programa de alguno de los dos posts entre los que se transforma.

**La imagen.** Contando solo las diferencias de más de 1 nivel, la peor captura tiene 97 píxeles (el 0,004 %), y los de más de 3 niveles son 3 como mucho por captura.

## Qué se decidió
Los criterios nuevos, lo que se queda y lo que sigue están en "Lo que se decidió después" de la "Duodécima prueba de rendimiento" y en "Los lanzamientos: que el borrador llegue a tiempo", en `docs/tecnologia.md`. Lo mide la decimotercera prueba.
