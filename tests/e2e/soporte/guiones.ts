/**
 * Compara los guiones (docs/qa), las pruebas (tests/e2e) y las secciones que tiene la web.
 * Lee el código, así que una sección nueva aparece aquí sin que nadie la anote. Lo usa tests/qa-guiones.test.ts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseAst } from 'vite';

export interface Archivo { nombre: string; texto: string }
export interface Entrada { guiones: Archivo[]; pruebas: Archivo[]; secciones: string[]; pendientes: { seccion: string; motivo: string }[] }

const RAIZ = path.resolve(import.meta.dirname, '../../..');
const leer = (ruta: string) => fs.readFileSync(path.join(RAIZ, ruta), 'utf8');
type Nodo = { type: string; start: number; end: number } & Record<string, any>;
const arbol = (codigo: string) => parseAst(codigo, { lang: 'tsx' }) as unknown as Nodo;
function recorrer(nodo: Nodo, ver: (n: Nodo) => void) {
  ver(nodo);
  for (const valor of Object.values(nodo)) {
    for (const hijo of Array.isArray(valor) ? valor : [valor]) if (hijo && typeof hijo === 'object' && typeof hijo.type === 'string') recorrer(hijo, ver);
  }
}
/** El texto fijo de un nodo, o nada si se calcula. */
function texto(n?: Nodo | null): string | undefined {
  if (n?.type === 'Literal' && typeof n.value === 'string') return n.value;
  if (n?.type === 'TemplateLiteral' && !n.expressions.length) return n.quasis[0].value.cooked;
  if (n?.type === 'JSXExpressionContainer') return texto(n.expression);
}
const clave = (n: Nodo): string | undefined => (n.type === 'Identifier' ? n.name : texto(n));

/** Claves o valores de un objeto declarado en el archivo. Falla si ya no existe: así un cambio de nombre no deja la revisión vacía. */
function objeto(archivo: string, nombre: string, parte: 'claves' | 'valores'): string[] {
  let encontrado: Nodo | undefined;
  recorrer(arbol(leer(archivo)), (n) => {
    if (n.type !== 'VariableDeclarator' || n.id.name !== nombre || !n.init) return;
    const valor = n.init.type === 'TSAsExpression' ? n.init.expression : n.init;
    if (valor.type === 'ObjectExpression') encontrado = valor;
  });
  const lista = ((encontrado?.properties ?? []) as Nodo[]).filter((p) => p.type === 'Property').map((p) => (parte === 'claves' ? clave(p.key) : texto(p.value)));
  if (!lista.length || lista.includes(undefined)) throw new Error(`No se pudo leer ${nombre} en ${archivo}. Si cambió de sitio o de forma, actualiza tests/e2e/soporte/guiones.ts.`);
  return lista as string[];
}

/** Las pestañas de cada <Tabs label="…" tabs={[…]}>, como «Donaciones > Seguimiento». */
export function pestanas({ nombre, texto: codigo }: Archivo): string[] {
  const salida: string[] = [];
  recorrer(arbol(codigo), (n) => {
    if (n.type !== 'JSXOpeningElement' || n.name.name !== 'Tabs') return;
    const attr = (cual: string): Nodo | undefined => n.attributes.find((p: Nodo) => p.type === 'JSXAttribute' && p.name.name === cual)?.value;
    const grupo = texto(attr('label'));
    const nombres: string[] = [];
    const lista = attr('tabs');
    if (lista) recorrer(lista, (p) => {
      if (p.type === 'Property' && clave(p.key) === 'label') nombres.push(texto(p.value) ?? '');
    });
    if (!grupo || !nombres.length || nombres.includes('')) throw new Error(`No se pudieron leer las pestañas de ${nombre}. Escribe label y tabs en el mismo <Tabs>, con textos fijos.`);
    salida.push(...nombres.map((t) => `${grupo} > ${t}`));
  });
  return salida;
}

/** El código donde se declaran las direcciones del servidor: server.ts y un archivo por tema. */
export const codigoDelServidor = (): string => ['server.ts', ...fs.readdirSync(path.join(RAIZ, 'server/routes')).sort().map((f) => `server/routes/${f}`)].map(leer).join('\n');

export function seccionesDeLaWeb(): string[] {
  const app = leer('src/App.tsx');
  const conDato = [...app.matchAll(/hash\.startsWith\('(#[\w-]+-)'\)/g)].map((m) => `${m[1]}…`);
  const cortas = [...codigoDelServidor().matchAll(/app\.get\('(\/(?!api\/|docs\/|portable\/|@)[\w-]+\/):\w+'/g)].map((m) => `${m[1]}…`);
  if (!conDato.length || !cortas.length) throw new Error('No se encontraron los enlaces directos (#centro-…, /r/…). Actualiza tests/e2e/soporte/guiones.ts.');
  const componentes = fs.readdirSync(path.join(RAIZ, 'src'), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx'))
    .map((f) => ({ nombre: `src/${f}`, texto: leer(`src/${f}`) }));
  const deTabs = componentes.filter((c) => c.texto.includes('<Tabs')).flatMap(pestanas);
  if (!deTabs.length) throw new Error('No se encontró ninguna pestaña. Actualiza tests/e2e/soporte/guiones.ts.');
  return [...new Set([
    ...objeto('src/public/PublicApp.tsx', 'PUBLIC_VIEWS', 'claves').map((h) => `#${h}`),
    ...objeto('src/App.tsx', 'VIEW_HASH', 'valores').map((h) => `#${h}`),
    ...objeto('src/App.tsx', 'HASH_VIEW', 'claves').map((h) => `#${h}`),
    ...objeto('src/App.tsx', 'INFRA_TABS', 'claves').map((h) => `#${h}`),
    ...conDato, ...cortas, ...deTabs,
  ])];
}

export function leerRepo(): Entrada {
  const lista = (carpeta: string, filtro: (f: string) => boolean) => fs.readdirSync(path.join(RAIZ, carpeta)).filter(filtro).sort()
    .map((f) => ({ nombre: `${carpeta}/${f}`, texto: leer(`${carpeta}/${f}`) }));
  const tabla = leer('docs/qa/README.md').split(/^## Pendientes$/m)[1]?.split(/^## /m)[0];
  if (tabla === undefined) throw new Error('docs/qa/README.md necesita la sección «## Pendientes».');
  return {
    guiones: lista('docs/qa', (f) => f.endsWith('.md') && f !== 'README.md'),
    pruebas: lista('tests/e2e', (f) => f.endsWith('.ts')),
    secciones: seccionesDeLaWeb(),
    pendientes: [...tabla.matchAll(/^\| `([^`]+)` \|([^|]*)\|/gm)].map((m) => ({ seccion: m[1], motivo: m[2].trim() })),
  };
}

const ID = /^[A-Z]{3}-\d{2}$/;
const CAMPOS = ['Rol', 'Pasos', 'Resultado esperado'];

/** Lista de problemas, en palabras que dicen qué hacer. Vacía si todo coincide. */
export function revisar({ guiones, pruebas, secciones, pendientes }: Entrada): string[] {
  const problemas: string[] = [];
  const porId = new Map<string, { titulo: string; archivo: string; cubre: string[] }>();
  for (const { nombre, texto: md } of guiones) {
    for (const bloque of md.split(/^## /m).slice(1)) {
      const [cabeza] = bloque.split('\n');
      const [id, ...resto] = cabeza.trim().split(' · ');
      const titulo = resto.join(' · ');
      if (!ID.test(id) || !titulo) { problemas.push(`${nombre}: «${cabeza}» debe tener la forma «ABC-01 · Título».`); continue; }
      if (porId.has(id)) problemas.push(`${nombre}: el identificador ${id} está repetido.`);
      for (const campo of CAMPOS) if (!new RegExp(`^- \\*\\*${campo}:\\*\\* \\S`, 'm').test(bloque)) problemas.push(`${nombre}: a ${id} le falta «${campo}».`);
      const cubre = [...(bloque.match(/^- \*\*Cubre:\*\* (.*)$/m)?.[1] ?? '').matchAll(/`([^`]+)`/g)].map((m) => m[1]);
      porId.set(id, { titulo, archivo: nombre, cubre });
    }
  }

  const conPrueba = new Map<string, string>();
  for (const { nombre, texto: codigo } of pruebas) {
    if (!nombre.endsWith('.e2e.ts')) { problemas.push(`${nombre}: las pruebas deben terminar en .e2e.ts; si no, no se ejecutan.`); continue; }
    const sinTitulos = [...porId.values()].reduce((resto, g) => resto.replaceAll(` · ${g.titulo}`, ''), codigo);
    recorrer(arbol(codigo), (n) => {
      if (n.type !== 'CallExpression') return;
      const llamada = codigo.slice(n.callee.start, n.callee.end);
      if (/^test(\.describe)?\.(skip|only|fixme|fail)\b/.test(llamada)) problemas.push(`${nombre}: no se permite ${llamada}. Una prueba que falla se arregla o se reporta, no se salta.`);
      if (llamada !== 'test') return;
      const primero: Nodo | undefined = n.arguments[0];
      // `PAN-04 · Título (${rol})`: la misma prueba con variantes.
      const titulo = texto(primero) ?? (primero?.type === 'TemplateLiteral' ? primero.quasis[0].value.cooked.replace(/ \($/, '') : undefined);
      const [id, ...resto] = (titulo ?? '').split(' · ');
      const guion = porId.get(id);
      if (!ID.test(id)) problemas.push(`${nombre}: la prueba «${titulo ?? '(título calculado)'}» no cita ningún guion.`);
      else if (!guion) problemas.push(`${nombre}: la prueba ${id} no tiene guion en docs/qa.`);
      else if (guion.titulo !== resto.join(' · ')) problemas.push(`${nombre}: ${id} se llama «${resto.join(' · ')}» en la prueba y «${guion.titulo}» en ${guion.archivo}.`);
      if (conPrueba.has(id)) problemas.push(`${nombre}: ${id} tiene más de una prueba.`);
      // Sin los títulos: nombrar una sección no es abrirla.
      conPrueba.set(id, sinTitulos);
    });
  }

  const cubiertas = new Set<string>();
  for (const [id, { archivo, cubre }] of porId) {
    const codigo = conPrueba.get(id);
    if (codigo === undefined) problemas.push(`${archivo}: el guion ${id} no tiene prueba en tests/e2e.`);
    for (const seccion of cubre) {
      cubiertas.add(seccion);
      if (!secciones.includes(seccion)) problemas.push(`${archivo}: ${id} cubre «${seccion}», que ya no existe en la web.`);
      // La prueba tiene que nombrar lo que el guion dice cubrir.
      const buscado = seccion.replace(/^#|…$/g, '').split(' > ').pop()!;
      if (codigo !== undefined && buscado && !codigo.includes(buscado)) problemas.push(`${archivo}: ${id} dice cubrir «${seccion}», pero su prueba no lo abre.`);
    }
  }
  const anotadas = new Set(pendientes.map((p) => p.seccion));
  for (const seccion of secciones) {
    if (!cubiertas.has(seccion) && !anotadas.has(seccion)) problemas.push(`«${seccion}» no está en ningún guion. Agrégala a «Cubre» en docs/qa y a su prueba, o anótala en «Pendientes» de docs/qa/README.md.`);
  }
  for (const { seccion, motivo } of pendientes) {
    if (!motivo) problemas.push(`docs/qa/README.md: a «${seccion}» le falta el motivo.`);
    if (cubiertas.has(seccion)) problemas.push(`docs/qa/README.md: «${seccion}» ya está cubierta. Quítala de «Pendientes».`);
    else if (!secciones.includes(seccion)) problemas.push(`docs/qa/README.md: «${seccion}» está en «Pendientes», pero ya no existe en la web.`);
  }
  return problemas;
}
