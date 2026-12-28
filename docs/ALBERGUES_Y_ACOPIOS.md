# Albergues y acopios del corte del 23 de diciembre

Estos son los lugares de `server/elNino2026Seed.ts` que recopiló Polimétrica, cada uno con quien lo publicó como fuente: los ids `a-26` a `a-44`, y `a-18`, `a-19` y `a-23`, que ya estaban y se completaron. Sirven para «Dónde hay ayuda» (#57) y para el mapa.

## De dónde salen

- **Publicaciones del 17 al 22 de diciembre** de municipios, ministerios, medios y organizaciones. Cada lugar se leyó contra su publicación original, y el enlace es esa publicación. Si el lugar tuvo un reporte anterior, va en `earlier`.
- **Fecha.** `published_at` es la fecha de la publicación citada. `reviewed_at` es la fecha en que se completó un registro que ya existía, sin una fuente nueva.
- **Punto en el mapa.** `location_precision` dice qué marca el punto:
  - `lugar`: el edificio mismo.
  - `esquina`: el cruce de calles que nombra la publicación.
  - `sector`: la cuadra o el barrio.
  - `recinto`: el centro del recinto.
  - Todos estos puntos salen de OpenStreetMap (© colaboradores de OpenStreetMap, licencia ODbL).
  - `ciudad`: la publicación no da la dirección y no pudimos ubicarlo (`a-23`: la PUCE figura en tres sitios distintos; `a-43`: hay dos escuelas con ese nombre; `a-44`: la escuela no está en OpenStreetMap). El registro guarda el centro de la ciudad solo para comprobar el cantón y la parroquia: no sale en el mapa ni en «Cerca de mí». El lugar va en la lista, con su dirección.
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

La Secretaría Nacional de Gestión de Riesgos publica casi a diario un informe de situación con la lista de alojamientos temporales. El del 26 de diciembre, 17:18 (N.º 168), cuenta 42 abiertos, con 756 familias y 2.288 personas.

- **Los que faltaban.** Están en `server/alberguesOficiales.ts` (`a-45` a `a-74`, `a-76` a `a-78`), con el día en que abrieron y cuántas personas acogían.
- **Los que ya estaban.** `a-18`, `a-19`, `a-23`, `a-29`, `a-36`, `a-37` y `a-42` pasan a la cifra y la fecha del informe. Lo anterior queda en `earlier`.
- **Sin punto.** El informe no trae direcciones. Solo tres tienen un edificio seguro en OpenStreetMap (`a-54`, `a-65` y `a-72`). Los demás salen en la lista con su parroquia, sin punto en el mapa.
- **Listos, sin abrir.** El informe pone a `a-21` (Portovelo) y `a-31` (Coliseo 3000, Machala) como «implementados». Quedan en la lista «Por confirmar» y dicen que hay que preguntar antes de ir. `a-20` (La Alborada 2, Santa Rosa) queda igual, porque parece la «Casa Comunal La Alborada» del informe.
- **Cerrados.** `a-32` (CAMI Pascuales) y `a-50` (María Esperanza, Chamanga) salen de la lista: el informe dice que cerraron el 13 de noviembre y el 26 de diciembre.
- **Aparte.** `a-43`, `a-75` y `a-88` llevan el informe provincial de Esmeraldas (N.º 4, 26 de diciembre, 18:48), que es de más tarde. `a-88` (María Belén, Vuelta Larga) solo está en ese.
- **Qué no se carga.** Los cerrados y los que figuran como «implementados», que están listos pero no han abierto. Tampoco se cambia el exgeriátrico de Manta (`a-28`): el informe lo da por abierto, pero no dice si recuperó cupo.

Con un informe nuevo se actualizan la fecha, el enlace y la tabla de ese archivo. El que el informe dé por cerrado lleva `cerrado` con el día y se queda en la tabla: así la web deja de mostrarlo abierto.

## Acopios de Quito (26 de diciembre)

`a-79` a `a-87` son los nueve puntos de la campaña municipal «Dona con Corazón», en `server/acopiosQuito.ts`.

- **Fuente.** Metro Ecuador, el 26 a las 16:55, con las direcciones y los horarios del Municipio. Ocho de los nueve ya estaban en la lista de Quito Informa del 8 de diciembre; el de Calderón es nuevo.
- **Fin de semana.** Solo atiende el del Bicentenario.
- **Mapa.** Llevan punto el CCI y el Patronato, que están en OpenStreetMap. Los demás van en la lista con su dirección.

## Bono de Contingencia

«Dónde hay ayuda» explica cómo saber si una familia tiene el bono y enlaza la consulta oficial.

- **Consulta:** `siimtdh.trabajo.gob.ec/public/bono-contingencia`, enlazada en la portada de `desarrollohumano.gob.ec`. La cédula se escribe allá; la app no la pide ni la guarda.
- **Monto, cobro y trámite:** [Vistazo, 28 de diciembre](https://www.vistazo.com/actualidad/2026-12-28-bono-contingencia-el-oro-machala-manabi-lluvias-fenomeno-el-nino-PL11385947), con datos del Ministerio de Trabajo y Desarrollo Humano.
- **Qué revisar:** el monto cambia con la canasta familiar vital del mes de la emergencia. Si el Ministerio cambia la dirección, se corrige `BONO_URL` en `src/public/views/DondeHayAyuda.tsx`.
- **Crédito:** Polimétrica.
