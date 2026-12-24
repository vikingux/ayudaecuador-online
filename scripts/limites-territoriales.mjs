#!/usr/bin/env node
/**
 * Regenera los límites de cantones y parroquias de `public/geo/` desde la capa oficial.
 *
 * Fuente: Ministerio de Gobierno, «Organización Territorial Parroquial» (corte 03.02.2026),
 * en el catálogo de datos abiertos del Estado, con licencia CC BY:
 * https://www.datosabiertos.gob.ec/dataset/organizacion-territorial-parroquial
 *
 * Uso: descarga y descomprime el .7z de esa página y corre
 *   node scripts/limites-territoriales.mjs "ruta/ORGANIZACION_TERRITORIAL_PARROQUIAL.shp"
 *
 * Para rehacer solo `public/geo/provincias/` desde los archivos que ya están, sin la capa oficial:
 *   node scripts/limites-territoriales.mjs --solo-provincias
 *
 * Necesita internet: instala mapshaper en una carpeta temporal, sin agregarlo a las dependencias.
 * Guía: docs/LIMITES_TERRITORIALES.md
 */
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAPSHAPER = 'mapshaper@0.6.121';
/** Metros. El mismo trazo para cantones y parroquias, para que sus bordes coincidan. */
const SIMPLIFICAR_M = 200;
/** Islotes menores que esto no se ven a la escala del mapa y pesan mucho. */
const ISLOTE_MINIMO = '0.2km2';
const PRECISION = 0.00001; // ≈ 1 m: con 4 decimales quedaban siete bordes cruzados

const FUENTE = {
  fuente: 'Ministerio de Gobierno del Ecuador (antes CONALI) · Organización Territorial Parroquial, corte 03.02.2026',
  url: 'https://www.datosabiertos.gob.ec/dataset/organizacion-territorial-parroquial',
  licencia: 'CC BY (Creative Commons Atribución)',
  nombres: 'Tres nombres con la escritura del Clasificador Geográfico Estadístico DPA 2026 del INEC',
  procesado: 'Procesado por Polimétrica',
  simplificacion: `Bordes simplificados a ${SIMPLIFICAR_M} m y coordenadas a 5 decimales, para teléfonos con poca señal. No sirven para deslindar.`,
};

/** La capa escribe estos tres nombres distinto que el clasificador del INEC. */
const NOMBRES = {
  '050161': 'TANICUCHÍ',
  '131450': 'BAHÍA DE CARÁQUEZ',
  '140350': 'GENERAL LEONIDAS PLAZA GUTIÉRREZ',
};

/** Juval (900651) es una zona en estudio sin provincia: va en los archivos de las dos que nombra la fuente. */
const ARCHIVOS_ESPECIALES = { '900651': ['03', '06'] };

const raizGeo = path.join(path.resolve(import.meta.dirname, '..'), 'public', 'geo');

/** Una entidad por línea: los cambios de una versión a otra se leen en el diff. */
function escribir(archivo, features, extra = {}) {
  const cabecera = JSON.stringify({ type: 'FeatureCollection', ...FUENTE, ...extra }).slice(0, -1);
  const cuerpo = features.map((f) => JSON.stringify(f)).join(',\n');
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  fs.writeFileSync(archivo, `${cabecera},"features":[\n${cuerpo}\n]}\n`);
}

/**
 * Un archivo por provincia con sus cantones y sus parroquias, para que el mapa baje uno solo al elegirla.
 * `nivel` dice qué es cada entidad; las geometrías son las mismas de cantones.geojson y parroquias/.
 */
function escribirProvincias(cantones, porProvincia, nombreProvincia) {
  for (const [codigo, parroquias] of [...porProvincia].sort(([a], [b]) => a.localeCompare(b))) {
    const suyos = cantones.filter((c) => c.properties.dpa_provincia === codigo);
    const features = [
      ...suyos.map((f) => ({ ...f, properties: { nivel: 'canton', ...f.properties } })),
      ...parroquias.map((f) => ({ ...f, properties: { nivel: 'parroquia', ...f.properties } })),
    ];
    escribir(path.join(raizGeo, 'provincias', `${codigo}.geojson`), features, { dpa_provincia: codigo, provincia: nombreProvincia.get(codigo) });
  }
}

if (process.argv[2] === '--solo-provincias') {
  const leerGeo = (archivo) => JSON.parse(fs.readFileSync(path.join(raizGeo, archivo), 'utf8'));
  const cantones = leerGeo('cantones.geojson').features;
  const { provincias } = leerGeo('parroquias/indice.json');
  const porProvincia = new Map(provincias.map((p) => [p.dpa_provincia, leerGeo(p.archivo).features]));
  escribirProvincias(cantones, porProvincia, new Map(provincias.map((p) => [p.dpa_provincia, p.provincia])));
  console.log(`${porProvincia.size} archivos → public/geo/provincias/`);
  process.exit(0);
}

const shp = process.argv[2];
if (!shp || !fs.existsSync(shp)) {
  console.error('Uso: node scripts/limites-territoriales.mjs ruta/ORGANIZACION_TERRITORIAL_PARROQUIAL.shp');
  process.exit(1);
}

const raiz = path.resolve(import.meta.dirname, '..');
const destino = path.join(raiz, 'public', 'geo');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'limites-'));
const tmpParroquias = path.join(tmp, 'parroquias.json');
const tmpCantones = path.join(tmp, 'cantones.json');

const expresiones = [
  'tipo = txt=="CABECERA CANTONAL" ? "cabecera_cantonal" : txt=="PARROQUIA RURAL" ? "rural" : "zona_en_estudio"',
  // Juval no es de ningún cantón. Sinaí-Cuchaentza sí: es un límite entre parroquias de Morona.
  'enCanton = DPA_PROVIN != "90"',
  `dpa_parroquia = DPA_PARROQ; parroquia = ${JSON.stringify(NOMBRES)}[DPA_PARROQ] || DPA_DESPAR`,
  'dpa_canton = enCanton ? DPA_CANTON : null; canton = enCanton ? DPA_DESCAN : null',
  'dpa_provincia = enCanton ? DPA_PROVIN : null; provincia = enCanton ? DPA_DESPRO : null',
];

execSync(`npm install --prefix "${tmp}" --no-save --no-audit --no-fund --loglevel=error ${MAPSHAPER}`, { stdio: 'inherit' });
const mapshaper = path.join(tmp, 'node_modules', 'mapshaper', 'bin', 'mapshaper');
// Sin shell: las expresiones llegan tal cual en Windows, Linux y macOS.
execFileSync(process.execPath, [
  mapshaper,
  '-i', shp, 'encoding=utf8',
  // «ISLA» junta 46 islotes de toda la costa sin parroquia asignada: no es una parroquia.
  '-filter', 'txt != "ISLA"',
  ...expresiones.flatMap((e) => ['-each', e]),
  // En metros: junta vértices de la fuente que quedan a menos de 2 m y que el redondeo cruzaría.
  '-clean', 'snap-interval=2',
  '-filter-islands', `min-area=${ISLOTE_MINIMO}`,
  '-simplify', `interval=${SIMPLIFICAR_M}`, 'keep-shapes',
  '-clean',
  '-proj', 'wgs84',
  // Redondear antes de escribir y deshacer los cruces que deja el redondeo en los bordes compartidos.
  '-snap', `precision=${PRECISION}`, 'fix-geometry',
  '-clean',
  '-filter-fields', 'dpa_parroquia,parroquia,tipo,dpa_canton,canton,dpa_provincia,provincia,enCanton',
  '-o', tmpParroquias, 'format=geojson', `precision=${PRECISION}`,
  '-filter', 'enCanton',
  '-dissolve', 'dpa_canton', 'copy-fields=canton,dpa_provincia,provincia',
  '-o', tmpCantones, 'format=geojson', `precision=${PRECISION}`,
], { stdio: 'inherit' });

const leer = (archivo) => JSON.parse(fs.readFileSync(archivo, 'utf8')).features;
const ordenar = (props, claves) => Object.fromEntries(claves.map((k) => [k, props[k] ?? null]));

function caja(features) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const recorrer = (c) => {
    if (typeof c[0] === 'number') {
      x0 = Math.min(x0, c[0]); y0 = Math.min(y0, c[1]); x1 = Math.max(x1, c[0]); y1 = Math.max(y1, c[1]);
    } else c.forEach(recorrer);
  };
  features.forEach((f) => recorrer(f.geometry.coordinates));
  return [x0, y0, x1, y1].map((n) => Math.round(n * 1e4) / 1e4);
}

const CLAVES_CANTON = ['dpa_canton', 'canton', 'dpa_provincia', 'provincia'];
const CLAVES_PARROQUIA = ['dpa_parroquia', 'parroquia', 'tipo', ...CLAVES_CANTON];

const cantones = leer(tmpCantones)
  .map((f) => ({ type: 'Feature', properties: ordenar(f.properties, CLAVES_CANTON), geometry: f.geometry }))
  .sort((a, b) => a.properties.dpa_canton.localeCompare(b.properties.dpa_canton));
escribir(path.join(destino, 'cantones.geojson'), cantones);

const parroquias = leer(tmpParroquias)
  .map((f) => ({ type: 'Feature', properties: ordenar(f.properties, CLAVES_PARROQUIA), geometry: f.geometry }))
  .sort((a, b) => a.properties.dpa_parroquia.localeCompare(b.properties.dpa_parroquia));

const porProvincia = new Map();
for (const f of parroquias) {
  const p = f.properties;
  const archivos = ARCHIVOS_ESPECIALES[p.dpa_parroquia] ?? [p.dpa_provincia];
  for (const codigo of archivos) {
    if (!codigo) throw new Error(`Parroquia sin provincia ni regla: ${JSON.stringify(p)}`);
    if (!porProvincia.has(codigo)) porProvincia.set(codigo, []);
    porProvincia.get(codigo).push(f);
  }
}

const nombreProvincia = new Map(cantones.map((c) => [c.properties.dpa_provincia, c.properties.provincia]));
const indice = [...porProvincia.keys()].sort().map((codigo) => {
  const features = porProvincia.get(codigo);
  const archivo = `parroquias/${codigo}.geojson`;
  escribir(path.join(destino, archivo), features, { dpa_provincia: codigo, provincia: nombreProvincia.get(codigo) });
  return { dpa_provincia: codigo, provincia: nombreProvincia.get(codigo), archivo, parroquias: features.length, caja: caja(features) };
});
const encabezado = JSON.stringify(FUENTE, null, 2).slice(0, -2);
fs.writeFileSync(path.join(destino, 'parroquias', 'indice.json'),
  `${encabezado},\n  "provincias": [\n${indice.map((p) => `    ${JSON.stringify(p)}`).join(',\n')}\n  ]\n}\n`);

escribirProvincias(cantones, porProvincia, nombreProvincia);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`${cantones.length} cantones · ${parroquias.length} parroquias en ${indice.length} archivos → public/geo/`);
