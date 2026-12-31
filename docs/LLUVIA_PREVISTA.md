# Lluvia prevista por cantón

En «Tu provincia» la app muestra cuánta lluvia se espera hoy y mañana en cada cantón. Es un pronóstico, no una alerta oficial, y lo dice junto al dato. Cada día trae un mapa solo de lluvia y su lista debajo. No sale en el mapa de la emergencia. Propuesta e integración: Polimétrica.

## De dónde sale

- [Open-Meteo](https://open-meteo.com/), modelo del centro europeo ECMWF (`ecmwf_ifs025`). Es gratis para uso no comercial, no pide clave y su licencia es [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.es): hay que enlazarlo e indicar que los niveles los pusimos nosotros.
- `server/rainForecast.ts` pide los 222 cantones en una sola consulta, como mucho cada 3 horas y solo si alguien abre la app. Las visitas leen lo guardado.
- El total de cada día (`mm`) se suma aquí con las 24 horas de Ecuador, de medianoche a medianoche. No se usa el total diario de Open-Meteo (`precipitation_sum`): con este modelo no corresponde al día de Ecuador y puede pasar la lluvia de una noche al día siguiente. Por eso se pide un día más de los que se guardan: la última hora de un día viene en la primera del siguiente.
- `GET /api/public/rain-forecast` entrega hoy y mañana, con la fecha de Ecuador. `valid_until` dice hasta cuándo se puede mostrar.

## Cuándo no se muestra nada

- Open-Meteo no responde y lo guardado ya tiene 4 horas. Tras un fallo se reintenta a los 15 minutos.
- Falta un cantón, una hora o un valor, o llega un valor imposible. Los restos negativos del cálculo, como -0,03 mm, cuentan como cero.
- El teléfono se quedó sin conexión y el dato venció o cambió el día.

## En qué parte del día

Al elegir una provincia en «Lluvia», la app dice si se espera más de madrugada, en la mañana, en la tarde o en la noche. Si se toca un cantón, lo dice de ese cantón.

- La ruta reparte los milímetros del día en `parts`, de 6 en 6 horas, y las cuatro partes suman el total del día. No se muestra hora por hora: el modelo calcula cada 3 horas y sería prometer de más. Por eso dice «Hora aproximada».
- Cada valor de Open-Meteo es la lluvia de la hora anterior: el de las 07:00 cuenta de 06:00 a 07:00.
- De hoy cuenta solo lo que falta del día. Las partes que llegan al menos al 80 % de la más fuerte se nombran juntas.
- No sale si se espera menos de 1 mm en cada parte o si queda una sola parte del día. El resto del pronóstico sigue igual.
- Las barras no usan los colores del INAMHI: esos niveles son para la lluvia de todo un día.

## Niveles

Salen de la tabla «Cantidad estimada de precipitación diaria» de la [Advertencia N.º 94 del INAMHI](https://www.inamhi.gob.ec/pronostico/advertencia.pdf), en milímetros al día:

| Región | Medio | Alto | Muy alto |
|---|---|---|---|
| Litoral e Insular | 10 a 18 | 19 a 41 | desde 42 |
| Interandina | 8 a 11 | 12 a 27 | desde 28 |
| Amazonía | 22 a 31 | 32 a 54 | desde 55 |

- La tabla usa enteros: el valor se redondea antes de comparar.
- La región se decide por provincia. Santo Domingo de los Tsáchilas va con el Litoral. Un cantón bajo de una provincia de la Sierra usa los cortes de la Sierra, que son más exigentes: puede salir con un nivel mayor, no menor.
- El nivel «crítico» del INAMHI no se usa: también supone vientos y rayos, y este dato solo trae lluvia.
- Por debajo de «medio» no hay etiqueta de nivel, y la app dice que poca lluvia no significa que no haya peligro.

## El mapa

- `src/public/rainMap.ts` dibuja los cantones de la provincia elegida con los mismos límites del mapa de la emergencia (de 6 a 47 KB, solo esa provincia). Es un dibujo: no pide mosaicos ni claves.
- Los colores son los de la tabla del INAMHI: amarillo, naranja y rojo. Por debajo de «medio» va en gris, y se explica. Están en `src/public/design/tokens.css` (`--pub-rain-*`).
- La lista de abajo dice lo mismo con palabras: nadie depende del color.
- Si falta el dato de un cantón o no llegan los límites, no hay mapa y queda la lista. Un cantón sin dato nunca se pinta como si lloviera poco.

## Con las alertas del INAMHI

Si hay una alerta vigente que alcanza la provincia, sale antes que el pronóstico. Mientras no se sabe si la hay, el pronóstico espera. Si la última lectura del canal del INAMHI tiene más de una hora, la app lo dice y enlaza su página.

## Lo que hay que saber

- El modelo trabaja con cuadros de unos 25 km y se consulta el centro de cada cantón. Por eso la app muestra el rango del nivel y no los milímetros de cada cantón, que solo van en la ruta. No sirve para saber qué pasa en un barrio.
- El INAMHI reemplaza ese PDF con cada advertencia. Si cambia la tabla, los cortes se actualizan en `src/data/rainLevels.ts`.

Seguridad: dirección fija, sin seguir redirecciones, 6 segundos y 1 MB como máximo, y un solo pedido a la vez. El navegador no habla con Open-Meteo.

Pruebas: `tests/lluvia-prevista.test.ts`, `tests/mapa-de-lluvia.test.ts` y el guion PUB-22. Ninguna necesita internet.

## Líneas y nombres del dibujo

- Al marcar un cantón se dibuja solo su contorno, sin las parroquias de adentro.
- El grosor de las líneas es el mismo en un teléfono y en una computadora.
- Primero lleva nombre la capital de la provincia y luego los cantones donde más llueve. Si un nombre no cabe sin tapar a otro, no sale en el dibujo, pero sí en la lista.
