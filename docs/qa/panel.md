# Guiones del panel

Cómo se usan: [README](README.md).

## PAN-01 · Entrar y salir con credencial

- **Rol:** coordinación
- **Pasos:** en el panel, pulsar «Entrar». Probar una credencial falsa y luego la buena. Recargar. Cerrar la sesión.
- **Resultado esperado:** la falsa se rechaza con un mensaje. Con la buena se ve «Por atender» y sigue abierta al recargar. Al salir ya no se ven datos privados, ni al recargar.

## PAN-02 · Entrar con cuenta propia

- **Rol:** cada uno de los cinco roles
- **Pasos:** pulsar «Entrar con mi cuenta», escribir usuario y contraseña en Authentik (simulado) y volver.
- **Resultado esperado:** vuelve al panel con su nombre y el rol de su grupo. Al salir también se cierra la sesión de Authentik.

## PAN-03 · Cuenta sin permisos o entrada cancelada

- **Rol:** persona sin grupo
- **Pasos:** entrar con una cuenta sin grupo. En otro intento, pulsar «Cancelar» en Authentik.
- **Resultado esperado:** el panel explica cada caso y no abre sesión.

## PAN-04 · Cada sección abre sin errores

- **Rol:** visitante y cada uno de los cinco roles
- **Cubre:** `#panel`, `#reportes`, `#timeline`, `#centros`, `#danos`, `#donaciones`, `#voluntarios`, `#verificacion`, `#paquidermus`, `#mesh`, `#federado`, `#ontologia`, `#personas`, `#informes`, `#stack`, `#api`, `#solicitudes`, `#noticias`, `#entidades`, `#ucan`, `#federated`, `#ontology`
- **Pasos:** abrir cada dirección del panel.
- **Resultado esperado:** muestra su título, sin errores en la consola, sin respuestas rechazadas y sin desborde horizontal.

## PAN-05 · Cada pestaña abre sin errores

- **Rol:** administración
- **Cubre:** `Reportes > Pedidos de ayuda`, `Reportes > Muro`, `Reportes > Por revisar`, `Reportes > Publicados`, `Reportes > Agregar`, `Reportes > Datos personales`, `Centros y mapa > Centros`, `Centros y mapa > Solicitudes y avisos`, `Centros y mapa > Lo que dice la gente`, `Vías, alertas y gobernanza > Vías y daños`, `Vías, alertas y gobernanza > Alertas y noticias`, `Vías, alertas y gobernanza > Entidades`, `Donaciones > Registrar`, `Donaciones > Seguimiento`, `Donaciones > Confirmar recepción`, `Voluntarios > Actividades`, `Voluntarios > Personas`, `Voluntarios > Inscribir`, `Voluntarios > Tareas desde casa`, `Herramientas de verificación > Fuentes`, `Herramientas de verificación > Noticias y rumores`, `Herramientas de informes y datos > Buscar y leer`, `Herramientas de informes y datos > Crear un informe`, `Stack y documentación > Sistema`, `Stack y documentación > Para colaborar`, `Stack y documentación > Lo que viene`, `Secciones de API > Direcciones`, `Secciones de API > Agentes de IA`, `Secciones de API > Conectores`, `Secciones de API > Leer una nota`, `Herramientas de la red > Cargas`, `Herramientas de la red > Urgencia`, `Herramientas de la red > Radio y SMS`, `Herramientas de la red > Servidores y permisos`, `Herramientas de la red > Instalar un servidor`, `Herramientas de tipos de datos > Tipos`, `Herramientas de tipos de datos > Conexiones`, `Herramientas de tipos de datos > Explorar datos`, `Herramientas de tipos de datos > Servicios externos`, `Herramientas sin conexión y QR > Crear permiso`, `Herramientas sin conexión y QR > Comprobar permiso`, `Herramientas sin conexión y QR > Pasar datos sin internet`, `Herramientas sin conexión y QR > Enlaces y QR`, `Ficha > Datos`, `Ficha > Mensaje interno`
- **Pasos:** en cada sección con pestañas, abrirlas todas.
- **Resultado esperado:** cada una queda marcada y muestra contenido, sin errores ni desborde.

## PAN-06 · Moverse por el menú

- **Rol:** visitante
- **Pasos:** abrir el menú (en el celular, con su botón), ir a «Centros y mapa» y a una sección de «Técnico». Volver con Atrás. Ir al sitio público.
- **Resultado esperado:** la sección actual queda marcada. En el celular el menú se cierra al elegir. Atrás funciona. «Aplicaciones y claves» no se ofrece a visitantes.

## PAN-07 · Enlaces directos del panel

- **Rol:** visitante
- **Cubre:** `#centro-…`, `#lote-…`, `#fuente-…`, `/r/…`
- **Pasos:** abrir el enlace de un centro, el de una donación, el de una fuente y el enlace corto de una etiqueta QR.
- **Resultado esperado:** cada uno abre lo que nombra. El QR lleva a la donación, pero no confirma nada por sí solo.

## PAN-08 · Buscar y ajustar la pantalla

- **Rol:** visitante
- **Pasos:** abrir «Buscar», escribir el nombre de una sección y abrirla. En «Pantalla y lectura», elegir pantalla oscura y recargar.
- **Resultado esperado:** la búsqueda lleva a la sección. El ajuste se conserva.

## PAN-09 · Saber que falta la clave de cifrado

- **Rol:** administración, coordinación, medio verificado y visitante
- **Pasos:** con un servidor sin `LOPDP_HMAC_KEY`, abrir el panel como visitante y luego con cada rol. Poner la clave, reiniciar y volver a entrar.
- **Resultado esperado:** administración y coordinación ven que los pedidos se guardan sin cifrar y cómo resolverlo. Los demás no ven el aviso, ni en la respuesta del servidor. Con la clave puesta desaparece.
