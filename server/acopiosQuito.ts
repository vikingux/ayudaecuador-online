import type { CuratedTimelineRecord } from './elNino2026Seed.ts';

interface AcopioQuito {
  id: string;
  title: string;
  address: string;
  hours: string;
  /** Edificio en OpenStreetMap: latitud y longitud. Sin él, el punto va en la lista y no en el mapa. */
  punto?: [number, number];
  /** Para el equipo: por qué el dato no es el que dice la fuente principal, y cuándo se revisó. */
  nota?: string;
  revisado?: string;
}

const OFICINA = 'Lunes a viernes, de 08:30 a 16:30';
const COMERCIO = 'Lunes a viernes, de 10:00 a 17:00';

/** Los nueve puntos de la campaña municipal «Dona con Corazón». El de Cumandá (a-04) lo publicó aparte el propio parque. */
const ACOPIOS: AcopioQuito[] = [
  { id: 'a-79', title: 'Acopio Bicentenario (Quito)', address: 'Antiguo aeropuerto, junto al Balcón de Servicios', hours: OFICINA, nota: 'El Municipio publicó el 23 de diciembre de 08:30 a 16:30, de lunes a viernes. Metro Ecuador, el 26, da de 08:00 a 18:00 y también fines de semana. Va el horario que cumplen las dos.', revisado: '2026-12-28T18:22:00-05:00' },
  { id: 'a-80', title: 'CEAM La Delicia (Quito)', address: 'José de Soto y Piedras Negras', hours: OFICINA },
  { id: 'a-81', title: 'CEAM Calderón (Quito)', address: 'Tila María Oe8-330 y Panamericana Norte', hours: OFICINA },
  { id: 'a-82', title: 'Centro Comercial Iñaquito, CCI (Quito)', address: 'Avenidas Amazonas y Naciones Unidas', hours: COMERCIO, punto: [-0.1776605, -78.4847389] },
  { id: 'a-83', title: 'Patronato Municipal San José (Quito)', address: 'Chile Oe6-48 y Benalcázar, Centro Histórico', hours: OFICINA, punto: [-0.2186728, -78.5132642] },
  { id: 'a-84', title: 'Comedor San Bartolo (Quito)', address: 'Avenida Ajaví y Huigra', hours: OFICINA },
  { id: 'a-85', title: 'ITECSUR (Quito)', address: 'Avenida Maldonado y Alonso de Angulo, esquina', hours: COMERCIO },
  { id: 'a-86', title: 'CEAM Tumbaco (Quito)', address: 'Francisco de Orellana O5-39 y González Suárez, Tumbaco', hours: OFICINA },
  { id: 'a-87', title: 'CEAM Los Chillos (Quito)', address: 'Gribaldo Miño y avenida Ilaló, valle de Los Chillos', hours: OFICINA },
];

/** Compilado por Polimétrica; la fuente de cada registro es el medio que publicó la lista del Municipio. */
export const ACOPIOS_QUITO: CuratedTimelineRecord[] = ACOPIOS.map((a) => ({
  id: a.id,
  category: 'acopio',
  title: a.title,
  summary: 'Recibe alimentos y agua para las familias de la Costa. Es de la campaña municipal «Dona con Corazón», del Patronato San José.',
  province: 'Pichincha',
  city: 'Quito',
  address_or_ref: a.address,
  public_contact: null,
  operating_hours: a.hours,
  items_or_capacity: 'Arroz, atún, sardinas, pasta, avena, harina, aceite, panela, sal, granos secos y agua',
  confidence: 'alta',
  verification_status: 'reportado_medio',
  needs_verification: false,
  verification_note: [a.nota, a.punto ? null : 'Sin punto en el mapa: no lo ubicamos con certeza en OpenStreetMap.'].filter(Boolean).join(' ') || null,
  ...(a.revisado ? { reviewed_at: a.revisado } : {}),
  alternate_route: null,
  operational_status: 'activo',
  ...(a.punto ? { latitude: a.punto[0], longitude: a.punto[1], location_precision: 'lugar' as const, dpa_parroquia: '170150' } : {}),
  dpa_canton: '1701',
  source_name: 'Metro Ecuador',
  source_uri: 'https://www.metroecuador.com.ec/noticias/2026/12/26/donde-donar-en-quito-para-los-afectados-por-las-lluvias-estos-son-los-puntos-de-acopio-y-horarios/',
  published_at: '2026-12-26T16:55:15-05:00',
  is_public: true,
}));
