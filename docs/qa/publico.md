# Guiones del sitio público

Nada de esto pide una cuenta. Cómo se usan: [README](README.md).

## PUB-01 · Portada

- **Rol:** visitante
- **Cubre:** `#`
- **Pasos:** abrir la web. Tocar «Necesito ayuda», «Dónde hay ayuda», «Quiero donar», «Reportar», «Consultar mi pedido» y, en el menú, «Información». Volver al inicio cada vez.
- **Resultado esperado:** se ve «¿Qué necesitas?» y dos partes, «Ayuda» e «Información», con los mismos nombres del menú. «Necesito ayuda» es lo más grande. Cada opción abre su página. El 911 está siempre a la vista. En el teléfono el menú está abajo, con dos entradas («Ayuda» e «Información»), y desaparece al llenar un formulario; en pantalla grande está arriba. La situación del país carga cuando está por verse.

## PUB-02 · Pedir ayuda

- **Rol:** visitante
- **Cubre:** `#ayuda`
- **Pasos:** abrir «Necesito ayuda». Elegir «Agua o comida», provincia y lugar. Escribir el teléfono y pulsar «Pedir ayuda».
- **Resultado esperado:** sale «Guardamos tu pedido» y un código `AY-…`. Coordinación recibe un solo pedido, con los datos que se escribieron.

## PUB-03 · Errores del formulario de ayuda

- **Rol:** visitante
- **Pasos:** pulsar «Pedir ayuda» con el formulario vacío. Completar los campos uno por uno, con un teléfono incompleto.
- **Resultado esperado:** cada campo dice qué le falta y el foco va al primero que está mal. No se envía nada hasta que todo está bien.

## PUB-04 · Reportar con foto

- **Rol:** visitante
- **Cubre:** `#reportar`
- **Pasos:** abrir «Reportar». Elegir «Vía cerrada» y el lugar. Enviar sin foto ni texto. Luego subir una foto y enviar.
- **Resultado esperado:** primero pide un texto o una foto. Con la foto sale «Guardamos tu reporte». El equipo ve la foto; sin sesión no se puede abrir.

## PUB-05 · Usar mi ubicación

- **Rol:** visitante
- **Pasos:** en «Necesito ayuda», pulsar «Usar mi ubicación» con permiso y enviar. Repetir sin permiso.
- **Resultado esperado:** con permiso se envía sin elegir provincia, y el equipo recibe el punto. Sin permiso se explica qué hacer y se puede seguir a mano.

## PUB-06 · Peligro y albergues

- **Rol:** visitante
- **Pasos:** en «Necesito ayuda», elegir «Rescate o evacuación». Después, «Un lugar donde dormir».
- **Resultado esperado:** el rescate pide llamar primero al 911. La segunda opción ofrece ver los albergues.

## PUB-07 · Ver a dónde donar

- **Rol:** visitante
- **Cubre:** `#donar`
- **Pasos:** abrir «Quiero donar». Elegir una provincia. Volver a todo el país y pulsar «Cerca de mí».
- **Resultado esperado:** la lista muestra solo centros de esa provincia, con su dirección. «Cerca de mí» ordena por distancia.

## PUB-08 · Mapa y sus capas

- **Rol:** visitante
- **Cubre:** `#mapa`, `#vias`, `#albergues`, `#alertas`, `#necesidades`
- **Pasos:** abrir cada dirección. Cambiar de tema y filtrar por provincia. En el celular, ocultar el mapa y volver a entrar con el ahorro de datos activo. Con una provincia elegida, tocar el mapa. Volver a «Todo el país». En «Alertas», elegir una.
- **Resultado esperado:** cada dirección abre con su tema marcado; lo que se necesita va aparte, con los centros, y `#mapa` abre en las vías. En el celular el mapa ya sale abierto en la primera pantalla; con el ahorro de datos espera un toque en «Ver mapa». En las vías, la leyenda dice qué es cada punto. Debajo del mapa, una tabla de puntos clave dice cuántas están cerradas, cuántas con problemas y cuál es el último dato. Encima del mapa dice cuántos lugares no salen en él y cuántas de esas vías están cerradas; «Mira la lista» baja a la lista. La lista cambia con la capa. El mapa es de OpenStreetMap. Al elegir una provincia, el mapa se acerca y dibuja sus cantones, y al tocarlo dice el cantón y la parroquia. En «Todo el país» no hay límites. Solo se descarga la provincia elegida. Al elegir una alerta, su zona se pinta y el mapa dice qué cantón o provincia es.

## PUB-26 · El mapa se encuadra aunque tarde en tener tamaño

- **Rol:** visitante
- **Cubre:** `#vias`
- **Pasos:** abrir «Vías afectadas» en un teléfono lento, donde el mapa se crea antes de tener su tamaño.
- **Resultado esperado:** el mapa muestra los puntos. No queda en gris ni en una calle cualquiera.

## PUB-19 · Ver la zona de una alerta del registro

- **Rol:** visitante
- **Cubre:** `#alertas`
- **Pasos:** abrir «Alertas». Elegir la alerta de Babahoyo y luego la de Esmeraldas y Santo Domingo.
- **Resultado esperado:** la de Babahoyo pinta el cantón Babahoyo y el mapa lo dice; solo se baja la provincia de Los Ríos. La de Esmeraldas y Santo Domingo no pinta nada, porque nombra lugares de dos provincias y el registro tiene una, y el mapa invita a leerla en la lista.

## PUB-29 · El mapa de alertas nunca queda vacío

- **Rol:** visitante
- **Cubre:** `#alertas`
- **Pasos:** abrir «Alertas». Elegir una provincia. Tocar un cantón pintado y elegir una de sus alertas. Tocar «Ver todas las alertas». Elegir una provincia sin alertas y pasar por Alertas, Albergues y Vías.
- **Resultado esperado:** el mapa abre con los cantones que tienen alertas ya pintados y una leyenda con lo que significa cada color. Con una provincia, quedan solo los suyos. Al tocar un cantón salen sus alertas; al elegir una se ve su zona, y «Ver todas las alertas» regresa. El mapa se ve en todos los pasos, con la lista debajo en el celular, y nada tapa los botones de acercar.

## PUB-30 · Los albergues se ven por cantón, con o sin punto exacto

- **Rol:** visitante
- **Cubre:** `#mapa`, tema «Albergues»
- **Pasos:** abrir «Información» y tocar «Albergues». Elegir Los Ríos. Tocar un cantón pintado y elegir un albergue.
- **Resultado esperado:** el mapa del país abre pintado por cantón, con la leyenda de cuántos albergues dice cada color. Al tocar un cantón salen sus albergues. Al elegir uno sin punto exacto, el mapa se acerca a su cantón y se ve su dirección; ningún punto inventado. Ningún albergue sale con el signo de problema.

## PUB-21 · Ver una alerta del INAMHI con su zona

- **Rol:** visitante
- **Cubre:** `#alertas`
- **Pasos:** abrir «Alertas» con un aviso vigente y otro vencido del INAMHI. Elegir el aviso, cerrarlo y luego elegir una provincia a la que no llega.
- **Resultado esperado:** sale solo el vigente, con su severidad y hasta cuándo vale. El mapa pinta sus zonas y dice qué lugar tiene cada severidad. Al cerrarlo, las zonas se quitan. En una provincia a la que no llega, no sale.

## PUB-22 · Ver la lluvia prevista en mi provincia

- **Rol:** visitante
- **Cubre:** `#provincias`
- **Pasos:** abrir «Tu provincia» y elegir Manabí, con un pronóstico y una alerta del INAMHI vigentes. Abrir la lista de cantones por debajo del nivel medio. Cambiar a Loja, donde no hay alerta. Repetir con un pronóstico vencido y sin pronóstico. Volver a Manabí con todos sus cantones, y otra vez sin los límites de la provincia.
- **Resultado esperado:** primero sale la alerta del INAMHI y después el pronóstico de hoy y mañana, con los cantones agrupados por nivel y el rango de milímetros de cada nivel. Junto al dato dice «Es un pronóstico, no una alerta oficial» y que poca lluvia no significa que no haya peligro. Están los enlaces a Open-Meteo y a su licencia. En Loja no sale la alerta. Con el pronóstico vencido o sin él, la sección no aparece. Con todos los cantones, cada día trae su mapa encima de la lista, pintado por nivel. Si falta el dato de un cantón o no llegan los límites, no hay mapa y queda la lista.

## PUB-25 · Ver dónde va a llover

- **Rol:** visitante
- **Cubre:** `#lluvia`
- **Pasos:** en la portada, tocar «Lluvia». Abrir «Lluvia muy alta». Cambiar a «Mañana». Tocar un cantón en el mapa. Volver a todo el país y abrir «Donde se espera menos lluvia». Elegir Manabí. Pasar a «Vías» y tocar «Ver y compartir todo lo de Manabí».
- **Resultado esperado:** la portada dice en una frase cuánta lluvia se espera hoy. En el teléfono el mapa del país sale en la primera mitad de la pantalla y debajo están los puntos clave y luego los cantones por nivel y provincia. Dice que es un pronóstico y no una alerta oficial. Al tocar el mapa o elegir una provincia, el mapa se acerca a ella y dice el nivel del cantón y en qué parte del día se espera más lluvia. La provincia se conserva en los otros temas.

## PUB-27 · Saber qué vía ya se abrió

- **Rol:** visitante
- **Cubre:** `#vias`
- **Pasos:** abrir «Vías». Tocar «Ya se puede pasar». Elegir Manabí.
- **Resultado esperado:** los puntos clave dicen cuántas vías se reabrieron en los últimos dos días. Al tocar, sale el lugar, la hora y la fuente de la reapertura, o que la confirmó el equipo. No repite el título ni el texto del cierre. Avisa que puede volver a cerrarse. Con una provincia elegida salen solo las suyas. Si no hay ninguna, no aparece nada.

## PUB-28 · Saber qué ha pasado, día por día

- **Rol:** visitante
- **Cubre:** `#dia-por-dia`
- **Pasos:** en «Vías», tocar «Qué ha pasado, día por día». Tocar «Ver el día anterior». Elegir una provincia.
- **Resultado esperado:** los hechos de las vías y alertas salen por día en una línea de tiempo, con un punto rojo si la vía está cerrada, naranja si tiene problemas, amarillo si es una alerta y verde si ya se abrió o terminó; lo más nuevo primero, con su hora, su provincia y su fuente. Una vía reabierta dice «Ya hay paso» y una alerta levantada dice «Terminó la alerta». Al elegir una provincia salen solo sus hechos y los de todo el país. Si no hay nada, dice que eso no significa que no haya pasado nada.

## PUB-09 · Contar que ayudé

- **Rol:** visitante
- **Cubre:** `#ya-ayude`, `#muro`
- **Pasos:** abrir «Ya ayudé». Enviar vacío. Luego completar qué se entregó, la provincia, una foto y la autorización, y enviar.
- **Resultado esperado:** primero dice qué falta. Al final sale «Gracias por ayudar». No aparece en el muro hasta que el equipo lo apruebe.

## PUB-10 · Términos y privacidad

- **Rol:** visitante
- **Cubre:** `#terminos`, `#privacidad`
- **Pasos:** abrir las dos páginas y usar su índice. Desde un formulario a medio llenar, abrir los términos.
- **Resultado esperado:** el índice lleva a cada parte. Desde el formulario se abren en otra pestaña y no se pierde lo escrito.

## PUB-11 · Enlaces directos y botón Atrás

- **Rol:** visitante
- **Pasos:** abrir directamente cada dirección pública. Pasar por tres páginas y volver con el botón Atrás. Mirar el pie de página.
- **Resultado esperado:** cada dirección muestra su título en la página y en la pestaña. Atrás y Adelante recorren las páginas en orden. El pie agrupa sus enlaces en «Personas y ayuda», «Sobre la red» y «Tus derechos».

## PUB-12 · Información para todos

- **Rol:** visitante
- **Cubre:** `#provincias`, `#datos`, `#quienes-somos`
- **Pasos:** elegir Esmeraldas en «Tu provincia», tocar «Cerradas» en la tabla de vías y luego una de ellas. Elegir otra provincia, abrir la lista de cantones expuestos a El Niño y, en el celular, pulsar «Ver en el mapa». En «Datos», descargar la hoja. Abrir «Quiénes somos».
- **Resultado esperado:** el resumen dice cuántas alertas y vías hay. Una tabla agrupa las alertas por tipo y las vías por estado, con cuántas hay, dónde y de qué día es lo último; en todo el país, las vías van por provincia. Al tocar una fila salen sus registros y, al tocar uno, el detalle y la fuente. En Esmeraldas salen las mismas vías y alertas que en el mapa, también las que no tienen un punto, y debajo del mapa dice cuántas faltan en él. La provincia elegida cambia el resumen y muestra sus cantones y parroquias expuestos, según la Secretaría de Gestión de Riesgos. En el celular las alertas salen antes que el mapa, y el enlace lleva a él. Se descarga un CSV con filas. Las tres páginas abren.

## PUB-13 · Pedir mis datos personales

- **Rol:** visitante
- **Pasos:** en el pie de página, abrir «Tus datos y derechos». Enviar una solicitud con nombre, correo y explicación.
- **Resultado esperado:** sale un código `ARCO-EC-…`. La solicitud llega a administración.

## PUB-14 · El borrador no se pierde

- **Rol:** visitante
- **Pasos:** escribir un pedido a medias, ir al inicio y volver.
- **Resultado esperado:** lo escrito sigue ahí. La casilla de aceptación se conserva solo si corresponde al aviso vigente. Después de enviarlo, el formulario queda limpio.

## PUB-15 · Saber dónde hay ayuda

- **Rol:** visitante
- **Cubre:** `#donde-hay-ayuda`
- **Pasos:** abrir «Dónde hay ayuda». Elegir «Agua» y abrir un lugar. Volver a «Todo», pulsar «Cerca de mí» y tocar un punto del mapa. Elegir una provincia sin lugares.
- **Resultado esperado:** solo salen lugares donde alguien confirmó que se entrega ayuda; un centro que solo recibe donaciones no sale. Cada uno dice qué da, a qué hora, qué hay que saber, de cuándo es el dato y cómo llegar. Al tocar un punto del mapa se ve qué hay ahí y a qué hora. Si no hay ninguno, lo dice y ofrece pedir ayuda.

## PUB-16 · Ver lugares antes de pedir ayuda

- **Rol:** visitante
- **Pasos:** en «Necesito ayuda», elegir «Agua o comida» y la provincia. Abrir el lugar que sale. Cambiar a una provincia sin lugares y enviar el pedido.
- **Resultado esperado:** los lugares cambian con lo que se elige y con la provincia. Haya o no lugares, el pedido se envía igual.

## PUB-17 · Saber cómo funciona «Dónde hay ayuda»

- **Rol:** visitante
- **Pasos:** al final de «Dónde hay ayuda», leer cómo funciona la lista y cómo agregar un centro. Pulsar «Registrar mi centro».
- **Resultado esperado:** dice quién publica los lugares, cuándo dejan de salir y los pasos para agregar uno. El enlace abre el formulario para registrar un centro.

## PUB-31 · Saber si un albergue sigue abierto

- **Rol:** visitante
- **Cubre:** `#donde-hay-ayuda`, `#albergues`
- **Pasos:** abrir «Dónde hay ayuda» y elegir «Dónde dormir». Mirar la lista y abrir el grupo del final. Repetir en «Información», tema «Albergues». Con más de 10 albergues en el país, tocar una provincia de la tabla.
- **Resultado esperado:** los confirmados en los últimos 2 días van primero y dicen «Abierto al…» con el día. Cada uno tiene el dibujo de su edificio, su nombre y el cantón; la dirección sale al tocarlo. Los demás van juntos al final, cerrados, con el número y la explicación de por qué están aparte. Ninguno desaparece. Con más de 10 en todo el país sale una tabla: provincia, cantones, cuántos hay y de qué día es lo último; al tocar una, quedan los suyos. Con la ubicación activada no hay tabla, porque la lista va por cercanía.

## PUB-32 · Poner un QR en mi donación

- **Rol:** visitante
- **Cubre:** `#mi-donacion`
- **Pasos:** en «Quiero donar», tocar «Crear mi QR». Enviar vacío. Elegir agua, escribir qué y cuánto, la provincia de salida, la del centro y el centro, y dejar «Anónimo». Crear el QR, imprimir las etiquetas y recargar la página. Abrir el enlace del QR en otro teléfono, sin cuenta. Con el equipo, registrar la recepción y volver a mirar.
- **Resultado esperado:** no pide cuenta, teléfono ni correo. Vacío, marca lo que falta. Solo salen centros de esa provincia que reciben agua. Sale el código QR con su folio y «Todavía no llega», y sigue ahí al recargar. En el papel salen seis etiquetas en una hoja, sin el resto de la app. Quien escanea ve a dónde va, sin saber quién la envió ni qué escribió. Cuando el centro la recibe, las dos personas ven «¡Llegó!».

## PUB-20 · Consultar mi pedido en privado

- **Rol:** visitante
- **Cubre:** `#seguimiento`
- **Pasos:** pedir ayuda, anotar el código y mostrar la clave. Abrir «Consultar mi pedido». Probar otra clave y luego la correcta. Guardar el estado, limpiar la consulta y repetir sin señal. Borrar la copia.
- **Resultado esperado:** con otra clave no se revela el estado. Con la correcta se ve «Recibido» y la fecha, sin datos personales. Sin señal se identifica la copia y se puede borrar.

## PUB-34 · Confirmar una entrega en privado

- **Rol:** visitante y coordinación
- **Cubre:** `#ayuda`, `#seguimiento`
- **Pasos:** enviar un pedido y consultar con código y clave. Resolverlo desde el panel. Guardar el estado y consultarlo sin señal. Volver a consultar en línea, indicar que falta comida y enviar. Revisar la campana y «Por atender». Retomar el pedido, resolverlo de nuevo y confirmar la entrega completa.
- **Resultado esperado:** solo la consulta en línea de un pedido resuelto permite responder. La entrega parcial aparece una vez entre los pendientes. El equipo conserva el mismo pedido y decide su estado. La confirmación completa se registra en el historial y no suma pendientes.

## PUB-18 · Ver la carretera de una vía

- **Rol:** visitante
- **Cubre:** `#vias`
- **Pasos:** en «Vías afectadas», elegir Esmeraldas y la vía Esmeraldas – Quinindé. Repetir sin señal para el archivo de las carreteras.
- **Resultado esperado:** la ficha dice «Carretera: E20». El mapa dibuja la E20 dentro de Esmeraldas, tenue y con la leyenda «Carretera E20 (OpenStreetMap)», y dice que el tramo afectado está en la lista. Solo se descarga el archivo de Esmeraldas. Sin ese archivo, la vía sigue en la lista con su número, sin la línea y sin errores.

## PUB-23 · Página no encontrada

- **Rol:** visitante
- **Pasos:** abrir una dirección que no existe y un hash desconocido. Tocar «Pedir ayuda»; volver a la 404 y tocar «Ver el mapa de la emergencia».
- **Resultado esperado:** la dirección inexistente responde HTTP 404 y muestra «No encontramos esta página», «Pedir ayuda» y el mapa a la vista, con el 911 en la cabecera. El hash desconocido muestra la misma página. «Pedir ayuda» abre `#ayuda` y «Ver el mapa de la emergencia» abre `#mapa`.

## PUB-24 · Archivos para Google

- **Rol:** visitante
- **Pasos:** pedir `/robots.txt`, `/sitemap.xml` y la portada; revisar las etiquetas de la portada.
- **Resultado esperado:** `robots.txt` responde 200 como texto y `sitemap.xml` como XML real, no como HTML. El sitemap solo lista la portada con la dirección completa y `robots.txt` no nombra la API ni el panel. La portada tiene `canonical` y `og:url` a `https://app.ayudaecuador.online/` y no lleva `noindex`.
