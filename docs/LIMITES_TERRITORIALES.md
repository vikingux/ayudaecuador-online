# Límites de cantones y parroquias

Capas GeoJSON (RFC 7946, WGS84) para dibujar en el mapa los 222 cantones y las 1.049 parroquias del Ecuador, cada una con su código DPA. Sirven para ubicar un pedido o un centro en su parroquia y para pintar una zona afectada.

## Fuente y licencia

- **Límites:** Ministerio de Gobierno del Ecuador (antes CONALI), [«Organización Territorial Parroquial», corte del 3 de febrero de 2026](https://www.datosabiertos.gob.ec/dataset/organizacion-territorial-parroquial), en el catálogo de datos abiertos del Estado. Licencia CC BY: quien los use cita la fuente.
- **Nombres:** los de la capa oficial. Tres van con la escritura del Clasificador Geográfico Estadístico DPA 2026 del INEC: Tanicuchí, Bahía de Caráquez y General Leonidas Plaza Gutiérrez.
- **Procesado por Polimétrica.** Cada archivo lleva la fuente, la licencia y el crédito en su encabezado.

## Archivos

| Archivo | Qué trae | Peso (gzip) |
| --- | --- | --- |
| `public/geo/cantones.geojson` | Los 222 cantones del país | ≈ 290 KB |
| `public/geo/parroquias/indice.json` | Las 24 provincias, con su archivo, cuántas parroquias trae y su caja (`[oeste, sur, este, norte]`) | 1 KB |
| `public/geo/parroquias/01.geojson` … `24.geojson` | Las parroquias de una provincia, por su código DPA | 6 a 47 KB cada uno |
| `public/geo/provincias/01.geojson` … `24.geojson` | Los cantones y las parroquias de una provincia en un solo archivo, para el mapa | 7 a 75 KB cada uno; el mayor es Manabí |

Las parroquias van por provincia para que un teléfono con poca señal baje solo la que está mirando. El mapa puede leer el índice, ver qué cajas tocan la pantalla y pedir esos archivos. Ninguno entra en la descarga inicial de la app (el `globPatterns` de `vite.config.ts` no incluye `.geojson`).

## Campos

Cantón: `dpa_canton` (4 dígitos), `canton`, `dpa_provincia` (2 dígitos), `provincia`.

Parroquia: `dpa_parroquia` (6 dígitos), `parroquia`, `tipo`, y los cuatro del cantón.

En `provincias/`, cada entidad lleva además `nivel`: `canton` o `parroquia`. Las geometrías son las mismas de `cantones.geojson` y `parroquias/`: `node scripts/limites-territoriales.mjs --solo-provincias` las rehace desde esos archivos.

`tipo` puede ser:

- `cabecera_cantonal`: la parroquia urbana de la capital del cantón. La capa oficial reúne en ella a todas las parroquias urbanas de esa ciudad: por ejemplo, Guayaquil es un solo polígono.
- `rural`.
- `zona_en_estudio`: un límite que el Estado aún no fija.

Los nombres van en mayúsculas, como en la fuente. Ningún archivo trae otros campos: la prueba lo comprueba.

## Casos especiales

- **Sevilla Don Bosco (1413)** es el cantón 222, creado por ley en el Registro Oficial n.º 676 del 5 de noviembre de 2024. El buscador de ciudades (`src/data/ecuadorCities.ts`) todavía no lo tiene.
- **Juval (900651)** es una zona en estudio entre Cañar y Chimborazo. No pertenece a ningún cantón, así que sus campos de cantón y provincia van en `null`. Aparece en los archivos `03` y `06`: quien junte varias provincias la reconoce por su `dpa_parroquia`.
- **Sinaí-Cuchaentza (140190)** es una zona en estudio entre dos parroquias de Morona, y por eso sí forma parte del cantón Morona.
- **Islotes sin parroquia.** La capa oficial agrupa 46 islotes de la costa bajo «ISLA», sin código (11 km² en total; por ejemplo, la isla de La Plata). No es una parroquia y no se incluye.

## Precisión

Los bordes están simplificados a 200 m, con coordenadas de 5 decimales. Los cantones salen de unir sus parroquias, así que sus bordes coinciden exactamente. Comparado con la capa oficial completa, el área de 98 de cada 100 parroquias cambia menos del 1,5 % y la del país cambia menos del 0,1 %. Los islotes de menos de 0,2 km² se quitan.

Sirven para ubicar y para pintar el mapa. **No sirven para deslindar** ni para decidir a qué parroquia pertenece un punto que cae justo en el borde.

## Regenerar

Cuando el Ministerio publique un corte nuevo:

1. Descarga el `.7z` de la página de la fuente y descomprímelo.
2. Corre `node scripts/limites-territoriales.mjs "ruta/ORGANIZACION_TERRITORIAL_PARROQUIAL.shp"`. Necesita internet: instala mapshaper en una carpeta temporal y no lo agrega a las dependencias.
3. Actualiza la fecha del corte en el script, corre `npm test` y revisa el diff: cada entidad va en su propia línea.

## Ejemplo con Leaflet

```ts
const cantones = await fetch('/geo/cantones.geojson').then((r) => r.json());
L.geoJSON(cantones, {
  style: { color: '#57534e', weight: 1, fill: false },
  interactive: false,
}).addTo(map);
```
