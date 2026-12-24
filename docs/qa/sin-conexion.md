# Guiones sin conexión

Con un teléfono que pierde la señal. Cómo se usan: [README](README.md).

## SIN-01 · Un pedido sin señal espera y sale solo

- **Rol:** visitante
- **Pasos:** abrir «Necesito ayuda», cortar la conexión, llenar y enviar. Recuperar la señal.
- **Resultado esperado:** se guarda solo, sin pedir permiso aparte. Sale «Lo guardamos en tu teléfono». El resultado y el aviso dicen que una copia quedó en este teléfono, que se enviará al volver la señal y que cualquiera que use este navegador puede abrirla, con «Borrar» al lado. Al volver la señal se envía solo y muestra su código. El equipo recibe un pedido, con la hora en que se guardó.

## SIN-02 · No se duplican pedidos

- **Rol:** visitante
- **Pasos:** enviar un pedido y perder la respuesta justo después de que el servidor lo recibió. Pulsar «Enviar ahora». En otro pedido, pulsar dos veces «Pedir ayuda».
- **Resultado esperado:** los reintentos conservan la clave del primer intento. El equipo ve cada pedido una sola vez.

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

## SIN-15 · Un pedido de la versión anterior se envía solo

- **Rol:** visitante
- **Pasos:** con un pedido guardado sin cifrar por la versión anterior, abrir la web sin señal. Recuperar la señal.
- **Resultado esperado:** el pedido queda cifrado en el teléfono. No pide autorización. Llega una vez, con su clave y su hora originales.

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

## SIN-10 · Ver dónde hay ayuda sin señal

- **Rol:** visitante
- **Pasos:** abrir «Dónde hay ayuda» con señal. Cortar la conexión y volver a abrirla.
- **Resultado esperado:** se ven los lugares guardados que siguen vigentes, con su horario, y los albergues guardados. Un aviso dice que es la última lista disponible.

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
