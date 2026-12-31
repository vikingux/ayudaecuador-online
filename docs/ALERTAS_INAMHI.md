# Alertas automáticas del INAMHI

La app lee sola las alertas del INAMHI y las muestra en «Alertas» con su zona en el mapa. Aparecen cuando el INAMHI las publica y se quitan cuando vencen. Nadie tiene que escribirlas ni cerrarlas. Propuesta e integración: Polimétrica.

## De dónde salen

- Canal público del INAMHI, en formato CAP 1.2 y de dominio público: <https://cap-sources.s3.amazonaws.com/ec-inamhi-es/rss.xml>. Es gratuito y no pide clave.
- `server/inamhiAlerts.ts` lo lee como mucho cada 10 minutos y solo si alguien abre la app. Si falla, reintenta a los 5 minutos y sigue mostrando lo último que leyó.
- `GET /api/public/inamhi` entrega los avisos vigentes. Con la app abierta, la lista se vuelve a pedir cada dos minutos. `checked_at` dice cuándo fue la última lectura completa.

## Qué se muestra

- **Un aviso, no once.** El INAMHI publica un mismo aviso como varias alertas, una por zona y severidad. Se juntan las que tienen el mismo texto y vencimiento. Si una zona viene con dos severidades, queda la mayor.
- **Las provincias salen de la zona dibujada**, no del texto, que nombra casi todas. Una provincia cuenta cuando la intersección entre la zona CAP y el conjunto de polígonos cantonales de una provincia cumple al menos uno de estos criterios: cubre el 1 % o más del área de la provincia, o cubre el 10 % o más del área de esa zona CAP. Se agregan cantones sin doble contabilizar áreas superpuestas, se conservan componentes de multipolígonos y se descuentan huecos interiores; el contacto exclusivo de bordes no cuenta.
- CAP expresa sus puntos como `[latitud, longitud]`; los polígonos GeoJSON de cantones se almacenan como `[longitud, latitud]` antes de cruzarlos. Los anillos inválidos se descartan para no tumbar el canal.
- Antes del cruce exacto, que es lo más lento, se compara la caja que encierra la zona con la de cada provincia. Si están separadas, esa provincia se descarta. El resultado es el mismo.
- Las superficies se estiman sobre una esfera con radio terrestre constante y se usan solo para proporciones; no se convierten ni se interpretan grados cuadrados como kilómetros cuadrados. La aplicación por zona permite conservar zonas pequeñas cuando cumplen el 10 % de su propia superficie.
- La fuente mantiene una caché por instancia: reutiliza el resultado mientras el conjunto efectivo de alertas no cambie, no venza una alerta vigente y el reloj no retroceda. Un refresco sin cambios no vuelve a cruzar geometrías; los fallos de una intersección conservan el resultado parcial y generan una advertencia para el siguiente cambio.
- La clave efectiva incluye el contenido textual, severidad, referencias y forma de cada alerta cargada. Se asume que una URL CAP publicada es inmutable, por lo que el refresco solo vuelve a descargar enlaces nuevos; si el proveedor modifica el contenido de una misma URL, debe publicar una nueva referencia para invalidar la caché.
- **Cancelaciones y reemplazos.** Si el INAMHI cancela o actualiza una alerta, la anterior deja de salir.
- **Lo que no entra:** simulacros y pruebas, alertas sin zona o sin vencimiento, y zonas fuera del país. Los correos del canal no se publican.

## Seguridad

Solo se piden archivos de la carpeta del INAMHI, sin seguir redirecciones, con 6 segundos y 512 KB como máximo por archivo.

## Lo que hay que saber

- La alerta `v-01` («Advertencia INAMHI N.º 94»), escrita a mano, vence el 25 de diciembre a las 16:00, igual que el aviso automático de estos días. Hasta entonces salen las dos. El equipo puede cerrar `v-01` desde el panel.
- Este canal trae avisos de lluvia. No trae el nivel de los ríos ni el estado de las vías.

Pruebas: `tests/alertas-inamhi.test.ts` y el guion PUB-21. Ninguna necesita internet.
