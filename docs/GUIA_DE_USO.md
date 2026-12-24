# Guía de uso

Qué puede hacer cada persona y dónde está en la app. Para temas técnicos, lee la [guía de colaboradores](DOCUMENTACION_COLABORADORES.md).

> **Si hay peligro ahora, llama al 911.** La app no avisa al ECU 911.

## Cualquier persona, sin cuenta

| Quiero | Dónde |
|---|---|
| Pedir agua, comida, medicinas o techo | **Necesito ayuda** |
| Saber a dónde ir por agua, comida, salud o un lugar donde dormir | **Dónde hay ayuda**. También sale al elegir qué necesitas en **Necesito ayuda** |
| Saber qué llevar y a dónde | **Quiero donar**. En la portada, **Lo que piden los centros** |
| Avisar de una vía cerrada, una inundación o un daño | **Reportar** |
| Ver vías, albergues, alertas y centros | **Ver el mapa de la emergencia** |
| Buscar a una persona o mascota | **Busco a una persona**, al final de la página |
| Contar que ayudé, con una foto | **Contar que ayudé** |
| Registrar un centro de acopio | **Panel de información** → Centros y mapa → **Registrar un centro** |

- Los pedidos de ayuda son privados: solo los ven coordinación y administración.
- Al enviar un pedido sale un código. Sirve para identificarlo si hablas con el equipo. Todavía no se puede consultar el estado en la app.
- Si pierdes la señal al enviar, una copia del pedido y sus fotos queda cifrada en tu teléfono. No tienes que hacer nada para guardarla. Verás «Falta confirmar la entrega».
- Se envía al volver la señal, **con la página abierta**. Si la cierras, vuelve a abrirla en el mismo navegador, aunque hayan pasado días: lo que falta enviar no vence. No borres los datos del navegador, porque también borras esa copia.
- Cualquiera que use ese navegador puede abrir la copia. Si compartes el teléfono, puedes borrarla en el mismo aviso.
- Pulsa **Borrar** y confirma para detener los reintentos. Si aparece un código, el equipo ya recibió el envío. Anótalo. Queda a la vista hasta que pulses **Ya lo anoté**.

### Registrar un centro

1. Escribe el nombre y la **ciudad**. La provincia se llena sola.
2. Toca el mapa donde está el centro, o usa tu ubicación si estás ahí.
3. Marca qué recibe y deja un contacto. El contacto no se publica.
4. Coordinación lo revisa. Hasta que lo apruebe, no sale en el mapa.

## Entrar al equipo

En el panel, pulsa **Entrar**. Usa tu cuenta o la credencial que te dio administración. Si tu cuenta no tiene un grupo asignado, no podrás entrar: pide que te agreguen.

## Qué puede hacer cada rol

| | Voluntario | Gestor de centro | Medio verificado | Coordinación | Administración |
|---|:-:|:-:|:-:|:-:|:-:|
| Recibir donaciones con QR | Sí | Sus centros | Sí | Sí | Sí |
| Revisar información que llega | Sí | | Sí | Sí | Sí |
| Cambiar estado y pedidos de un centro | | Sus centros | Todos | Todos | Todos |
| Publicar qué ayuda entrega un centro | | Sus centros | Todos | Todos | Todos |
| Aprobar centros y publicar avisos | | | Sí | Sí | Sí |
| Validar emergencias y noticias | | | Sí | | Sí |
| Revisar casos de personas y mascotas | | | Sí, menos los de menores | | Sí |
| Ver pedidos de ayuda privados | | | | Sí | Sí |
| Ver el contacto de quien registra un centro | | | | Sí | Sí |
| Asignar gestores a un centro | | | | Sí | Sí |
| Responder solicitudes sobre datos personales | | | | | Sí |

El servidor comprueba estos permisos. En el código los roles se llaman `field_reporter`, `center_admin`, `official_media`, `coordinator` y `super_admin`.

## Gestor de centro

1. Entra una vez con tu cuenta y avisa a coordinación. Tu nombre aparece en su lista solo después de entrar.
2. Cuando te asignen tu centro, abre **Centros y mapa → Mi centro**.
3. Mantén al día cuatro cosas:
   - **Cómo está ahora**: abierto, lleno o cerrado.
   - **Qué recibe**: se ve en «Quiero donar».
   - **Lo que necesita**: se ve en la portada. Marca lo que ya se cubrió para que no llegue de más.
   - **Qué entrega a la gente**: se ve en «Dónde hay ayuda». Pulsa **Sigue igual** cada día. A las 36 horas sin confirmar deja de salir, pero no se borra. Si ya no se entrega, retíralo enseguida: alguien puede estar en camino.
4. Cuando llegue una donación, confírmala en **Donaciones → Confirmar recepción**.

La portada se actualiza cada dos minutos.

## Coordinación

1. Empieza en **Por atender**: muestra lo que espera una decisión.
2. Revisa primero **Reportes → Pedidos de ayuda**. La campana de arriba muestra cuántos siguen sin atender y avisa cuando llega otro, desde cualquier sección. Solo funciona con el panel abierto: túrnense para que siempre haya alguien.
3. Al atender un pedido, cambia su estado para que nadie lo repita. El historial muestra quién hizo cada cambio.
   - Los falsos o repetidos se **archivan**: salen de la bandeja, pero se conservan y se pueden recuperar.
4. Para aprobar un centro, abre **Centros y mapa → Por aprobar**, llama al contacto y comprueba el punto en el mapa. Si dice ser una institución pública, llama a su número oficial.
5. Para asignar un gestor, abre **Actualizar un centro**, elige el centro y busca **Quién lo gestiona**.
6. En **Actualizar un centro → Qué entrega a la gente** publicas a dónde puede ir quien necesita agua, comida, salud o techo. Antes de publicarlo, confirma con el lugar qué da y a qué hora. No escribas teléfonos ni nombres.
7. Un aviso publicado sale en la portada hasta que alguien lo retire.

## Medio verificado

- **Verificación → Noticias y rumores**: validar emergencias, noticias y rumores.
- **Verificación → Fuentes**: decidir qué fuentes son confiables. Todo veredicto necesita una fuente que se pueda abrir.

## Administración

- Las cuentas y los grupos se manejan en Authentik: [cómo activarlo](ESPECIFICACION_INTEGRACIONES_OFFLINE_SYNC.md#6-integración-con-authentik-gestión-de-personas-oidc-y-roles).
- Las solicitudes sobre datos personales llegan a **Reportes → Datos personales** y tienen un plazo de 15 días.
- Un pedido solo se borra para siempre si la persona pidió eliminar sus datos: archívalo y pulsa **Borrar para siempre**.
- Haz copias de los datos: [cómo hacerlas](lean/09-docker-baremetal.md#persistencia-y-respaldos).
