# Guiones sin conexión

Con un teléfono que pierde la señal. Cómo se usan: [README](README.md).

## SIN-01 · Un pedido sin señal espera y sale solo

- **Rol:** visitante
- **Pasos:** abrir «Necesito ayuda», cortar la conexión, llenar y enviar. Recuperar la señal. Anotar el código, cerrar el aviso, mostrar la clave y consultar el pedido.
- **Resultado esperado:** se guarda solo, sin pedir permiso aparte. Sale «Lo guardamos en tu teléfono». El resultado y el aviso dicen que una copia quedó en este teléfono, que se enviará al volver la señal y que cualquiera que use este navegador puede abrirla, con «Borrar» al lado. Al volver la señal se envía solo y muestra su código. El equipo recibe un pedido, con la hora en que se guardó y la versión del aviso que se aceptó. La clave sigue disponible en la pantalla del envío y la consulta muestra «Recibido».

## SIN-02 · No se duplican pedidos

- **Rol:** visitante
- **Pasos:** enviar un pedido y perder la respuesta justo después de que el servidor lo recibió. Pulsar «Enviar ahora». En otro pedido, pulsar dos veces «Pedir ayuda».
- **Resultado esperado:** los reintentos conservan la clave y la versión del aviso del primer intento. El equipo ve cada pedido una sola vez.

## SIN-03 · Borrar un pedido que espera

- **Rol:** visitante
- **Pasos:** enviar un pedido sin señal. Pulsar «Borrar», cancelar y volver a borrar con confirmación, una vez en el aviso y otra en el resultado del formulario. Recuperar la señal.
- **Resultado esperado:** pide confirmar antes de borrar. El formulario deja de decir que sigue guardado. No se envía nada.

## SIN-04 · El pedido sigue ahí días después

- **Rol:** visitante y coordinación
- **Pasos:** enviar un pedido sin señal y cerrar la página. Cinco días después, abrirla todavía sin señal. Recuperar la señal.
- **Resultado esperado:** el aviso sigue ahí. Al volver la señal el pedido llega una sola vez. El equipo ve en la fila cuándo llegó y cuándo se escribió. En el teléfono solo queda el código, hasta que la persona pulsa «Ya lo anoté».

## SIN-05 · Abrir la web sin señal

- **Rol:** visitante
- **Pasos:** entrar una vez con señal. Cortar la conexión y volver a abrir la web.
- **Resultado esperado:** la portada y «Necesito ayuda» abren. Un aviso dice que no hay conexión.

## SIN-06 · Otra persona saca un pedido de una zona sin señal

- **Rol:** visitante
- **Cubre:** `#relevo`
- **Pasos:** dos personas abren la web con señal y la pierden. Una pide ayuda con foto y un texto largo, y pulsa «Que otra persona lo lleve». La otra escanea el código, pulsa «Llevar el pedido», cierra la web y la abre donde hay señal. Después, el primer teléfono recupera la señal.
- **Resultado esperado:** quien lo lleva no puede leer nada del pedido y ve «Entregaste 1 pedido de ayuda». El equipo ve que lo trajo otra persona y qué falta. Al final hay un solo pedido, con la foto y el texto completos.

## SIN-07 · Lleva un pedido quien nunca había abierto la web

- **Rol:** visitante
- **Pasos:** escanear el código sin señal en un teléfono que nunca abrió la web. No carga. Cargar esa misma pestaña cuando hay señal y pulsar «Llevar el pedido».
- **Resultado esperado:** el pedido llega.

## SIN-08 · Dejar de llevar un pedido

- **Rol:** visitante
- **Pasos:** abrir un código cortado. Después, abrir uno completo sin señal, llevarlo, pulsar «Dejar de llevar» y confirmar. Recuperar la señal.
- **Resultado esperado:** el código cortado avisa que está incompleto. Pide confirmar antes de borrar. No se entrega nada.

## SIN-09 · Sin configurar, el relevo no se ofrece

- **Rol:** visitante
- **Pasos:** con el servidor sin `RELAY_PRIVATE_KEY`, abrir «Necesito ayuda», dejar un pedido en espera y abrir `#relevo`.
- **Resultado esperado:** el pedido en espera funciona como siempre y no aparece «Que otra persona lo lleve». «Necesito ayuda» no lo explica y la página dice que todavía no está disponible.

## SIN-10 · Ver dónde hay ayuda sin señal

- **Rol:** visitante
- **Pasos:** abrir «Dónde hay ayuda» con señal. Cortar la conexión y volver a abrirla.
- **Resultado esperado:** se ven los lugares guardados que siguen vigentes, con su horario, y los albergues guardados. Un aviso dice que es la última lista disponible.

## SIN-11 · Saber cómo pedir ayuda sin señal

- **Rol:** visitante
- **Pasos:** en «Necesito ayuda», abrir «¿Sin señal? Otra persona puede llevar tu pedido» y leer los pasos. Cortar la conexión, entrar otra vez y seguirlos. Con señal, abrir `#relevo` y leer «Qué hace y qué no hace».
- **Resultado esperado:** con señal, la explicación sale plegada; sin señal, sale abierta. Los botones se llaman igual que en los pasos. Dice que una foto del código ya lleva el pedido, que hay que entrar con internet para enviarlo y que esto no crea señal. En «Reportar» no sale.

## SIN-12 · Consultar albergues y necesidades sin señal

- **Rol:** visitante
- **Pasos:** con señal, abrir «Albergues» y esperar a que aparezca la lista y la web quede disponible sin conexión. Cortar la conexión, recargar normalmente y elegir «Lo que se necesita».
- **Resultado esperado:** aparece el aviso de falta de conexión. La copia conserva los albergues con su ubicación, fecha y advertencia de antigüedad, y permite consultar las necesidades. Las filas sin más contenido no tienen un botón para abrir un detalle vacío.

## SIN-13 · Ver los albergues guardados en «Dónde hay ayuda»

- **Rol:** visitante
- **Pasos:** con señal, abrir «Dónde hay ayuda» y elegir «Dónde dormir». Cortar la conexión, recargar y volver a elegirlo. Pulsar «Cerca de mí» y ver el mapa. Abrir «Necesito ayuda» y elegir «Un lugar donde dormir». Mientras tanto, el equipo marca un albergue como lleno. Recuperar la señal.
- **Resultado esperado:** salen los mismos albergues, en el mismo orden, con su dirección, su distancia, lo que entregan y su fecha, y un aviso dice que es la última lista disponible. El mapa muestra sus puntos. No hay botones que abran un detalle vacío ni enlaces que no funcionen sin señal. Al volver la señal, la lista se actualiza sola y el albergue lleno deja de salir.

## SIN-14 · No mostrar albergues de una copia vencida

- **Rol:** visitante
- **Pasos:** con señal, abrir «Dónde hay ayuda». Cortar la conexión y esperar más de 72 horas. Recargar la página. Recuperar la señal.
- **Resultado esperado:** los albergues dejan de salir, también con la página abierta. Avisa que no se pudieron cargar todos los lugares y permite pedir ayuda. Al volver la señal salen de nuevo.

## SIN-15 · Un pedido de la versión anterior se envía solo

- **Rol:** visitante
- **Pasos:** con un pedido guardado sin cifrar por la versión anterior, abrir la web sin señal. Recuperar la señal.
- **Resultado esperado:** el pedido queda cifrado en el teléfono. No pide autorización. Llega una vez, con su clave y su hora originales. Si la copia solo indicaba que se aceptó el aviso, la versión queda como «desconocida».

## SIN-16 · El teléfono no puede guardar la copia

- **Rol:** visitante
- **Pasos:** en un navegador sin espacio, enviar un pedido y perder la respuesta después de que el servidor lo recibió. Intentar otra vez.
- **Resultado esperado:** dice que no se pudo enviar ni guardar y pide no cerrar la página. No se pierde lo escrito. Al intentar otra vez, el equipo lo ve una sola vez.

## SIN-17 · Corregir un pedido rechazado

- **Rol:** visitante
- **Pasos:** con un pedido en espera que el servidor rechaza, pulsar «Corregir». Volver al inicio sin enviarlo. Abrir el formulario, corregir y enviar.
- **Resultado esperado:** la copia rechazada sigue en el aviso hasta que se envía la corregida. El equipo recibe solo la corregida.

## SIN-18 · Un pedido con señal no parece atrasado

- **Rol:** visitante y coordinación
- **Pasos:** atrasar dos días el reloj del teléfono. Con señal, enviar un pedido y verlo en el panel.
- **Resultado esperado:** la fila muestra solo cuándo llegó. No dice que se escribió antes ni que estuvo sin señal.

## SIN-19 · Guardar sin señal y continuar con sus fotos

- **Rol:** visitante y coordinación
- **Pasos:** llenar un pedido o reporte con una foto y marcar la aceptación. Sin señal, guardar el borrador y cerrar la pestaña. Abrir el mismo formulario, continuar el borrador y editarlo. Recuperar la señal. Intentar enviar antes y después de aceptar el uso de los datos.
- **Resultado esperado:** el formulario oculta el contenido hasta pulsar «Continuar borrador». Recupera el texto y la foto, con la casilla sin marcar. Al volver la señal no se envía nada. Solo al aceptar y enviar llega una copia al equipo. El borrador desaparece. Si es un pedido, el código y la clave privada permiten consultar el estado. Los reportes no ofrecen una clave.

## SIN-20 · Una pestaña no sobrescribe una versión guardada más reciente

- **Rol:** visitante
- **Pasos:** abrir el mismo borrador en dos pestañas. Editar y guardar en la primera. Hacer un cambio diferente en la segunda e intentar guardarlo.
- **Resultado esperado:** se conserva la primera versión guardada. La segunda pestaña avisa del conflicto y mantiene lo que se estaba escribiendo.

## SIN-21 · Guardar incompleto, editar y confirmar antes de descartar

- **Rol:** visitante
- **Pasos:** guardar un pedido a medias, volver a abrirlo, cambiar el texto y guardar de nuevo. Intentar borrarlo, cancelar y después confirmar el borrado.
- **Resultado esperado:** se recuperan los últimos cambios guardados. Cancelar conserva el borrador. Al confirmar se elimina sin enviar nada.

## SIN-22 · Un borrador guardado no reemplaza otro formulario sin permiso

- **Rol:** visitante
- **Pasos:** guardar un reporte y empezar a escribir otro. Intentar guardarlo y luego abrir el borrador anterior. Cancelar primero y después confirmar.
- **Resultado esperado:** la copia guardada no se sobrescribe y el texto nuevo sigue en el formulario hasta que la persona confirma que quiere sustituirlo.

## SIN-23 · Dos pestañas envían el mismo borrador sin duplicarlo

- **Rol:** visitante y coordinación
- **Pasos:** continuar el mismo pedido en dos pestañas. Sin señal, enviarlo desde la primera y anotar la clave privada. En la segunda, intentar guardar y después enviar el mismo contenido. Cerrar la primera pestaña y recuperar la señal.
- **Resultado esperado:** la segunda pestaña avisa que la copia cambió y reconoce el envío que ya está en espera. La segunda pestaña no ofrece otra clave. Hay un solo pendiente y el equipo recibe un solo pedido. La consulta con el código recibido y la clave de la primera pestaña muestra «Recibido».

## SIN-24 · Un borrador ya enviado en otra pestaña no ofrece una segunda clave

- **Rol:** visitante y coordinación
- **Pasos:** abrir el mismo borrador de ayuda en dos pestañas. Enviar con señal desde la primera. Cortar la conexión e intentar enviar desde la segunda.
- **Resultado esperado:** la primera pestaña ofrece la clave de consulta. La segunda avisa que el borrador cambió, sin mostrar otra clave ni crear un pendiente. Al recuperar la señal, el equipo sigue viendo un solo pedido.

## SIN-25 · El equipo sabe qué fotos no se pudieron guardar

- **Rol:** visitante y coordinación
- **Pasos:** con el servidor sin espacio para fotos, otra persona trae un pedido que tenía una foto. Después, el teléfono original recupera la señal y la envía.
- **Resultado esperado:** la bandeja sigue diciendo «Falta 1 foto», avisa que no se pudo guardar y ya no promete que se completará.

## SIN-26 · Otra persona lleva un pedido que salió de un borrador

- **Rol:** visitante y coordinación
- **Pasos:** guardar un pedido con una foto como borrador. Sin señal, continuarlo, aceptar el uso de los datos y pedir ayuda. Anotar la clave privada, pulsar «Que otra persona lo lleve» y pasarle el código a alguien que lo entregue. Recuperar la señal.
- **Resultado esperado:** el equipo recibe el pedido con su lugar, su teléfono y la versión del aviso que se aceptó. Al volver la señal se completa la foto, sigue habiendo un solo pedido y la clave privada permite consultar su estado.

## SIN-27 · La app instalada y sus archivos siguen igual

- **Rol:** visitante
- **Pasos:** abrir la web con señal y esperar a que la app instalada tome el control. Revisar el manifiesto y los archivos de la app. Cortar la conexión, recargar y abrir «Necesito ayuda».
- **Resultado esperado:** el manifiesto conserva la portada como inicio y los archivos de la app responden 200. Sin conexión la portada abre, avisa que se ve lo último guardado y la navegación a «Necesito ayuda» funciona.

## SIN-28 · El estado de la donación se actualiza al volver la señal

- **Rol:** donante y equipo del centro
- **Cubre:** `#mi-donacion`
- **Pasos:** crear un QR en la app instalada y recargar sin señal. Confirmar la recepción desde el centro. Reconectar el teléfono sin recargar. Volver a la pestaña con el servidor de prueba detenido. Arrancarlo, marcar la entrega y tocar «Volver a intentar».
- **Resultado esperado:** el QR se conserva. Al reconectar aparece «¡Llegó!». Si el servidor sigue inaccesible se distingue la última copia guardada. Al reintentar aparece «¡Ya se entregó!» y desaparece el aviso de la copia.
