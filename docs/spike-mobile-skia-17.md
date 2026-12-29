# Decimoséptima prueba: el tiempo de más al deslizar y la transformación por pasos

> Parte del informe de las pruebas de rendimiento de la app mobile. El índice, con todas las pruebas, está en `docs/spike-mobile-skia.md`. El código y los resultados crudos están en la carpeta de trabajo de la rama `spike/mobile-skia`, sin commitear.

29 de diciembre de 2026, Moto g84 (Adreno 619, Vulkan 1.1). Son las fases `p17check` (la verificación) y `p17` (las mediciones) de `tools/t3/run3.mjs`. Los resultados están en `apps/mobile/results/t17/`: las tablas en `resumen-17.md` y cada corrida en `t17-*.json` y sus `.csv`.

## En pocas palabras
- **El tiempo de más sale sobre todo de ventanas de Android que se redibujan al deslizar.** Con la lista quieta (`vrecorre`) baja de 1,9–2,0 ms a cerca de 0,5, y los cuadros perdidos, de 30 a 19 % en 2 de los 3 pares (24 % en el otro).
- **No es solo la lista: la barra de navegación de Android también se redibuja,** unas 102 veces por segundo, igual que la lista.
- **`vpasos` y `vquieto` cumplen para quedarse.** Bajan la GPU 0,49 ms o más en los cuadros con transformación, en los 3 pares de Toda extrema y en el de Varios.
- **A 90 Hz las feeds pesadas no cumplen:** con todo junto pierden 8,4 % (Toda extrema) y 7,8 % (Varios); el límite es 5 %.

## 0. Verificación: aprueban las dos
8 lugares a mitad de una transformación, en Toda extrema, Varios, Mezclada y Ejemplos (32 por opción).

| Opción | Resultado | Límite |
|---|---|---|
| `vquieto` | 0 píxeles distintos (ver abajo un lugar que se repitió) | 0 |
| `vpasos`, sola y con `vquieto` | 1,1 niveles de diferencia media como mucho en las zonas desenfocadas; nada afuera | 2, y nada afuera |

- **Un lugar de Varios se repitió:** la base varió contra sí misma (10 píxeles, de a 1 nivel) y `vquieto` 5. En 3 repeticiones dio 0 siempre, en las dos.
- **"Nada afuera" se comprobó en poca pantalla:** en casi todos los lugares las figuras que se transforman la tapan entera. Donde `vpasos` trabaja y queda algo afuera son dos lugares de Mezclada, con el 2 y el 6 % de la pantalla.
- **Una figura nítida en uno de los dos posts no usa pasos** (con desenfoque 0 no hay grilla) y sigue en vivo. Pasa en Mezclada y en los Ejemplos; en los lugares verificados de Toda extrema y Varios, no.

## 1. El tiempo de más al deslizar
Lo que sobra es el tiempo entre cuadros menos la GPU, en los tramos de 24 cuadros con la GPU por encima de un cuadro.

| Par | Sobra: normal → `vrecorre` | Perdidos | GPU |
|---|---|---|---|
| Toda extrema 1 | 1,90 → 0,98 ms | 29,6 → 23,9 % | 9,95 → 10,01 ms |
| Toda extrema 2 | 1,96 → 0,47 ms | 29,9 → 19,1 % | 9,94 → 9,84 ms |
| Varios | 2,03 → 0,53 ms | 30,3 → 19,1 % | 9,94 → 9,76 ms |

- **El 0,98 sale de la primera mitad de esa corrida** (1,42 ms; en la segunda, 0,46). No se sabe por qué. En las otras cinco corridas de 120 Hz con `vrecorre` da entre 0,38 y 0,53, y a 90 Hz, 0,44 y 0,64.
- **Según la regla, "las vistas son una parte":** queda alrededor de medio milisegundo, y con la feed quieta casi no sobra nada (0,04 a 0,13 en la decimosexta).

**Qué dibuja en cada traza** (5 s, Toda extrema, veces por segundo):

| Quién | Scroll normal | `vrecorre` |
|---|---|---|
| Nuestro renderer | 83 | 102 |
| La ventana de la app (la lista transparente) | 102 | 0 |
| **La barra de navegación de Android** | **102** | **42** |
| Android componiendo la pantalla con la GPU | 0 | 0 |

- **`vrecorre` también frena la barra,** así que la mejora no es toda de la lista. Si las dos ventanas cuestan parecido (*inferido, no medido*), cada una pesa cerca de 1 ms por cuadro, y los 42 dibujos por segundo que le quedan a la barra alcanzan para explicar el medio milisegundo que falta.
- **No se sabe por qué se redibuja la barra.** El celular no informa cuánta GPU usa cada proceso.

## 2. La transformación por pasos
`vpasos` con `vquieto`, contra la base, al bajar a 120 Hz.

| Par | GPU con transformación | GPU de todos los cuadros | Perdidos |
|---|---|---|---|
| Toda extrema 1 | 10,48 → 9,99 ms (−0,49) | 9,87 → 9,68 | 29,5 → 28,5 % |
| Toda extrema 2 | 10,51 → 9,85 ms (−0,66) | 9,94 → 9,58 | 29,6 → 27,3 % |
| Toda extrema 3 | 10,79 → 9,75 ms (−1,05) | 10,21 → 9,51 | 32,3 → 26,8 % |
| Varios | 10,21 → 9,71 ms (−0,49) | 9,98 → 9,59 | 30,5 → 25,5 % |

- **El par 3 puede estar inflado:** su base salió más lenta que las otras dos. Sin él, la conclusión es la misma.
- **Con la feed quieta entre dos posts ya no se desenfoca nada:** antes, en el 100 % de los cuadros; ahora, en ninguno. La GPU baja de 0,7 a 1,7 ms.
- **Armar los pasos encarece esos cuadros:** entre 0,8 y 1,1 ms sobre los de al lado, y a 120 Hz pierden de 5 a 12 puntos más. Quedan a la altura de los cuadros con transformación de la base (de −0,3 a +0,2 ms), y en toda la corrida el p95 y el p99 de la GPU bajan. Por eso no se cuenta como un pico, pero **el documento no dice cuánto es un pico y queda a criterio:** con el umbral que traía el corredor (1 ms sobre los de al lado), Varios se pasa por 0,02.
- **Se puede suavizar:** hoy se arman unos 4 pasos por cuadro; de a menos, cada cuadro pagaría menos. *Sin probar.*

## 3. Todo junto, y 90 Hz
Una corrida de cada una. "Todo junto" es `vpasos` y `vquieto` con `vrecorre`, o sea, hasta dónde se llegaría si nada de la lista se redibujara.

| Feed | Variante | Hz | GPU | Perdidos |
|---|---|---|---|---|
| Toda extrema | base (pasos 1 y 2) | 120 | 9,9 a 10,2 ms | 29,5 a 32,3 % |
| | todo junto | 120 | 9,16 ms | 13,7 % |
| | base | 90 | 11,15 ms | 14,5 % |
| | todo junto | 90 | 10,66 ms | **8,4 %** |
| Varios | base (pasos 1 y 2) | 120 | 9,9 a 10,0 ms | 30,3 y 30,5 % |
| | todo junto | 120 | 9,29 ms | 14,9 % |
| | base | 90 | 11,10 ms | 14,7 % |
| | todo junto | 90 | 10,74 ms | **7,8 %** |

- **A 90 Hz la GPU tarda más que a 120 con los mismos posts.** Probablemente el celular le baja la frecuencia al tener más tiempo por cuadro (*no comprobado*). La simulación de la decimosexta no lo tenía en cuenta, y por eso esperaba de 1 a 2 % de cuadros perdidos.

## Qué se queda

| Parte | Regla | ¿Cumple? |
|---|---|---|
| `vpasos` | 0,2 ms menos en los 3 pares, sin perder más cuadros ni picos al armar | sí, con la salvedad de los picos |
| `vquieto` | pasa la verificación y quieta casi no desenfoca | sí |
| 90 Hz en las feeds pesadas | menos del 5 % en las dos | **no** |


## Recomendación
> **Lo que se decidió después** (29 de diciembre de 2026, el usuario): se adoptan `vpasos` y `vquieto`, las dos encendidas por defecto en la app de prueba. Los puntos 2 y 3 siguen sin decidir.

1. **Adoptar `vpasos` y `vquieto`.**
2. **Antes de diseñar el scroll sin vistas, probar con la barra de navegación oculta.** Es una prueba corta (un par en cada feed y una traza) y dice cuánto pesa la barra. Si pesa la mitad, parte de la mejora se consigue sin rehacer el scroll. Ocultarla en la app es una decisión de producto.
3. **No contar con 120 ni con 90 Hz en las feeds pesadas:** aun sin la lista, ninguna de las dos llega al 5 %. Según la regla de la prueba, queda limitar los elementos o aceptar 60 Hz en esas feeds.

## Cómo se midió, y qué fue distinto del documento
- **Condiciones:** desenchufado, de 83 a 72 % de batería y de 29,3 a 31,7 °C. Las otras apps cerradas, a pedido (no se comprobó cuáles). 22 corridas, 2 de ellas para las trazas, y 4 cortas de calentamiento que no cuentan.
- **Con `vrecorre` se siguen haciendo los arrastres** aunque la lista no se mueva, para que el celular suba las frecuencias igual.
- **La verificación se hizo dos veces.** En la primera la app armaba el atlas de nuevo para cada opción, y eso solo ya cambiaba píxeles de a 1 nivel, también en la base contra sí misma. La que vale arma el atlas una vez por feed y cambia solo la opción (`mismo=1`). Se agregaron Mezclada y Ejemplos.
- **La conexión fue por un puerto fijo (5555):** el Wi-Fi del celular se reconectaba y Android apagaba la depuración inalámbrica. Ninguna corrida que cuenta se cortó.
- **Para volver a mirar los datos:** `node tools/t17/revisar.mjs` (los picos y lo que sobra por tramo) y `python tools/t17/marcas.py <traza>` (quién dibuja).
