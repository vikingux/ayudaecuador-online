import type { PreviewCenter } from '../types/sitedeck.ts';

export const ASAMBLEA_POSTER_ASSET = '/assets/aistudio/HaAbGfbWcAAINyO_335a7e05.jpeg';
export const ASAMBLEA_OFFICIAL_URL = 'https://www.asambleanacional.gob.ec';

interface AsambleaRow {
  slug: string;
  province: string;
  canton: string;
  address: string;
  lat: number;
  lng: number;
  /** Las fuentes no coinciden o no se pudo ubicar la esquina: guiarse por la dirección. */
  approx?: boolean;
}

// 21 official Casas Legislativas extracted from the Asamblea Nacional graphic
// ("Ubicación de las Casas Legislativas - Centros de Acopio · Fenómeno de El Niño")
const ASAMBLEA_ROWS: AsambleaRow[] = [
  { slug: 'asamblea-azuay', province: 'Azuay', canton: 'Cuenca', address: 'Quinta Bolívar, Av. 24 de Mayo - Sector Puente de Gapal, 2do Piso', lat: -2.91524, lng: -78.99336 },
  { slug: 'asamblea-bolivar', province: 'Bolívar', canton: 'Guaranda', address: 'García Moreno y Sucre - Guaranda, 2do piso, Edif. Gobernación', lat: -1.59193, lng: -79.002 },
  { slug: 'asamblea-canar', province: 'Cañar', canton: 'Azogues', address: 'Av. 16 de Abril y Babahoyo, Sector La Playa - Centro de Atención Ciudadana', lat: -2.73897, lng: -78.85237 },
  { slug: 'asamblea-carchi', province: 'Carchi', canton: 'Tulcán', address: 'Calle Pichincha y J. Olmedo, Edif. EmelNorte Tulcán, 2do piso', lat: 0.81093, lng: -77.71799 },
  { slug: 'asamblea-chimborazo', province: 'Chimborazo', canton: 'Riobamba', address: 'El Café del Tren, Calles Carabobo e/ Unidad Nacional y Daniel León Borja, Riobamba', lat: -1.66986, lng: -78.65328 },
  { slug: 'asamblea-cotopaxi', province: 'Cotopaxi', canton: 'Latacunga', address: 'Calle Quito y Marqués de Maensa - Centro de Atención Ciudadana', lat: -0.9369, lng: -78.61468 },
  { slug: 'asamblea-el-oro', province: 'El Oro', canton: 'Machala', address: 'Edif. Ex Predesur, 2do Piso alto, Calles Vela e/ 25 de Junio y Guayas (ref. afiche oficial Asamblea)', lat: -3.2591, lng: -79.9605, approx: true },
  { slug: 'asamblea-esmeraldas', province: 'Esmeraldas', canton: 'Esmeraldas', address: 'Av. del Pacífico C01 y Puerto Rico, Parroquia Luis Tello, Barrio Las Palmas, BB Bloque 1 EP FLOPEC', lat: 0.99026, lng: -79.65791 },
  { slug: 'asamblea-galapagos', province: 'Galápagos', canton: 'Santa Cruz', address: 'Puerto Ayora, Santa Cruz, Av. Isla Floreana y Cucube, Edif. Arcotel Subsuelo', lat: -0.74211, lng: -90.31323 },
  { slug: 'asamblea-guayas', province: 'Guayas', canton: 'Guayaquil', address: 'Edif. La Previsora, Av. 9 de Octubre y Malecón, Piso 15', lat: -2.19196, lng: -79.87981 },
  { slug: 'asamblea-imbabura', province: 'Imbabura', canton: 'Ibarra', address: 'Ibarra - Edif. La Previsora, 3er Piso Of. 313-314, Calle Juan de Velasco y Sánchez Sifuentes', lat: 0.34847, lng: -78.12031 },
  { slug: 'asamblea-loja', province: 'Loja', canton: 'Loja', address: 'Calles Bernardo Valdivieso y 10 de Agosto, 2do piso Edif. MIDUVI (Frente a Banco Pichincha)', lat: -3.99706, lng: -79.20128 },
  { slug: 'asamblea-los-rios', province: 'Los Ríos', canton: 'Babahoyo', address: 'PB Casa de la Cultura, Av. General Barahona e/ 9 de Noviembre y Jaime Roldós, Babahoyo', lat: -1.8009, lng: -79.5391 },
  { slug: 'asamblea-manabi', province: 'Manabí', canton: 'Portoviejo', address: 'Centro de Atención Ciudadana Portoviejo, Calle Los Nardos y Av. 15 de Abril (atrás ECU 911), PB', lat: -1.07146, lng: -80.44615 },
  { slug: 'asamblea-pastaza', province: 'Pastaza', canton: 'Puyo', address: 'PB de la Gobernación, Av. José Luis Tamayo y Diego de Vaca, junto al Parque Central', lat: -1.4841, lng: -78.002, approx: true },
  { slug: 'asamblea-pichincha', province: 'Pichincha', canton: 'Quito', address: 'Plataforma Gubernamental de Desarrollo Social, Av. Quitumbe Ñan e/ Amaru Ñan y Lira Ñan, Bloque B, Of. 307', lat: -0.29264, lng: -78.54548 },
  { slug: 'asamblea-santa-elena', province: 'Santa Elena', canton: 'Salinas', address: 'Av. Carlos Espinoza Larrea e/ Quinta y Sexta, Vía Principal a Salinas (junto a U.E. Salinas Innova)', lat: -2.22894, lng: -80.92418, approx: true },
  { slug: 'asamblea-santo-domingo', province: 'Santo Domingo de los Tsáchilas', canton: 'Santo Domingo', address: 'Instalaciones SECAP, Av. Abraham Calazacón y Pallatanga, Urb. María de Lourdes', lat: -0.25266, lng: -79.16106 },
  { slug: 'asamblea-sucumbios', province: 'Sucumbíos', canton: 'Lago Agrio', address: 'Centro de Atención Ciudadana (C.A.C.), Av. Monseñor Gonzalo López Marañón y Av. Circunvalación, 2do piso', lat: 0.07822, lng: -76.89444 },
  { slug: 'asamblea-tungurahua', province: 'Tungurahua', canton: 'Ambato', address: 'Calle Sucre y Calle Castillo, Edif. Gobernación de Tungurahua, 3er piso', lat: -1.24279, lng: -78.62935 },
  { slug: 'asamblea-zamora-chinchipe', province: 'Zamora Chinchipe', canton: 'Zamora', address: 'Edificio de la Gobernación de Zamora Chinchipe, 1 piso, Calle José Luis Tamayo y Diego de Vaca (frente al parque central)', lat: -4.06657, lng: -78.95669 },
];

/** El anuncio de la Asamblea con el afiche. No hay una confirmación más nueva, y su plazo ya venció. */
export const ASAMBLEA_ANNOUNCEMENT_URL = 'https://x.com/AsambleaEcuador/status/2134461303062200779';
export const ASAMBLEA_ANNOUNCED_AT = '2026-12-19T20:30:00-05:00';

export const OFFICIAL_ASAMBLEA_CENTERS: PreviewCenter[] = ASAMBLEA_ROWS.map((row) => ({
  slug: row.slug,
  name: `Casa Legislativa de la Asamblea Nacional en ${row.province}`,
  entity_type: 'funcion_legislativa',
  sector: 'publico',
  province: row.province,
  canton: row.canton,
  address_line: row.address,
  operating_hours: 'Consultar horario provincial (afiche oficial Asamblea Nacional)',
  operational_status: 'activo',
  capacity_level: 'alta',
  latitude: row.lat,
  longitude: row.lng,
  location_precision: row.approx ? 'aproximada' : 'verificada',
  official_source_url: ASAMBLEA_ANNOUNCEMENT_URL,
  source_label: 'Afiche Oficial Asamblea Nacional',
  verification_tier: 'oficial',
  last_confirmed_at: ASAMBLEA_ANNOUNCED_AT,
  ttl_hours: 48,
  confirmation_basis: 'anuncio_institucional',
  emergency_types: ['inundaciones', 'deslizamientos'],
  accepted_types: ['agua', 'alimentos', 'saneamiento', 'ropa', 'albergue', 'medicina'],
  accepted_items: [
    'Agua embotellada sellada',
    'Alimentos no perecibles',
    'Kits de higiene y primera necesidad',
    'Calzado, botas de caucho y zapatos',
  ],
  needs: [],
  media: [
    {
      url: ASAMBLEA_POSTER_ASSET,
      thumb_url: ASAMBLEA_POSTER_ASSET,
      caption: 'Afiche oficial de Casas Legislativas como centros de acopio',
      source: 'Asamblea Nacional del Ecuador',
      relevance: 1,
    },
  ],
  updates: [
    {
      type: 'Fuente oficial (Nivel 1)',
      time: ASAMBLEA_ANNOUNCED_AT,
      message: `Punto registrado desde afiche oficial de la Asamblea Nacional — Casas Legislativas (${row.province}). Evidencia archivada en repositorio de fuentes.`,
    },
  ],
}));
