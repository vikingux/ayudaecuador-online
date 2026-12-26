# Albergues y acopios del corte del 23 de diciembre

Estos son los lugares de `server/elNino2026Seed.ts` que recopiló Polimétrica, cada uno con quien lo publicó como fuente: los ids `a-26` a `a-42`, y `a-18`, `a-19` y `a-23`, que ya estaban y se completaron. Sirven para «Dónde hay ayuda» (#57) y para el mapa.

## De dónde salen

- **Publicaciones del 17 al 22 de diciembre** de municipios, ministerios, medios y organizaciones. Cada lugar se leyó contra su publicación original, y el enlace es esa publicación. Si el lugar tuvo un reporte anterior, va en `earlier`.
- **Fecha.** `published_at` es la fecha de la publicación citada. `reviewed_at` es la fecha en que se completó un registro que ya existía, sin una fuente nueva.
- **Punto en el mapa.** `location_precision` dice qué marca el punto:
  - `lugar`: el edificio mismo.
  - `esquina`: el cruce de calles que nombra la publicación.
  - `sector`: la cuadra o el barrio.
  - `recinto`: el centro del recinto.
  - Todos estos puntos salen de OpenStreetMap (© colaboradores de OpenStreetMap, licencia ODbL).
  - `ciudad`: la publicación no da la dirección y no pudimos ubicarlo (solo `a-23`: la PUCE figura en tres sitios distintos). El registro guarda el centro de la ciudad solo para comprobar el cantón y la parroquia: no sale en el mapa ni en «Cerca de mí». El lugar va en la lista, con su dirección.
- **Cantón y parroquia.** Los códigos del DPA (`dpa_canton`, `dpa_parroquia`) son los de `public/geo`, y la prueba comprueba que cada punto cae dentro de ellos.
- **Repetidos.** `merged_into` une dos reportes del mismo lugar: `a-30` es el mismo coliseo que `a-29`. El repetido queda en el historial del equipo y su fuente pasa al que se muestra.
- **Sin datos personales.** No hay teléfonos, correos, cuentas ni nombres de personas.

## Qué no se agregó

- Los acopios que ya son puntos oficiales del MTDH o de la Asamblea (`src/data`) no se repiten. Tampoco los que ya estaban en el registro base.
- Un lugar sin dirección ni referencia no entra: no hay a dónde ir.

## Cuándo vence

- Los datos son un corte: dicen lo que se publicó hasta el 22 de diciembre.
- Pasadas 48 horas desde su fecha, la app los muestra con «Puede haber cambiado». Sale de la lista el lugar que no está activo, como el exgeriátrico de Manta, sin cupo desde el 21 de diciembre.
- Para que un lugar vuelva a estar al día, el equipo lo confirma o lo actualiza desde «Actualizar un centro». Si alguien del equipo lo editó, una versión nueva del código no pisa ese cambio.

## Albergues del informe oficial

La Secretaría Nacional de Gestión de Riesgos publica casi a diario un informe de situación con la lista de alojamientos temporales. El del 25 de diciembre, 16:20 (N.º 166), cuenta 39 abiertos, con 675 familias y 2.043 personas.

- **Los que faltaban.** Son 30 y están en `server/alberguesOficiales.ts` (`a-45` a `a-74`), con el día en que abrieron y cuántas personas acogían.
- **Los que ya estaban.** `a-18`, `a-19`, `a-23`, `a-29`, `a-36`, `a-37` y `a-42` pasan a la cifra y la fecha del informe. Lo anterior queda en `earlier`.
- **Sin punto.** El informe no trae direcciones. Solo tres tienen un edificio seguro en OpenStreetMap (`a-54`, `a-65` y `a-72`). Los demás salen en la lista con su parroquia, sin punto en el mapa.
- **Qué no se carga.** Los cerrados y los que figuran como «implementados», que están listos pero no han abierto. Tampoco se cambia el exgeriátrico de Manta (`a-28`): el informe lo da por abierto, pero no dice si recuperó cupo.

Con un informe nuevo se actualizan la fecha, el enlace y la tabla de ese archivo. El que ya no figure como abierto se quita de la tabla solo si el informe lo da por cerrado.
