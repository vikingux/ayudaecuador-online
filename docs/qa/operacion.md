# Guiones del trabajo del equipo

Cómo se usan: [README](README.md).

## OPE-01 · Atender un pedido de ayuda

- **Rol:** coordinación
- **Pasos:** abrir el pedido. Pasarlo a «En atención» y a «Resuelto». Archivarlo y recuperarlo.
- **Resultado esperado:** cambia de lista cada vez. El historial dice qué se hizo y quién. Los cambios siguen al recargar.

## OPE-02 · Borrar un pedido para siempre

- **Rol:** administración y coordinación
- **Pasos:** como coordinación, archivar un pedido. Como administración, abrirlo en Archivados y pulsar «Borrar para siempre».
- **Resultado esperado:** coordinación no tiene el botón. Administración confirma antes, y el pedido y su foto desaparecen.

## OPE-03 · Campana de pedidos nuevos

- **Rol:** coordinación
- **Pasos:** dejar abierta otra sección. Llega un pedido. Pulsar «Ver pedidos» y atenderlo.
- **Resultado esperado:** aparece «Llegó un pedido de ayuda» y el número en la campana y en la pestaña. Al atenderlo, el número baja.

## OPE-04 · Pasar un reporte a revisión pública

- **Rol:** coordinación
- **Pasos:** abrir un reporte ciudadano y pulsar «Pasar a revisión pública».
- **Resultado esperado:** sale en «Por revisar» con el texto y el lugar, sin teléfono, foto ni ubicación exacta.

## OPE-05 · Registrar y aprobar un centro

- **Rol:** visitante y coordinación
- **Pasos:** el visitante registra un centro con ciudad, punto, qué recibe y contacto. Coordinación ve el contacto y lo aprueba.
- **Resultado esperado:** el centro sale en «Quiero donar» solo después de aprobarlo. El contacto nunca es público.

## OPE-06 · Rechazar un centro

- **Rol:** medio verificado
- **Pasos:** abrir la solicitud y pulsar «Rechazar».
- **Resultado esperado:** sale de la lista y no aparece en público. No se le ofrece ver el contacto.

## OPE-07 · Mantener al día un centro

- **Rol:** coordinación y gestor de centro
- **Pasos:** el gestor entra una vez. Coordinación le asigna un centro. El gestor cambia el estado, lo que recibe y publica un pedido; luego lo marca como cubierto.
- **Resultado esperado:** solo ve su centro. El pedido sale en la portada; no sale mientras el centro está lleno ni cuando ya se cubrió. No puede cambiar otros centros.

## OPE-08 · Publicar y retirar un aviso

- **Rol:** medio verificado
- **Pasos:** escribir un aviso para una provincia, publicarlo y después retirarlo.
- **Resultado esperado:** se ve en las alertas del sitio público mientras está publicado, y desaparece al retirarlo.

## OPE-09 · Registrar una donación y confirmar que llegó

- **Rol:** visitante y reportero de campo
- **Pasos:** el visitante registra una donación. El reportero la busca, avanza su estado, abre la etiqueta QR y confirma la recepción con el folio.
- **Resultado esperado:** sale un folio `DON-EC-…`. El equipo ve quién la recibió. La donación es pública solo cuando llega, sin el contacto del donante, sin el nombre de quien recibe y sin botones para cambiarla.

## OPE-10 · Confirmar una recepción sin señal

- **Rol:** reportero de campo
- **Pasos:** sin conexión, confirmar una recepción. Recuperar la señal.
- **Resultado esperado:** queda guardada en el equipo y se envía una sola vez al volver la conexión.

## OPE-11 · Vías y daños

- **Rol:** visitante y coordinación
- **Pasos:** el visitante reporta un daño. Coordinación lo pasa a evaluación y después lo marca atendido.
- **Resultado esperado:** no es público hasta que el equipo lo revisa. Los estados cambian en la lista. Al estar atendido, ya no cuenta como pendiente en «Por atender».

## OPE-12 · Revisar el muro

- **Rol:** medio verificado
- **Pasos:** abrir un envío, mostrar la foto, publicarlo, quitarlo y borrarlo.
- **Resultado esperado:** la foto empieza tapada. En el muro público aparece solo mientras está publicado. Un envío que pidió no publicarse no ofrece esa opción.

## OPE-13 · Responder una solicitud de datos personales

- **Rol:** administración
- **Pasos:** abrir la solicitud, marcarla como respondida sin explicar y luego escribir qué se hizo.
- **Resultado esperado:** pide la explicación. Después queda respondida y sigue así al recargar.

## OPE-14 · Voluntarios

- **Rol:** visitante y coordinación
- **Pasos:** el visitante se inscribe y registra una actividad. Coordinación aprueba la inscripción y valida la actividad.
- **Resultado esperado:** sale un código `VOL-EC-…`. Ni la persona ni las horas son públicas hasta que las aprueban. El contacto nunca se muestra.

## OPE-15 · Buscar a una persona

- **Rol:** visitante y administración
- **Pasos:** el visitante reporta a una persona adulta. Administración lo aprueba. Otro visitante lo busca. Repetir con un menor de edad.
- **Resultado esperado:** el adulto sale en la lista solo después de aprobarlo, sin el contacto ni el detalle secreto. El menor nunca es público.

## OPE-16 · Verificar una noticia

- **Rol:** medio verificado
- **Pasos:** registrar una noticia dudosa y darle un veredicto con su fuente.
- **Resultado esperado:** queda publicada con su veredicto, visible para cualquiera.

## OPE-17 · Validar una emergencia

- **Rol:** visitante y medio verificado
- **Pasos:** el visitante registra una emergencia con fuente. El medio verificado la valida.
- **Resultado esperado:** no sale en las alertas públicas hasta que la validan.

## OPE-18 · Publicar dónde se entrega ayuda

- **Rol:** coordinación y visitante
- **Pasos:** en «Actualizar un centro», marcar que se entrega agua, con un teléfono en el texto. Quitarlo y publicar. Volver cuando ya venció y pulsar «Sigue igual». Cerrar el centro y abrirlo. Pulsar «Ya no se entrega».
- **Resultado esperado:** con un teléfono no se publica. El visitante ve el lugar solo mientras está publicado y el centro abierto. Lo vencido no se borra: se confirma con un toque.

## OPE-26 · Confirmar la ayuda antes de que venza

- **Rol:** coordinación
- **Pasos:** abrir «Por atender» cuando un centro está en las últimas seis horas. Pulsar su aviso, editar el horario y confirmar lo que ya se entrega. Dejar pasar el plazo en otra consulta.
- **Resultado esperado:** el aviso abre ese centro. Leerlo no renueva el plazo. «Sigue igual» quita el aviso y conserva el borrador. Si nadie confirma, la ficha abierta deja de indicar que la ayuda está visible.

## OPE-19 · Pedidos por cantón

- **Rol:** coordinación
- **Pasos:** con pedidos de varios lugares, elegir uno en «Cantón». Resolverlo. Elegir «Sin cantón conocido».
- **Resultado esperado:** el filtro cuenta los pedidos de cada cantón. Cada pedido con ubicación dice su cantón y parroquia, y avisa si no coincide con la provincia escrita. La ubicación no sale del panel.

## OPE-20 · Ver y quitar el punto antes de aprobar

- **Rol:** coordinación
- **Pasos:** enviar a la cola un registro con provincia escrita y un punto en el mapa. Abrirlo en «Por revisar» y pulsar «Quitar punto».
- **Resultado esperado:** antes de aprobar se ve «Punto en el mapa» con un enlace al lugar. Al quitar el punto desaparece de la ficha y del registro en el servidor.

## OPE-21 · Leer un boletín en PDF

- **Rol:** coordinación
- **Pasos:** en «Agregar», elegir el PDF del informe nacional de Gestión de Riesgos. Quitar la marca de un albergue, pegar el enlace del boletín y pulsar «Enviar a revisión».
- **Resultado esperado:** el archivo no sale del equipo. La pantalla dice cuántos albergues leyó y avisa si el boletín anuncia otra cantidad. Muestra los que cerraron y siguen publicados, y los abiertos que faltan. Solo los marcados llegan a «Por revisar», cada uno con el enlace a su página del boletín. Nada se publica sin aprobación.

## OPE-22 · Leer el texto de la foto de un afiche

- **Rol:** coordinación
- **Pasos:** en «Agregar», elegir la foto de un afiche y pulsar «Leer el texto de la foto». Corregir lo que haga falta y enviar a revisión.
- **Resultado esperado:** la foto se lee en el equipo, sin enviarla a ningún servicio. El texto llega a «Lo que dice el afiche», donde se puede corregir, con un aviso para compararlo con la foto. Si la foto se lee mal o no tiene texto, lo dice. Quien no ha iniciado sesión no ve el botón.

## OPE-23 · Revisar una decisión más reciente

- **Rol:** coordinación
- **Pasos:** abrir un pedido nuevo. Otra persona lo pasa a «En atención». Pulsar «Actualizar» y, mientras carga, intentar resolver el pedido que aún figura como nuevo. Cambiar de filtro y volver a Pendientes. Pulsar «Actualizar» otra vez.
- **Resultado esperado:** se rechaza el cambio y aparece encima de la lista un aviso con el código del pedido para actualizar y revisar el historial. El aviso sigue visible cuando termina la actualización que ya estaba en curso y al cambiar de filtro. Tras la segunda actualización desaparece el aviso. El pedido sigue «En atención» y solo figura el cambio aceptado en el historial.

## OPE-24 · Confirmar el borrado de la versión revisada

- **Rol:** administración y coordinación
- **Pasos:** como administración, abrir la confirmación para borrar un pedido archivado. Coordinación cambia su estado. Esperar la actualización automática y confirmar el borrado.
- **Resultado esperado:** se rechaza el borrado de la versión que se confirmó y aparece encima de la lista el aviso con el código del pedido para actualizar. El pedido, su foto y su historial se conservan. Al pulsar «Actualizar», desaparece el aviso.

## OPE-25 · Conservar el aviso al salir el pedido de la lista

- **Rol:** coordinación
- **Pasos:** abrir un pedido nuevo. Otra persona lo resuelve. Sin actualizar la bandeja, intentar pasarlo a «En atención». La actualización automática retira el pedido de Pendientes antes de que llegue el rechazo del cambio. Esperar otra actualización automática, abrir Resueltos y pulsar «Actualizar».
- **Resultado esperado:** aparece encima de la lista un aviso con el código del pedido para actualizar y revisar el historial, aunque el pedido ya no esté en Pendientes. El aviso sobrevive a la actualización automática y al cambio de filtro. Solo el cambio a «Resuelto» queda guardado y aparece en el historial. El aviso desaparece cuando la actualización manual termina correctamente.
