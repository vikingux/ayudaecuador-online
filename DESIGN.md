# Diseño del sitio público

Vale para `src/public/` y para el panel del equipo (`src/AdminApp.tsx`), que usa los mismos tokens desde `src/index.css` y sus propios componentes en `src/components/ui/admin.tsx`.

**Para quién:** familias en una inundación, con un Android barato, mala señal, sol en la pantalla y prisa. Algunas personas son mayores o leen poco.

## Principios

1. **La portada primero pregunta.** La primera pantalla tiene tres acciones, dos entradas más discretas (dónde hay ayuda y consultar mi pedido) y el 911. Enseguida, cómo está la situación. Cada enlace sale una sola vez.
2. **Una decisión a la vez.** Una pantalla, una acción principal. Los detalles se abren al tocarlos.
3. **La letra manda.** La jerarquía sale del tamaño y del peso, no de cajas ni adornos.
4. **Sin señal también sirve.** Todo funciona como lista. El mapa es un extra y nunca puede romper la página.
5. **Decir solo lo que sabemos.** Cada dato lleva su fecha y su fuente. Si falta algo, se dice.

La idea visual son las **señales de carretera**: amarillo con negro para pedir ayuda, azul para donar, blanco para reportar. Van planos, sin borde interior ni flecha.

## Pantallas

| Dirección | Para qué |
|---|---|
| `#` | Elegir: ayuda, donar o reportar. Después, la situación y tres textos cortos: peligro, pedir y donar |
| `#ayuda`, `#reportar` | Formularios privados con fotos (van a `/api/v1/quick-reports`) |
| `#donde-hay-ayuda` | A dónde ir a recibir agua, comida, salud o techo. Solo lo confirmado y vigente. Al final explica cómo funciona la lista y cómo agregar un centro. Lo que se dona va en `#donar` |
| `#donar` | Qué llevar y a dónde |
| `#mapa` | Qué está pasando: vías, lluvia, alertas y albergues, un tema a la vez y con el mapa arriba |
| `#datos` | Los mismos registros para medios e instituciones: resumen, descarga, cómo citar y API |
| `#vias`, `#lluvia`, `#alertas`, `#albergues` | Abren `#mapa` con ese tema elegido |
| `#necesidades` | El mismo mapa para quien quiere donar: lo que se necesita y los centros |
| `#provincias` | Qué pasa en una provincia: alertas, vías y puntos de donación. En el teléfono, el mapa dibujado va después de las vías |
| `#relevo` | Llevar pedidos de ayuda desde una zona sin señal. Los pasos de quien pide ayuda van plegados en `#ayuda`, no en la portada. `#relevo-…` es el código de un pedido |
| `#quienes-somos` | Quiénes somos, de dónde salen los datos y contacto |

Cualquier otra dirección abre el panel, que se descarga aparte. Es público: sin credencial, su inicio explica qué se puede ver y hacer; con credencial, muestra lo que está por atender.

## Fichas de diseño

Están en `src/public/design/tokens.css`. No se escriben colores ni tamaños sueltos en los componentes.

**Letra:** Atkinson Hyperlegible Next, hecha por el Braille Institute para distinguir letras parecidas (I, l, 1; O, 0). Un solo archivo de 34 KB, servido desde el sitio. Licencia OFL.

| Uso | Ficha | Móvil | Desde 900 px |
|---|---|---|---|
| Pregunta de portada | `--pub-t-display` | 44 px | 64 px (88 px desde 1024) |
| Título de pantalla | `--pub-t-h1` | 36 px | 44 px (36 px junto al mapa) |
| Título de sección | `--pub-t-h2` | 26 px | 26 px |
| Nombre en una lista | `--pub-t-row` | 20 px | 20 px |
| Texto y campos | `--pub-t-body` | 18 px | 18 px |
| Dato secundario (mínimo) | `--pub-t-meta` | 17 px | 17 px |

**Color** (tema claro; hay sepia, oscuro y alto contraste)

| Ficha | Valor | Uso |
|---|---|---|
| `--pub-ink` / `--pub-ground` | `#0e1726` / `#ffffff` | Texto y fondo |
| `--pub-ink-2` | `#3a4658` | Texto secundario |
| `--pub-yellow` | `#ffc91f` | Pedir ayuda y punto elegido. Siempre con texto negro |
| `--pub-blue` | `#0a4a9e` | Donar, enlaces y botón principal |
| `--pub-danger-fill` | `#c4161c` | Solo 911, peligro y vía cerrada |
| `--pub-success` | `#0b6638` | Solo confirmar algo hecho |

**Espacio:** `--pub-s1` a `--pub-s8` (4, 8, 12, 16, 24, 32, 48, 72 px). **Toque:** 48 px como mínimo, 52 px en botones. **Esquinas:** 10 px en controles, 16 px en señales.

## Componentes

En `src/public/design/ui.tsx`:

- `Button`, `ButtonLink`: `primary` (uno por pantalla), `quiet`, `danger` (solo 911), `inverse` (sobre rojo).
- `Call911`: siempre visible en la cabecera.
- Menú (`.pub-bar` en `PublicApp.tsx`): en el teléfono va fijo abajo y tiene dos lados: «Ayuda» (pedir, donar, reportar) e «Información» (`#mapa` y sus temas). A «Tu provincia» se llega desde Información. No sale en los formularios. Desde 64 rem lo reemplaza el de arriba.
- `Field`, `ChoiceGroup`, `FieldError`: etiqueta visible, ayuda debajo y error junto al campo, con palabras.
- `PhotoPicker`: cámara o galería, hasta 3 fotos. Se reducen en el teléfono antes de enviar.
- `Notice`: `danger`, `alarm`, `warn`, `success`, `info`. Como mucho uno a la vista.
- `Skeleton`, `LoadError`: cargando, y fallo con botón para reintentar.

Compartidos por Donar y Mapa:

- `ItemList`: nombre y dirección a la vista; horario, fecha, fuente y «Cómo llegar» al abrir.
- `PlaceFilter`: «Cerca de mí» o provincia. La ubicación no sale del teléfono.
- `MapPanel`: el mapa, con todos sus fallos contenidos.

## Portada, más abajo

- Texto corto: lo que ya dice otra página no se repite aquí.
- Sin franjas de color, cajas ni números grandes. Separan las líneas finas y el espacio.
- En pantalla grande, la situación va a la derecha de las acciones.
- La situación se descarga cuando está por verse y siempre dice de cuándo es. La portada no carga el mapa.
- Los consejos de seguridad necesitan una fuente. Sin fuente, solo se dice que llamen al 911.

## Mapa

- **Una capa a la vez**, con su cantidad calculada de los datos cargados. La provincia filtra todas.
- **Lista y mapa van juntos:** elegir en uno muestra lo mismo en el otro.
- **Pantalla grande:** lista a la izquierda, mapa fijo a la derecha. **Teléfono:** el mapa arriba, en la primera pantalla, con los temas en una fila de iconos, todos a la vista, y la lista debajo. En `#mapa` ya sale abierto. Con el ahorro de datos activo, y en las demás páginas, espera un toque en «Ver mapa».
- **Puntos:** azul, centro; rojo, vía cerrada; naranja, vía con problemas; amarillo y más grande, el elegido. Cambian también de dibujo, no solo de color. En las vías, la leyenda va junto al mapa.
- **Puntos clave** (`keyPoints.ts`): debajo del mapa, una tabla de hasta seis renglones con lo que hay que saber de cada tema. Sale de los mismos datos de la lista y siempre termina con qué cuidar. El detalle va después.
- **Orden de los temas:** vías, lluvia, alertas y albergues. `#mapa` abre en las vías. Los nombres van en una sola línea.
- **Lluvia** (`views/Lluvia.tsx`): todo el país por cantón, hoy y mañana. Al tocar un cantón el mapa se acerca a su provincia. El dibujo es `public/geo/cantones-dibujo.json` (32 KB comprimido), que sale de `scripts/cantones-dibujo.ts`. Siempre dice que es un pronóstico y no una alerta, y que poca lluvia no significa que no haya peligro.
- **Fondo apagado,** para que manden los puntos y las vías.
- **Grupos:** los puntos que se taparían se juntan con su número. Al tocar, el mapa se acerca.
- **Manda la dirección escrita.** «Cómo llegar» usa la dirección, no las coordenadas, y se avisa que los puntos son aproximados.
- **Límites solo con una provincia elegida:** en negro al 50 % y fino, para contrastar con el agua sin tapar los puntos. Las parroquias salen punteadas al acercar. Al tocar, dice el cantón y la parroquia. Se descarga solo esa provincia, y si falla el mapa sigue igual.
- **El mapa siempre se ve.** En vías, lluvia, alertas y albergues, el mapa va arriba y la lista debajo. Elegir una provincia o un registro no lo quita, aunque no haya nada que marcar. Los textos van debajo del mapa, nunca encima. Solo se esconde si la persona lo oculta, ahorra datos o no tiene conexión.
- **Alertas** (`alertMap.ts`): sin ninguna elegida, se pintan los cantones con alertas. Amarillo, alerta para toda la provincia; naranja, una o dos que nombran el cantón; rojo, tres o más. El color cuenta alertas, no gravedad, y la leyenda lo dice. Al tocar un cantón salen sus alertas. Usa el mismo dibujo liviano de la lluvia; con una provincia elegida, sus límites exactos.
- **Zona de una alerta:** al elegirla, se pinta en ámbar el cantón o la parroquia que nombra la fuente. Si no nombra ninguno, va la provincia entera y se dice. Siempre se avisa que lo que queda sin color también puede tener riesgo.
- **Nunca se inventa un punto.** Lo que no tiene lugar exacto queda en la lista, y se avisa encima del mapa: cuántos faltan y, en las vías, cuántas están cerradas.
- **El mapa es de OpenStreetMap,** sin clave ni costo. Google Maps solo se usa en enlaces, como «Cómo llegar».
- **Si el mapa falla,** queda la lista y desaparece el botón.

Para agregar una capa: `useLayers` en `src/public/data.ts` y su texto en `LAYERS`, en `src/public/views/Mapa.tsx`.

## Cómo escribir

- De tú, con tildes, frases cortas. El botón dice lo que hace: «Pedir ayuda», no «Enviar».
- Palabras de la calle. Nada de siglas sin explicar ni términos del sistema.
- No prometer: «Guardamos tu pedido», nunca «La ayuda va en camino».
- Repetir donde importe que esto no avisa al ECU 911.
- Un error dice qué pasó y qué hacer: «Escribe un teléfono para poder comunicarnos».
- Un dato viejo se muestra con su fecha. Uno sin confirmar no se publica, o dice «Por confirmar».

## Sí y no

| Sí | No |
|---|---|
| Líneas finas entre filas | Tarjetas dentro de tarjetas |
| Rojo solo para peligro | Rojo para llamar la atención |
| Estado con icono y palabra | Estado solo con color |
| Iconos que ayudan a reconocer | Emojis o iconos de adorno |
| Título directo | Textos pequeños en mayúsculas encima del título |
| Movimiento de 150 a 200 ms al tocar | Animaciones de entrada, degradados, brillos |

## Antes de publicar un cambio

Revisa a 320, 360, 768 y 1440 px, en claro y oscuro, con la letra al 150 %, solo con teclado, sin conexión y sin clave de mapa.
