import type { PreviewCenter } from '../types/sitedeck';

export const MTDH_2026_PDF_URL =
  'https://www.desarrollohumano.gob.ec/wp-content/uploads/2026/12/Puntos_de_Donacion_2026_FENOMENO_DEL_NINO_Lunes_a_Domingo_Horario_8_a_18_REGENERADO.pdf';

interface MtdhRow {
  slug: string;
  province: string;
  district: string;
  city: string;
  parish: string;
  address: string;
  lat: number;
  lng: number;
  /** Las fuentes no coinciden o no se pudo ubicar la esquina: guiarse por la dirección. */
  approx?: boolean;
}

// 53 official public donation points extracted verbatim from the 5-page PDF
// published by Ministerio de Trabajo y Desarrollo Humano (MTDH) — Lunes a Domingo 08:00 a 18:00.
const MTDH_ROWS: MtdhRow[] = [
  // Page 1
  { slug: 'mtdh-azuay-cuenca-sucre', province: 'Azuay', district: 'Azuay', city: 'Cuenca', parish: 'Sucre', address: 'Remigio Crespo y Los Ríos', lat: -2.89893, lng: -79.01717 },
  { slug: 'mtdh-azuay-gualaceo', province: 'Azuay', district: 'Distrito Tipo A Gualaceo', city: 'Gualaceo', parish: 'Gualaceo', address: 'Av. Loja y Av. Sucre', lat: -2.89422, lng: -78.78659, approx: true },
  { slug: 'mtdh-azuay-paute', province: 'Azuay', district: 'Distrito Tipo A Gualaceo', city: 'Paute', parish: 'Paute', address: 'Unidad de Desarrollo Social del GAD Municipal de Paute, calle Luntur y Av. Interoceánica', lat: -2.77673, lng: -78.75889 },
  { slug: 'mtdh-bolivar-guaranda', province: 'Bolívar', district: 'Bolívar', city: 'Guaranda', parish: 'Veintimilla', address: 'Eloy Alfaro y Azuay', lat: -1.59001, lng: -78.99779 },
  { slug: 'mtdh-chimborazo-riobamba-gobernacion', province: 'Chimborazo', district: 'Chimborazo', city: 'Riobamba', parish: 'Maldonado', address: 'Gobernación de Chimborazo, calle Primera Constituyente y 5 de Junio', lat: -1.67315, lng: -78.64813 },
  { slug: 'mtdh-chimborazo-riobamba-plaza-alfaro', province: 'Chimborazo', district: 'Chimborazo', city: 'Riobamba', parish: 'Lizarzaburu', address: 'Plaza Alfaro, Av. Daniel León Borja y Pasaje Espectador', lat: -1.66946, lng: -78.65387 },
  { slug: 'mtdh-chimborazo-riobamba-mtdh', province: 'Chimborazo', district: 'Chimborazo', city: 'Riobamba', parish: 'Maldonado', address: 'Dirección Provincial del MTDH, calle Palmeras y Junín', lat: -1.65882, lng: -78.66028 },
  { slug: 'mtdh-cotopaxi-latacunga', province: 'Cotopaxi', district: 'Cotopaxi', city: 'Latacunga', parish: 'Ignacio Flores', address: 'Sánchez de Orellana 5751 y Luis Fernando Ruiz', lat: -0.94577, lng: -78.61189 },
  { slug: 'mtdh-tungurahua-ambato-gobernacion', province: 'Tungurahua', district: 'Tungurahua', city: 'Ambato', parish: 'La Matriz', address: 'Calle Mariano Castillo y Antonio José de Sucre (Gobernación de Tungurahua)', lat: -1.24293, lng: -78.62939 },
  { slug: 'mtdh-tungurahua-ambato-caracol', province: 'Tungurahua', district: 'Tungurahua', city: 'Ambato', parish: 'Atocha - Ficoa', address: 'Centro Comercial Caracol, Av. Los Guaytambos y calle Montalvo', lat: -1.23841, lng: -78.63369 },
  { slug: 'mtdh-esmeraldas-centro', province: 'Esmeraldas', district: 'Esmeraldas', city: 'Esmeraldas', parish: 'Esmeraldas', address: 'Bolívar entre Juan Montalvo y Rocafuerte', lat: 0.96861, lng: -79.65256 },
  { slug: 'mtdh-esmeraldas-san-lorenzo', province: 'Esmeraldas', district: 'Distrito Tipo B San Lorenzo', city: 'San Lorenzo', parish: 'San Lorenzo', address: 'Barrio Nuevo Horizontes, Av. Armada Nacional y Tácito Ortiz', lat: 1.28608, lng: -78.83692 },
  { slug: 'mtdh-guayas-guayaquil-zonal', province: 'Guayas', district: 'Guayas', city: 'Guayaquil', parish: 'Tarqui', address: 'Edificio Gobierno Zonal, Av. Francisco de Orellana y Justino Cornejo', lat: -2.16212, lng: -79.89799 },
  { slug: 'mtdh-guayas-guayaquil-centro-sur', province: 'Guayas', district: 'Distrito Tipo A Guayaquil Centro-Sur', city: 'Guayaquil', parish: 'Ximena', address: 'Illingworth 112 entre Pichincha y Malecón', lat: -2.19346, lng: -79.88077 },
  // Page 2
  { slug: 'mtdh-guayas-duran', province: 'Guayas', district: 'Distrito Tipo B Durán', city: 'Durán', parish: 'Eloy Alfaro', address: 'Av. Amazonas y calle Chone', lat: -2.16371, lng: -79.83731 },
  { slug: 'mtdh-guayas-nobol', province: 'Guayas', district: 'Distrito Tipo A Salitre', city: 'Nobol', parish: 'Narcisa de Jesús', address: 'Fundación Amazonas del Ecuador, Av. Río Amazonas y Roberto Núñez', lat: -1.91847, lng: -80.01141 },
  { slug: 'mtdh-guayas-milagro', province: 'Guayas', district: 'Distrito Tipo A Milagro', city: 'Milagro', parish: 'Milagro', address: 'Av. 17 de Septiembre y Av. Cristóbal Colón', lat: -2.13995, lng: -79.59682 },
  { slug: 'mtdh-guayas-el-empalme', province: 'Guayas', district: 'Distrito Tipo A El Empalme', city: 'El Empalme', parish: 'Velasco Ibarra', address: 'Vía Manabí, ciudadela San Miguel, frente a Mi Comisariato', lat: -1.04024, lng: -79.64875 },
  { slug: 'mtdh-santo-domingo-parque-madre', province: 'Santo Domingo de los Tsáchilas', district: 'Santo Domingo de los Tsáchilas', city: 'Santo Domingo', parish: 'Abraham Calazacón', address: 'Vía a Quevedo km 1, sector Parque de la Madre', lat: -0.25657, lng: -79.18103 },
  { slug: 'mtdh-el-oro-machala', province: 'El Oro', district: 'El Oro', city: 'Machala', parish: 'Machala', address: 'Boyacá y Palmeras', lat: -3.25287, lng: -79.96048 },
  { slug: 'mtdh-el-oro-el-guabo', province: 'El Oro', district: 'El Oro', city: 'El Guabo', parish: 'El Guabo', address: 'Av. El Ejército entre Carchi y Sucre', lat: -3.24649, lng: -79.8345 },
  { slug: 'mtdh-el-oro-pasaje', province: 'El Oro', district: 'El Oro', city: 'Pasaje', parish: 'Pasaje', address: 'Plaza San Antonio', lat: -3.32665, lng: -79.80337 },
  { slug: 'mtdh-el-oro-huaquillas', province: 'El Oro', district: 'El Oro', city: 'Huaquillas', parish: 'Milton Reyes', address: 'Cdla. Primero de Mayo, calle 10 de Agosto entre Carchi e Imbabura', lat: -3.47572, lng: -80.23608 },
  { slug: 'mtdh-el-oro-santa-rosa', province: 'El Oro', district: 'Distrito Tipo A Piñas', city: 'Santa Rosa', parish: 'Santa Rosa', address: 'Calle Franco Romero Loayza', lat: -3.45609, lng: -79.95805 },
  // Page 3
  { slug: 'mtdh-el-oro-pinas', province: 'El Oro', district: 'Distrito Tipo A Piñas', city: 'Piñas', parish: 'Piñas', address: 'Av. Kennedy, intersección García Moreno y Av. Ocho de Noviembre', lat: -3.67899, lng: -79.68216 },
  { slug: 'mtdh-loja-san-sebastian', province: 'Loja', district: 'Dirección Provincial de Loja', city: 'Loja', parish: 'San Sebastián', address: 'Lauro Guerrero y Venezuela', lat: -4.0041, lng: -79.20539 },
  { slug: 'mtdh-loja-calvas', province: 'Loja', district: 'Distrito Tipo A Calvas', city: 'Calvas', parish: 'Chile', address: 'Centenario y Carrera Chile', lat: -4.32853, lng: -79.55738 },
  { slug: 'mtdh-los-rios-babahoyo', province: 'Los Ríos', district: 'Dirección Provincial', city: 'Babahoyo', parish: 'Clemente Baquerizo', address: 'General Barona entre Olmedo y Mejía', lat: -1.79981, lng: -79.53666 },
  { slug: 'mtdh-los-rios-quevedo', province: 'Los Ríos', district: 'Distrito Tipo A Quevedo', city: 'Quevedo', parish: 'Quevedo', address: 'Calle 2da. y La "C"', lat: -1.03975, lng: -79.47313 },
  { slug: 'mtdh-morona-santiago-huamboya', province: 'Morona Santiago', district: 'Morona Santiago', city: 'Huamboya', parish: 'Huamboya', address: '16 de Octubre y Tres Fundadores', lat: -1.94256, lng: -77.99067 },
  { slug: 'mtdh-zamora-chinchipe-yantzaza', province: 'Zamora Chinchipe', district: 'Zamora Chinchipe', city: 'Yantzaza', parish: 'Yantzaza', address: 'Armando Arias y Av. Iván Riofrío', lat: -3.83269, lng: -78.76075 },
  { slug: 'mtdh-napo-tena', province: 'Napo', district: 'Napo', city: 'Tena', parish: 'Tena', address: 'Av. Pano y Víctor Hugo San Miguel, diagonal a Servientrega', lat: -1.00087, lng: -77.81425 },
  { slug: 'mtdh-orellana-el-coca', province: 'Orellana', district: 'Orellana', city: 'Francisco de Orellana', parish: 'El Coca', address: 'Enrique Castillo y Quito', lat: -0.46758, lng: -76.98729 },
  { slug: 'mtdh-pastaza-puyo', province: 'Pastaza', district: 'Pastaza', city: 'Puyo', parish: 'Puyo', address: 'Av. Ceslao Marín y Vicente Rocafuerte', lat: -1.48713, lng: -78.00663 },
  { slug: 'mtdh-pichincha-quito-mariscal', province: 'Pichincha', district: 'Pichincha', city: 'Quito', parish: 'Mariscal', address: 'Av. 6 de Diciembre y Wilson', lat: -0.20491, lng: -78.49125 },
  // Page 4
  { slug: 'mtdh-pichincha-quito-sur', province: 'Pichincha', district: 'Distrito Tipo B Quito Sur', city: 'Quito', parish: 'Eloy Alfaro', address: 'Av. Teniente Hugo Ortiz y Quevedo', lat: -0.25049, lng: -78.53077 },
  { slug: 'mtdh-pichincha-quito-norte', province: 'Pichincha', district: 'Distrito Tipo B Quito Norte', city: 'Quito', parish: 'Iñaquito', address: 'Veracruz y Pedro Bedón', lat: -0.17921, lng: -78.49298 },
  { slug: 'mtdh-canar-azogues', province: 'Cañar', district: 'Cañar', city: 'Azogues', parish: 'Azogues', address: 'Luis Cordero Z 7-211 entre Solano y Serrano', lat: -2.73899, lng: -78.8485 },
  { slug: 'mtdh-canar-la-troncal', province: 'Cañar', district: 'Cañar', city: 'La Troncal', parish: 'La Troncal', address: 'El Zafrero entre Manuel de J. Calle y Ángel María Iglesias', lat: -2.42566, lng: -79.33753 },
  { slug: 'mtdh-carchi-tulcan-bosque', province: 'Carchi', district: 'Carchi', city: 'Tulcán', parish: 'González Suárez', address: 'Barrio El Bosque, Av. Los Álamos y Los Olivos', lat: 0.82172, lng: -77.70288 },
  { slug: 'mtdh-carchi-tulcan-cacet', province: 'Carchi', district: 'Carchi', city: 'Tulcán', parish: 'González Suárez', address: 'Fuera de la CACET, calles Bolívar y Atahualpa', lat: 0.81574, lng: -77.71482 },
  { slug: 'mtdh-carchi-tulcan-ecu911', province: 'Carchi', district: 'Carchi', city: 'Tulcán', parish: 'Tulcán', address: 'Fuera del ECU 911, Av. Veintimilla', lat: 0.7969, lng: -77.73518 },
  { slug: 'mtdh-sucumbios-lago-agrio', province: 'Sucumbíos', district: 'Sucumbíos', city: 'Lago Agrio', parish: 'Nueva Loja', address: 'Entrada principal de la Dirección Provincial de Sucumbíos del MTDH, oficina cooperante del Equipo', lat: 0.08993, lng: -76.89096, approx: true },
  { slug: 'mtdh-santa-elena-salinas', province: 'Santa Elena', district: 'Santa Elena', city: 'Salinas', parish: 'José Luis Tamayo', address: 'Av. Carlos Espinoza Larrea (entre calles 4ta. y 5ta.), vía a La Libertad-Salinas', lat: -2.22894, lng: -80.92418 },
  // Page 5
  { slug: 'mtdh-imbabura-otavalo', province: 'Imbabura', district: 'Imbabura', city: 'Otavalo', parish: 'San Luis', address: 'CDI Enrique Garcés, calle Pedro Narváez 7-02 y María Pijal, sector Jacinto Collaguazo, primera etapa', lat: 0.24388, lng: -78.2535 },
  { slug: 'mtdh-imbabura-cotacachi', province: 'Imbabura', district: 'Imbabura', city: 'Cotacachi', parish: 'Sagrario', address: 'CDI Santa Teresita, calle 24 de Mayo y Salinas', lat: 0.30293, lng: -78.26401 },
  { slug: 'mtdh-imbabura-atuntaqui', province: 'Imbabura', district: 'Imbabura', city: 'Antonio Ante', parish: 'Atuntaqui', address: 'CDI Santa Catalina de Laburé, calle Arturo Pérez y Av. Julio Miguel Aguinaga', lat: 0.33614, lng: -78.21626 },
  { slug: 'mtdh-imbabura-ibarra-jaramillo', province: 'Imbabura', district: 'Imbabura', city: 'Ibarra', parish: 'El Sagrario', address: 'CDI Jaramillo Pérez, calle Borrero y Rocafuerte, esquina', lat: 0.35342, lng: -78.11586 },
  { slug: 'mtdh-imbabura-ibarra-quito13', province: 'Imbabura', district: 'Imbabura', city: 'San Miguel de Ibarra', parish: 'San Miguel de Ibarra', address: 'Calles Quito y 13 de Abril, diagonal a la Policía Judicial', lat: 0.36489, lng: -78.12109 },
  { slug: 'mtdh-manabi-portoviejo', province: 'Manabí', district: 'Manabí', city: 'Portoviejo', parish: 'Portoviejo', address: 'Prolongación de la Av. Manabí y Río Amazonas', lat: -1.04567, lng: -80.47009 },
  { slug: 'mtdh-manabi-bahia-caraquez', province: 'Manabí', district: 'Distrito Tipo A Jama', city: 'Bahía de Caráquez', parish: 'Bahía', address: 'Malecón Alberto Santos y 3 de Noviembre', lat: -0.60917, lng: -80.4241, approx: true },
  { slug: 'mtdh-manabi-chone', province: 'Manabí', district: 'Distrito Tipo A Chone', city: 'Chone', parish: 'Chone', address: 'Av. Marcos Aray Dueñas, barrio Santa Martha', lat: -0.70012, lng: -80.10538 },
  { slug: 'mtdh-manabi-manta-los-esteros', province: 'Manabí', district: 'Distrito Tipo A Manta', city: 'Manta', parish: 'Los Esteros', address: 'Barrio San Agustín y calle Oliva Miranda, Espacio Integral Familiar (MIES). Código: 28M2+V6P', lat: -0.96537, lng: -80.6995 },
];

/** La página del Ministerio seguía enlazando este PDF y las 53 direcciones coincidían. En el servidor se revisa cada día (server/officialListCheck.ts). */
export const MTDH_LIST_CHECKED_AT = '2026-12-27T17:50:00-05:00';

export const OFFICIAL_MTDH_CENTERS: PreviewCenter[] = MTDH_ROWS.map((row) => ({
  slug: row.slug,
  name: `Punto oficial MTDH en ${row.city}${row.parish === row.city ? '' : `, ${row.parish}`}`,
  entity_type: 'ministerio',
  sector: 'publico',
  province: row.province,
  canton: row.city,
  address_line: `${row.address}, parroquia ${row.parish}`,
  operating_hours: 'Lunes a Domingo 08h00 a 18h00',
  operational_status: 'activo',
  capacity_level: 'alta',
  latitude: row.lat,
  longitude: row.lng,
  location_precision: row.approx ? 'aproximada' : 'verificada',
  official_source_url: MTDH_2026_PDF_URL,
  source_label: 'PDF Oficial MTDH 2026',
  verification_tier: 'oficial',
  last_confirmed_at: MTDH_LIST_CHECKED_AT,
  ttl_hours: 48,
  confirmation_basis: 'lista_institucional',
  emergency_types: ['inundaciones', 'deslizamientos'],
  accepted_types: ['agua', 'alimentos', 'saneamiento', 'ropa', 'albergue', 'medicina'],
  accepted_items: [
    'Agua embotellada sellada',
    'Alimentos no perecibles (kits familiares)',
    'Artículos de aseo, pañales y repelentes',
    'Calzado, botas de caucho y zapatos',
  ],
  needs: [],
  updates: [
    {
      type: 'Fuente oficial',
      time: '2026-12-22T09:30:00-05:00',
      message: `Punto habilitado por el Ministerio de Trabajo y Desarrollo Humano (${row.district}) — Campaña "Juntos ante el Fenómeno de El Niño".`,
    },
  ],
}));
