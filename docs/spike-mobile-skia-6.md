# Sexta prueba: recortes con máscara y capas antes del cuadro

> Parte del informe de las pruebas de rendimiento de la app mobile. El índice, con todas las pruebas, está en `docs/spike-mobile-skia.md`. El código y los resultados crudos están en la rama `spike/mobile-skia`.

12 y 13 de diciembre de 2026, Moto g84, por depuración inalámbrica y con el cargador puesto, con la batería al 100 %. La temperatura estuvo entre 38,2 y 39,7 °C, más alta que en la quinta prueba (de 32,4 a 34,5 °C). Son 26 corridas de 30 s a 60 Hz, más la verificación y dos trazas. Es la fase `p6` de `tools/t3/run3.mjs`. Los resultados están en `apps/mobile/results/t6/` de la rama `spike/mobile-skia`, con las tablas completas en `resumen-6.md`, las imágenes de la verificación en `imagenes/` y las trazas al lado. Todo corre sobre `inc`, sin el hilo propio (**ui**) y con él (**hilo**); **los tres** son `mclip`, `cardsh` y `prelayer` juntos.

Hubo dos corridas anteriores que pararon en la verificación (en `results/t6-fallo1` y `results/t6-fallo2`). Ver "El error de las capas anidadas" y "Los dos píxeles que llevaron al criterio nuevo".

## En pocas palabras
- **No aprueba.** Con los tres, Toda extrema llega a 46,6 fps sin el hilo propio (22,3 % perdidos) y Varios a 48,7. Mezclada y los Ejemplos siguen en 59,8 fps. Los barridos no se corrieron.
- **`prelayer` es lo que más rinde.** Sola, baja la GPU de 16,4 a 11,1 ms en Toda extrema sin el hilo propio (el p95, de 26,2 a 12,4 ms), más de lo que bajaba `nolayers` en la quinta prueba. También baja la CPU del cuadro 3,5 ms. Da +8,0 fps en Toda extrema y +5,7 en Varios.
- **`mclip` sirve, pero a medias.** Sola da +8,1 fps en Toda extrema y +4,1 en Varios, y baja la CPU del cuadro 2,9 ms (sin los recortes, en la quinta prueba, bajaba 4,4). Las tandas con un recorte con máscara cuestan la mitad que las de un recorte geométrico.
- **`cardsh` empeora: sube la GPU de 5,2 a 6,4 ms** en todas las corridas, y le saca de 0,3 a 3,3 fps a cada una. Por eso los tres juntos rinden menos que `mclip` o `prelayer` solas en Toda extrema: la GPU de los tres (15,5 ms) es la de `prelayer` más lo que agrega `cardsh`. **`mclip` y `prelayer` juntas, sin `cardsh`, no se midieron**: es lo primero que hay que medir.
- **Lo que limita ahora es la GPU.** Con los tres y sin el hilo propio, el hilo de UI está trabajando solo el 53 % del tiempo, y en `sn.render` duerme el 73 % esperando a la GPU (`eglSwapBuffers`, 7,5 ms por cuadro).
- **El hilo propio sigue sin convenir**: con los tres, Toda extrema llega a 40,3 fps, y espera 9,9 ms por cuadro un búfer libre.
- **La verificación aprueba entera** (72 comparaciones de la imagen), con el criterio que se definió después de las dos corridas que pararon.

## Verificación
- **La cuenta en C++** da lo mismo que `animOut()`: 0 fallos en 600 casos, con una diferencia máxima de 1,3 × 10⁻⁴. **El reordenamiento** no cambia la imagen en 18 lugares.
- **La imagen**: la misma pantalla, con el mismo tiempo y el mismo scroll, en Mezclada, Toda extrema y Varios, a 10 %, 45 % y 80 % del scroll, sin y con el hilo propio. Cada feed y modo corre con la app recién abierta, porque hacer todo de una vez agotaba la memoria del celular.

| Comparación | Criterio | Aprueba | Peor caso |
|---|---|---|---|
| `inc` contra `inc` + `mclip` | como mucho 0,5 % de los píxeles con más de 8 niveles | 18 de 18 | 0,024 %; el máximo es 65 niveles, en bordes |
| `inc` contra `inc` + `cardsh` | ídem | 18 de 18 | 0,015 % |
| `inc` contra `inc` + `prelayer` | ídem | 18 de 18 | 1 píxel con 33 niveles (Varios a 10 %); 0 % |
| `inc` + `mclip` contra `inc` + `mclip` + `prelayer` | 1 nivel como mucho; en las capas anidadas, 2 | 18 de 18 | 2 niveles, siempre dentro de las capas anidadas; fuera, ningún píxel distinto |

**Cómo se ubican las capas anidadas:** al dibujar cada captura se anota el rectángulo en pantalla de cada capa que tiene otra capa adentro, se resuelva como se resuelva. En la imagen de la diferencia, esas zonas salen en verde oscuro. **En estas feeds ese rectángulo casi siempre es el post entero**, porque el grupo de afuera lo cubre: ocupa del 42 % al 97 % de la pantalla en Mezclada y el 100 % en Toda extrema y en Varios. Por eso la regla de 1 nivel fuera de las anidadas casi no se puso a prueba. Si se quiere probarla, hace falta una feed con capas sueltas, sin otra adentro.

### El error de las capas anidadas (arreglado)
En la primera corrida, `prelayer` fallaba en Mezclada a 10 % y a 80 %: del 2,7 % al 4,1 % de los píxeles difería en más de 8 niveles, con un máximo de 96. Pasaba en el post de Eli Ortiz, que tiene capas una dentro de otra: un grupo con `blink` que tiene adentro una figura, con un corazón con `blink` adentro y una textura adentro del corazón. La de afuera se arma en la otra página de capas y usa la de adentro como una caja.

![Antes del arreglo: con inc (izquierda), con prelayer (centro) y la diferencia (derecha; rojo, más de 8 niveles)](spike-mobile-skia/sexta-antes-del-arreglo.png)

- **La causa:** la de afuera lee la otra página con una imagen prestada (`BorrowTextureFrom`). Por eso Skia no sabe que depende de ella y puede ejecutar la lectura antes de lo que se dibujó en esa página. La de afuera mostraba entonces lo que había antes en la página, no la capa de adentro.
- **Cómo se confirmó** (Mezclada, mayor diferencia a 10 %, 45 % y 80 %):

  | Con `prelayer` y… | 10 % | 45 % | 80 % |
  |---|---|---|---|
  | nada | 39 | 1 | 96 |
  | sin la opacidad por vértice | 39 | 1 | 96 |
  | sin armar capas antes (todo con `saveLayer`) | 0 | 0 | 0 |
  | sin anidar: la de afuera va con `saveLayer` | 1 | 1 | 2 |
  | mandando cada página a la GPU después de cada capa | 1 | 1 | 2 |

- **El arreglo:** antes de armar una capa que tiene adentro otra armada en la otra página, se manda esa página a la GPU, solo si tiene algo dibujado sin mandar. Pasa de 0,5 a 2,9 veces por cuadro ("mandadas antes", en la tabla de capas de `resumen-6.md`).

### Los dos píxeles que llevaron al criterio nuevo
Con el error arreglado, la segunda corrida paró por dos píxeles, que llevaron al criterio de la tabla de arriba (ver "Sexta prueba de rendimiento" en `docs/tecnologia.md`):
- **2 niveles en las capas anidadas.** Con `prelayer`, la opacidad del contenedor viaja en el color de cada vértice, que tiene 8 bits por canal. Con dos capas, los dos redondeos se suman.

  ![Mezclada a 80 %: con inc (izquierda), con prelayer (centro) y la diferencia (derecha; amarillo, 2 niveles; azul, 1)](spike-mobile-skia/sexta-2-niveles.png)
- **33 niveles en la punta de un recorte geométrico**, solo sin `mclip`. Lo de adentro de la capa tiene un `clipPath` con antialias, y en la página de capas se rasteriza corrido un número entero de píxeles, así que el antialias de ese píxel cae distinto. Con `mclip`, el recorte es una máscara y no aparece.

  ![Varios a 10 %: con inc (izquierda), con prelayer (centro) y la diferencia (derecha; rojo, más de 8 niveles)](spike-mobile-skia/sexta-esquina.png)

## 1. Cada cambio (60 Hz)
fps (perdidos) · GPU media / p95 · CPU del cuadro, en ms. CPU del cuadro: sin el hilo propio, grabar en el hilo de UI y reproducir en `renderToCanvas`; con él, vértices y tandas, dibujar y swap.

| Opción | Extrema, ui | Extrema, hilo | Varios, ui | Varios, hilo |
|---|---|---|---|---|
| `inc` | 42,8 (28,7 %) · 16,4 / 26,2 · 17,3 | 37,8 (37,0 %) · 16,3 / 27,7 · 18,1 | 42,1 (29,8 %) · 14,4 / 16,6 · 17,8 | 38,8 (35,3 %) · 14,9 / 17,8 · 19,5 |
| `mclip` | **50,9** (15,2 %) · 15,7 / 25,0 · 14,4 | 41,0 (31,6 %) · 15,4 / 26,8 · 16,0 | 46,2 (22,9 %) · 13,4 / 15,9 · 15,9 | 38,0 (36,6 %) · 14,8 / 21,9 · 19,0 |
| `cardsh` | 41,4 (31,0 %) · **22,8** / 35,3 · 17,7 | 37,5 (37,4 %) · **21,5** / 34,2 · 15,6 | 38,8 (35,3 %) · **19,8** / 27,9 · 19,1 | 36,1 (39,8 %) · **20,1** / 28,5 · 18,4 |
| `prelayer` | **50,8** (15,4 %) · **11,1** / 12,4 · 13,8 | 37,4 (37,6 %) · 14,2 / 17,7 · 19,0 | **47,8** (20,3 %) · **10,5** / 11,8 · 15,1 | 36,6 (38,9 %) · 15,2 / 24,3 · 20,9 |
| los tres | 46,6 (22,3 %) · 15,5 / 17,5 · 14,8 | 40,3 (32,8 %) · 17,9 / 22,0 · 12,5 | **48,7** (18,9 %) · 14,5 / 15,8 · 14,0 | 38,8 (35,3 %) · 17,7 / 20,8 · 14,5 |

- **`inc` rinde menos que en la quinta prueba** (Toda extrema sin el hilo propio: 42,8 fps contra 47,2). La app es la misma con las opciones apagadas. Lo más probable es la temperatura, 5 °C más alta; las comparaciones de esta prueba son entre corridas seguidas, en las mismas condiciones.
- **Recortes:** con `mclip`, los recortes de forma pasan de geométricos a máscara (de 47 a 33 por cuadro en Toda extrema, porque los anidados se juntan) y las letras dejan de usar capa (13 por cuadro). Las llamadas bajan de 100 a 86 y las otras superficies de 41 a 27. Con el hilo propio, las tandas con un recorte de forma bajan de 2,1 a 1,1 ms por cuadro en Toda extrema, pero en Varios suben de 1,9 a 2,4 ms.
- **Tarjeta:** con `cardsh`, las tandas con el recorte de la tarjeta bajan de 3,6 a 0,4 ms con el hilo propio, así que en la CPU sí rinde. El costo está en la GPU: lo más probable es que el shader se evalúe en cada píxel de cada tanda dentro de la tarjeta, y en estas feeds eso cubre casi toda la pantalla varias veces.
- **Capas:** con `prelayer`, sin el hilo propio, se arman antes 18 capas por cuadro en Toda extrema y 30 en Varios, y quedan con `saveLayer` 4 y 3 que no entran en la página. La pasada de antes del cuadro tarda de 1,5 a 3,3 ms. Ninguna se resolvió por vértice. **Con el hilo propio no entran 12 en Toda extrema y 20 en Varios**, con las páginas mucho más ocupadas (el área usada equivale al 97 % y al 118 % de una página, contra el 36 % sin el hilo propio): ahí `prelayer` no rinde.
- **Los tres, con el hilo propio,** dan la CPU del cuadro más baja (12,5 ms en Toda extrema), pero la GPU sube y el hilo espera 9,9 ms por cuadro un búfer libre.

## 2. Que no empeore lo que ya anda (sin el hilo propio)
| Feed | `inc` | los tres |
|---|---|---|
| Ejemplos | 59,9 fps (0,2 %) · GPU 8,1 ms · CPU 4,0 ms | 59,8 fps (0,3 %) · GPU 8,8 ms · CPU 3,3 ms |
| Mezclada | 59,0 fps (1,7 %) · GPU 10,1 ms · CPU 5,7 ms | 59,8 fps (0,3 %) · GPU 8,7 ms · CPU 2,9 ms |

**La pantalla en Varios:** con los tres y sin el hilo propio, la app cuenta 48,7 fps, la pantalla consultada cada 0,3 s 48,6 y FrameTimeline 48,5 (1164 cuadros presentados en 24 s, ninguno descartado y 265 con la app tarde). La consulta cada 0,3 s no pierde cuadros: la diferencia de la quinta prueba no volvió a aparecer.

## 3. Trazas (Toda extrema, los tres, 60 Hz)
- **Sin el hilo propio:** el hilo de UI está trabajando el 53 % del tiempo. `sn.render` tarda 9,6 ms por cuadro y duerme el 73 %: espera a la GPU en `eglSwapBuffers` (7,5 ms por cuadro), y lo despierta el driver. Grabar el cuadro (`sn.vertices+tandas`) lleva 4,9 ms, la pasada de antes del cuadro (`sn.capasAntes`) 1,8 ms y mandar las páginas 1,7 ms. En la quinta prueba el hilo trabajaba el 93 % del tiempo: el cuello de botella pasó de la CPU a la GPU.
- **Con el hilo propio:** `sn.cuadro` tarda 20 ms y trabaja el 44 %. Espera 9,9 ms por cuadro un búfer libre (`dequeueBuffer`) y mandar las otras páginas le cuesta 4,8 ms.

## Dos corridas se cayeron y se repitieron
Toda extrema y Mezclada con `inc` solo, sin el hilo propio, se cerraron al empezar, en las dos con un error de React Native Skia, no del código de la prueba. Una se cayó al presentar el cuadro en el hilo principal (`OpenGLWindowContext::present`, puntero nulo) y la otra cuando el recolector de Hermes liberó un `JsiSkCanvas` desde otro hilo. Hay caídas parecidas del 10 y del 12 de diciembre, antes de estos cambios. Se repitieron y terminaron bien.

## Recomendación (sexta prueba)
Según "Cómo leerlo" de la sexta prueba:
- **`prelayer` se queda**: la GPU baja más que con `nolayers` y el p95 baja a la mitad.
- **`mclip` se queda, pero lo caro de los recortes no se fue entero**: la CPU baja 2,9 ms, no de 4 a 8, y con el hilo propio las tandas con máscara todavía cuestan. Es el caso de "la CPU baja poco": el recorte dentro de la tanda, con `SkMesh`, sigue siendo el paso siguiente para la CPU.
- **`cardsh` no se queda**: baja la CPU con el hilo propio, pero sube la GPU de 5,2 a 6,4 ms, y ahora la GPU es lo que limita.
- **Lo que no entra en la página de capas** (4 por cuadro sin el hilo propio, de 12 a 20 con él): una página más grande o una segunda.
- **Lo próximo a medir** son `mclip` y `prelayer` juntas, sin `cardsh`, en Toda extrema y Varios sin el hilo propio. Si la GPU queda como la de `prelayer` sola (11 ms) y la CPU baja con `mclip`, podría llegar cerca de los 60 fps. Con eso se decide si hacen falta los barridos y el recorte dentro de la tanda. Lo decide el modo Claude.
- La tecnología todavía no queda decidida y tampoco hay límite por post: Toda extrema no llegó a 60 fps.

## Qué falta
- Medir `mclip` + `prelayer` sin `cardsh`.
- Saber por qué, con el hilo propio, se usa mucho más área de las páginas de capas (en Toda extrema, el 97 % de una página contra el 36 % sin él, con la misma feed).
- Probar la regla de 1 nivel fuera de las capas anidadas con una feed que tenga capas sueltas.
- Ver la imagen con `mclip` y `prelayer` contra la web.
- Las caídas de React Native Skia al empezar una corrida, que también aparecían antes.
