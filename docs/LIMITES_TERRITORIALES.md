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
| `public/geo/cantones-dibujo.json` | Los 222 cantones ya dibujados, con sus parroquias rurales, para los mapas de lluvia y de alertas de todo el país | ≈ 32 KB |

Las parroquias van por provincia para que un teléfono con poca señal baje solo la que está mirando. El mapa puede leer el índice, ver qué cajas tocan la pantalla y pedir esos archivos. Ninguno entra en la descarga inicial de la app (el `globPatterns` de `vite.config.ts` no incluye `.geojson`).

## Campos

Cantón: `dpa_canton` (4 dígitos), `canton`, `dpa_provincia` (2 dígitos), `provincia`.

Parroquia: `dpa_parroquia` (6 dígitos), `parroquia`, `tipo`, y los cuatro del cantón.

`tipo` puede ser:

- `cabecera_cantonal`: la parroquia urbana de la capital del cantón. La capa oficial reúne en ella a todas las parroquias urbanas de esa ciudad: por ejemplo, Guayaquil es un solo polígono.
- `rural`.
- `zona_en_estudio`: un límite que el Estado aún no fija.

Los nombres van en mayúsculas, como en la fuente. Ningún archivo trae otros campos: la prueba lo comprueba.

## Casos especiales

- **Sevilla Don Bosco (1413)** es el cantón 222, creado por ley en el Registro Oficial n.º 676 del 5 de noviembre de 2024. El buscador de ciudades (`src/data/ecuadorCities.ts`) ya lo tiene, con su cabecera.
- **Juval (900651)** es una zona en estudio entre Cañar y Chimborazo. No pertenece a ningún cantón, así que sus campos de cantón y provincia van en `null`. Aparece en los archivos `03` y `06`: quien junte varias provincias la reconoce por su `dpa_parroquia`. En el mapa de lluvia queda en blanco.
- **Sinaí-Cuchaentza (140190)** es una zona en estudio entre dos parroquias de Morona, y por eso sí forma parte del cantón Morona.
- **Islotes sin parroquia.** La capa oficial agrupa 46 islotes de la costa bajo «ISLA», sin código (11 km² en total; por ejemplo, la isla de La Plata). No es una parroquia y no se incluye.

## Precisión

Los bordes están simplificados a 200 m, con coordenadas de 5 decimales. Los cantones salen de unir sus parroquias, así que sus bordes coinciden exactamente. Comparado con la capa oficial completa, el área de 98 de cada 100 parroquias cambia menos del 1,5 % y la del país cambia menos del 0,1 %. Los islotes de menos de 0,2 km² se quitan.

Sirven para ubicar y para pintar el mapa. **No sirven para deslindar** ni para decidir a qué parroquia pertenece un punto que cae justo en el borde.

## Regenerar

Cuando el Ministerio publique un corte nuevo:

1. Descarga el `.7z` de la página de la fuente y descomprímelo.
2. Corre `node scripts/limites-territoriales.mjs "ruta/ORGANIZACION_TERRITORIAL_PARROQUIAL.shp"`. Necesita internet: instala mapshaper en una carpeta temporal y no lo agrega a las dependencias.
3. Corre `node --import tsx scripts/cantones-dibujo.ts` para rehacer el dibujo de los mapas de lluvia y de alertas.
4. Actualiza la fecha del corte en el script, corre `npm test` y revisa el diff: cada entidad va en su propia línea.

## En el mapa público

`src/public/boundaries.ts` baja el archivo de la provincia elegida, separa los bordes de provincia, cantón y parroquia, y dice en qué cantón y parroquia cae un punto. Los dibuja `PublicOsmMap.tsx`. Las cajas de cada provincia están copiadas ahí para acercar el mapa sin esperar la descarga: al regenerar las capas, una prueba avisa si cambiaron.

La zona en estudio Juval no se dibuja ni se asigna a ninguna provincia.

## En las alertas

`readZone` busca en el texto de la alerta los cantones y parroquias rurales que nombra, solo dentro de sus provincias y por su nombre completo. Lo que va entre paréntesis no cuenta. Si un nombre no se reconoce o puede ser de dos lugares, no se pinta. Si no reconoce ninguno, se pintan las provincias enteras.

Las alertas que salen de los registros revisados usan como texto su ciudad, dentro de su provincia (`src/public/alertZone.ts`). Si la ciudad nombra varios lugares y alguno no es un cantón o cabecera de esa provincia, la alerta no lleva zona: pintar una parte haría ver la mitad del aviso como si fuera todo.

## En los pedidos de ayuda

La bandeja de coordinación dice en qué cantón y parroquia cae cada pedido con ubicación, y deja filtrar por cantón. Lo calcula `locate` en el navegador de quien atiende: el punto no se envía a ningún lado y el resultado no se guarda. Un pedido sin ubicación sale como «Sin cantón conocido»: no se adivina por el texto. Como la costa está simplificada, un punto hasta 300 m fuera toma el cantón más cercano.

## Ejemplo con Leaflet

```ts
const cantones = await fetch('/geo/cantones.geojson').then((r) => r.json());
L.geoJSON(cantones, {
  style: { color: '#57534e', weight: 1, fill: false },
  interactive: false,
}).addTo(map);
```
