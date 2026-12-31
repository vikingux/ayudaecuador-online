# Carreteras con número

Capas GeoJSON (RFC 7946, WGS84) con las troncales y vías primarias de la red estatal que tienen número (E10, E15, E20, E35…), partidas por provincia. Sirven para que quien mira una vía cortada sepa de qué carretera se trata y por dónde pasa.

**Dicen qué carretera es, no dónde está el daño.** El tramo afectado sigue en el texto de la vía, que es lo que vale.

## Fuente y licencia

- **Trazado y números:** © colaboradores de [OpenStreetMap](https://www.openstreetmap.org/copyright), extracto del 23 de diciembre de 2026. Licencia ODbL 1.0: quien use estos archivos cita a OpenStreetMap y comparte con la misma licencia lo que derive de ellos.
- **Procesado por Polimétrica.** Cada archivo lleva la fuente, la licencia y el crédito en su encabezado.
- El mapa muestra «Carretera E20 (OpenStreetMap)» en su leyenda cada vez que dibuja una.

## Archivos

| Archivo | Qué trae | Peso |
| --- | --- | --- |
| `public/geo/rutas/indice.json` | Las 24 provincias, con su archivo y los números que pasan por ella | 3 KB |
| `public/geo/rutas/01.geojson` … `24.geojson` | Las carreteras con número de una provincia, recortadas en su borde | 2 a 70 KB cada uno (1 a 19 KB con gzip) |

En total son 63 números y 699 KB (199 KB con gzip). Ninguno entra en la descarga inicial de la app: el mapa baja solo el archivo de la provincia de la vía que se eligió, y lo guarda para verlo sin señal (`ayudaec-rutas` en `vite.config.ts`).

Son 24 archivos aunque hoy los usen pocas vías: **cualquier vía que el equipo cargue con su troncal ya se dibuja, sin tocar código.**

Van por provincia, igual que los [límites de parroquias](LIMITES_TERRITORIALES.md), para que un teléfono con poca señal baje lo justo.

## Campos

Cada entidad es una `MultiLineString` con un solo campo, `ref`: el número, por ejemplo `E20`. Una carretera que cruza la provincia en varios pedazos es una sola entidad.

No llevan nombres de vías, de calles ni de lugares: la prueba lo comprueba.

Los números van como en la red estatal: `E` y cifras, a veces con una letra (`E584A`). Lo que en OpenStreetMap viene como «E 15», «e-15» o «E15;E40» se lee como `E15`, o como `E15` y `E40`. Las vías provinciales y cantonales (por ejemplo, «MA-12») se dejan fuera.

## Precisión

El trazo está simplificado a 40 m y las coordenadas van con 5 decimales. A la escala de una provincia no se nota.

Sirven para reconocer la carretera en el mapa. **No sirven para medir distancias ni para ubicar un kilómetro.**

## Qué vía lleva número

Una vía del seed lleva `route_ref` solo si **su fuente nombra la troncal** y ese número pasa por su provincia en OpenStreetMap. No se deduce por el nombre de los pueblos ni por cercanía.

Por ejemplo:

| Vía | Número | Dónde lo dice |
| --- | --- | --- |
| v-05 | E15 | Su título |
| v-13 | E15 | Su título |
| v-15 | E582 | Su título y su dirección |
| v-22 | E20 | Su título |
| v-43 | E15 | Su título |
| v-50 | E15 | Su dirección |
| v-51, v-52, v-53, v-55 | E15 | Su título |
| v-82 | E25 | Su título y su dirección |

Dos se quedan sin número a propósito:

- **v-20 (Zamora Chinchipe).** Su fuente dice E35, pero en OpenStreetMap ese tramo es la E682. Hasta que una de las dos se aclare, no se anota ninguno.
- **v-17 (Los Ríos).** La E25 es solo por donde se entra: el corte es en la vía Caracol – La Unión, que sale de ella.

Para agregar una, se escribe `route_ref: 'E20'` junto a su provincia en `server/elNino2026Seed.ts`. `tests/rutas.test.ts` comprueba que el número esté en el texto de la vía y que su archivo lo traiga.

## En la web

- La ficha de la vía muestra «Carretera: E20» como su primer dato.
- Al elegir la vía, `src/public/routes.ts` baja el archivo de su provincia y `PublicOsmMap.tsx` dibuja esa carretera en gris, debajo de los puntos. Si la vía no tiene punto, el mapa se acerca a la carretera.
- Si el archivo no llega (sin señal y sin copia guardada), la vía sigue en la lista con su número y el mapa no dibuja nada. No sale ningún error.
- Las copias que ya estaban guardadas reciben el número del seed al arrancar el servidor.

## Regenerar

Cuando haya que actualizar el trazado:

1. Baja el extracto de Ecuador de [Geofabrik](https://download.geofabrik.de/south-america/ecuador.html).
2. Saca las vías principales con [osmium](https://osmcode.org/osmium-tool/):

   ```bash
   osmium tags-filter ecuador-latest.osm.pbf w/highway=motorway,trunk,primary -o vias.osm.pbf
   osmium export vias.osm.pbf --geometry-types=linestring -o vias.geojson
   ```

3. Corre `node scripts/rutas-osm.mjs vias.geojson AAAA-MM-DD`, con la fecha del extracto. Necesita internet: instala mapshaper en una carpeta temporal y no lo agrega a las dependencias. Recorta con `public/geo/parroquias/`, así que las provincias son las mismas.
4. Corre `npm test` y revisa el diff: cada carretera va en su propia línea. Si una vía del seed deja de encontrar su número, la prueba lo dice.
