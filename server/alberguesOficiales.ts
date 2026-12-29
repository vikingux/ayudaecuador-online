import type { CuratedTimelineRecord } from './elNino2026Seed.ts';

/** Informe de situación del que salen estos albergues. Al llegar otro corte se cambian estos datos y la tabla. */
export const INFORME_ALBERGUES = {
  source_name: 'Secretaría Nacional de Gestión de Riesgos',
  source_uri: 'https://www.gestionderiesgos.gob.ec/wp-content/uploads/2026/12/SitRep_No_171_Lluvias_29082026_al_28122026_15h42.pdf',
  published_at: '2026-12-28T15:46:07-05:00',
  dia: '28 de diciembre',
} as const;

/** El informe de la provincia es de más tarde que el nacional: de aquí salen los de Esmeraldas. */
export const INFORME_ESMERALDAS = {
  source_name: 'Secretaría Nacional de Gestión de Riesgos',
  source_uri: 'https://www.gestionderiesgos.gob.ec/wp-content/uploads/2026/12/SitRep_No_7_Lluvias_Esmeraldas_28122026_18h00.pdf',
  published_at: '2026-12-28T18:01:55-05:00',
  dia: '28 de diciembre',
} as const;

interface AlbergueOficial {
  id: string;
  title: string;
  province: string;
  city: string;
  address: string;
  /** Código DPA de la parroquia; los cuatro primeros dígitos son el cantón. */
  parroquia: string;
  /** Día en que abrió, como «9 de diciembre». */
  abierto: string;
  /** Día en que cerró. Sigue en la tabla para que la web deje de mostrarlo abierto. */
  cerrado?: string;
  familias: number;
  personas: number;
  /** Edificio en OpenStreetMap: latitud y longitud. Sin él, el albergue va en la lista y no en el mapa. */
  punto?: [number, number];
}

/** Los alojamientos temporales abiertos del informe que no estaban en el registro base. */
const ALBERGUES: AlbergueOficial[] = [
  { id: 'a-45', title: 'Albergue en la casa parroquial de Estero Piedras (Molleturo)', province: 'Azuay', city: 'Cuenca', address: 'Casa parroquial del recinto Estero Piedras, parroquia Molleturo', parroquia: '010157', abierto: '9 de diciembre', familias: 3, personas: 6 },
  { id: 'a-46', title: 'Albergue en el Coliseo Cerrado (Caluma)', province: 'Bolívar', city: 'Caluma', address: 'Coliseo Cerrado de Caluma', parroquia: '020650', abierto: '12 de diciembre', familias: 8, personas: 26 },
  { id: 'a-47', title: 'Refugio en la Casa Comunal El Valle (Telimbela)', province: 'Bolívar', city: 'Chimbo', address: 'Casa Comunal El Valle, parroquia Telimbela', parroquia: '020355', abierto: '14 de diciembre', familias: 3, personas: 12 },
  { id: 'a-48', title: 'Refugio en la Escuela San José de Camarón (Echeandía)', province: 'Bolívar', city: 'Echeandía', address: 'Escuela de Educación Básica San José de Camarón', parroquia: '020450', abierto: '16 de diciembre', familias: 10, personas: 40 },
  { id: 'a-49', title: 'Albergue en la Unidad Educativa 8 de Noviembre (Balsapamba)', province: 'Bolívar', city: 'San Miguel', address: 'Unidad Educativa 8 de Noviembre, parroquia Balsapamba', parroquia: '020551', abierto: '20 de diciembre', familias: 15, personas: 39 },
  { id: 'a-50', title: 'Refugio en la Unidad Educativa María Esperanza (Chamanga)', province: 'Esmeraldas', city: 'Muisne', address: 'Unidad Educativa María Esperanza, parroquia San José de Chamanga', parroquia: '080358', abierto: '25 de diciembre', cerrado: '26 de diciembre', familias: 0, personas: 0 },
  { id: 'a-51', title: 'Albergue en la Iglesia Divino Niño (Bellavista)', province: 'Galápagos', city: 'Santa Cruz', address: 'Iglesia Divino Niño, parroquia Bellavista', parroquia: '200351', abierto: '1 de noviembre', familias: 6, personas: 16 },
  { id: 'a-52', title: 'Refugio Las Palmas (Bellavista)', province: 'Galápagos', city: 'Santa Cruz', address: 'Las Palmas, parroquia Bellavista', parroquia: '200351', abierto: '13 de noviembre', familias: 8, personas: 23 },
  { id: 'a-53', title: 'Albergue en la Unidad Educativa Miguel Ángel Cazares (Puerto Ayora)', province: 'Galápagos', city: 'Santa Cruz', address: 'Unidad Educativa Miguel Ángel Cazares, Puerto Ayora', parroquia: '200350', abierto: '3 de noviembre', familias: 32, personas: 71 },
  { id: 'a-54', title: 'Albergue en la Unidad Educativa José de la Cuadra (Balao)', province: 'Guayas', city: 'Balao', address: 'Unidad Educativa José de la Cuadra', parroquia: '090350', abierto: '13 de octubre', familias: 11, personas: 38, punto: [-2.911366, -79.820743] },
  { id: 'a-55', title: 'Albergue Dauvin (Balzar)', province: 'Guayas', city: 'Balzar', address: 'Albergue Dauvin', parroquia: '090450', abierto: '9 de diciembre', familias: 29, personas: 117 },
  { id: 'a-56', title: 'Albergue en la Unidad Educativa 17 de Septiembre (Milagro)', province: 'Guayas', city: 'Milagro', address: 'Unidad Educativa 17 de Septiembre', parroquia: '091050', abierto: '14 de noviembre', familias: 6, personas: 17 },
  { id: 'a-57', title: 'Refugio en la Escuela Manuela de Ascázubi (La Victoria)', province: 'Guayas', city: 'Salitre', address: 'Escuela Manuela de Ascázubi, parroquia La Victoria', parroquia: '091952', abierto: '20 de diciembre', familias: 4, personas: 11 },
  { id: 'a-58', title: 'Albergue Municipal Santa Rosa (Santa Lucía)', province: 'Guayas', city: 'Santa Lucía', address: 'Albergue Municipal Santa Rosa', parroquia: '091850', abierto: '11 de diciembre', familias: 14, personas: 50 },
  { id: 'a-59', title: 'Albergue en la Unidad Educativa Juan E. Verdezoto (Babahoyo)', province: 'Los Ríos', city: 'Babahoyo', address: 'Unidad Educativa Juan E. Verdezoto', parroquia: '120150', abierto: '23 de diciembre', familias: 43, personas: 122 },
  { id: 'a-60', title: 'Refugio en la antigua escuela de San Fernando (Pimocha)', province: 'Los Ríos', city: 'Babahoyo', address: 'Antigua escuela del recinto San Fernando, parroquia Pimocha', parroquia: '120154', abierto: '26 de noviembre', familias: 13, personas: 34 },
  { id: 'a-61', title: 'Albergue en la iglesia San Juan Bautista (Pimocha)', province: 'Los Ríos', city: 'Babahoyo', address: 'Sala de catequesis de la iglesia San Juan Bautista, parroquia Pimocha', parroquia: '120154', abierto: '26 de noviembre', familias: 6, personas: 16 },
  { id: 'a-62', title: 'Albergue en la UPC de Pimocha', province: 'Los Ríos', city: 'Babahoyo', address: 'Unidad de Policía Comunitaria (UPC) de Pimocha', parroquia: '120154', abierto: '27 de noviembre', familias: 13, personas: 33 },
  { id: 'a-63', title: 'Albergue en la Academia Artesanal Honorato Vásquez (Mocache)', province: 'Los Ríos', city: 'Mocache', address: 'Academia Artesanal Honorato Vásquez', parroquia: '121250', abierto: '25 de noviembre', familias: 10, personas: 26 },
  { id: 'a-64', title: 'Refugio en el Plan Habitacional Tupe (Mocache)', province: 'Los Ríos', city: 'Mocache', address: 'Plan Habitacional Tupe', parroquia: '121250', abierto: '25 de noviembre', familias: 20, personas: 68 },
  { id: 'a-65', title: 'Albergue en la Escuela La Inmaculada (Montalvo)', province: 'Los Ríos', city: 'Montalvo', address: 'Escuela La Inmaculada', parroquia: '120350', abierto: '19 de diciembre', familias: 11, personas: 36, punto: [-1.790291, -79.286713] },
  { id: 'a-66', title: 'Albergue en el Centro Pedagógico y Refuerzo Académico (Catarama)', province: 'Los Ríos', city: 'Urdaneta', address: 'Centro Pedagógico y Refuerzo Académico, Catarama', parroquia: '120650', abierto: '22 de noviembre', familias: 10, personas: 26 },
  { id: 'a-67', title: 'Albergue en la Escuela Manuelita Sáenz (Los Ángeles)', province: 'Los Ríos', city: 'Ventanas', address: 'Escuela de Educación Básica Manuelita Sáenz, parroquia Los Ángeles', parroquia: '120754', abierto: '2 de diciembre', familias: 14, personas: 43 },
  { id: 'a-68', title: 'Albergue en la sede mortuoria de Macul (Antonio Sotomayor)', province: 'Los Ríos', city: 'Vinces', address: 'Sede mortuoria de Macul, parroquia Antonio Sotomayor', parroquia: '120851', abierto: '2 de diciembre', familias: 10, personas: 26 },
  { id: 'a-69', title: 'Albergue en la Unidad Educativa Rafael Sotomayor Gallardo (Antonio Sotomayor)', province: 'Los Ríos', city: 'Vinces', address: 'Unidad Educativa Rafael Sotomayor Gallardo, parroquia Antonio Sotomayor', parroquia: '120851', abierto: '2 de diciembre', familias: 8, personas: 22 },
  { id: 'a-70', title: 'Albergue en la sala de catequesis de la Santísima Trinidad (Montecristi)', province: 'Manabí', city: 'Montecristi', address: 'Sala de catequesis de la Santísima Trinidad', parroquia: '130950', abierto: '9 de noviembre', familias: 2, personas: 8 },
  { id: 'a-71', title: 'Albergue en la Casa Comunal de San Pablo (Santa Elena)', province: 'Santa Elena', city: 'Santa Elena', address: 'Casa Comunal de San Pablo', parroquia: '240150', abierto: '18 de diciembre', familias: 38, personas: 121 },
  { id: 'a-72', title: 'Albergue en la Federación Deportiva de Santa Elena', province: 'Santa Elena', city: 'Santa Elena', address: 'Federación Deportiva de Santa Elena (FEDESE)', parroquia: '240150', abierto: '18 de diciembre', familias: 3, personas: 11, punto: [-2.226681, -80.854997] },
  { id: 'a-73', title: 'Albergue en la sede barrial Entre Ríos (Santa Elena)', province: 'Santa Elena', city: 'Santa Elena', address: 'Sede barrial Entre Ríos', parroquia: '240150', abierto: '18 de diciembre', familias: 6, personas: 19 },
  { id: 'a-74', title: 'Albergue en la sede barrial Tipán Nizza (Santa Elena)', province: 'Santa Elena', city: 'Santa Elena', address: 'Sede barrial Tipán Nizza', parroquia: '240150', abierto: '18 de diciembre', familias: 8, personas: 20 },
  { id: 'a-76', title: 'Albergue en la Unidad Educativa Tabiazo (Esmeraldas)', province: 'Esmeraldas', city: 'Esmeraldas', address: 'Unidad Educativa Tabiazo, parroquia Tabiazo', parroquia: '080165', abierto: '26 de diciembre', familias: 8, personas: 23 },
  { id: 'a-77', title: 'Refugio en la Casa de Acogida de Boca del Sucio (San Gregorio)', province: 'Esmeraldas', city: 'Muisne', address: 'Casa de Acogida de Boca del Sucio, parroquia San Gregorio', parroquia: '080357', abierto: '25 de diciembre', cerrado: '28 de diciembre', familias: 0, personas: 0 },
  { id: 'a-91', title: 'Refugio en la Casa de la Mujer Caemba (Tonchigüe)', province: 'Esmeraldas', city: 'Atacames', address: 'Casa de la Mujer Caemba, parroquia Tonchigüe', parroquia: '080653', abierto: '26 de diciembre', familias: 20, personas: 60 },
  { id: 'a-92', title: 'Albergue en el GAD parroquial de Súa', province: 'Esmeraldas', city: 'Atacames', address: 'GAD parroquial de Súa', parroquia: '080652', abierto: '26 de diciembre', familias: 30, personas: 120 },
  { id: 'a-78', title: 'Refugio en la iglesia Santa Rita de Casia (Colonche)', province: 'Santa Elena', city: 'Santa Elena', address: 'Iglesia Santa Rita de Casia, parroquia Colonche', parroquia: '240152', abierto: '25 de diciembre', familias: 5, personas: 14 },
];

/** Compilado por Polimétrica; la fuente de cada registro es el informe oficial. */
export const ALBERGUES_OFICIALES: CuratedTimelineRecord[] = ALBERGUES.map((a) => {
  const { dia, ...fuente } = a.province === 'Esmeraldas' ? INFORME_ESMERALDAS : INFORME_ALBERGUES;
  return {
    id: a.id,
    category: 'albergue',
    title: a.title,
    summary: a.cerrado ? `Cerrado, según el informe oficial del ${dia}: abrió el ${a.abierto} y cerró el ${a.cerrado}.` : `Abierto desde el ${a.abierto}. El ${dia} acogía a ${a.personas} personas de ${a.familias} familias.`,
    province: a.province,
    city: a.city,
    address_or_ref: a.address,
    public_contact: null,
    operating_hours: null,
    items_or_capacity: a.cerrado ? null : `${a.familias} familias (${a.personas} personas) el ${dia}`,
    confidence: 'alta',
    verification_status: 'verificado_oficial',
    needs_verification: false,
    verification_note: a.punto ? null : 'Sin punto en el mapa: el informe no da la dirección y no lo ubicamos con certeza en OpenStreetMap.',
    alternate_route: null,
    operational_status: a.cerrado ? 'cerrado_temporal' : 'activo',
    ...(a.punto ? { latitude: a.punto[0], longitude: a.punto[1], location_precision: 'lugar' as const } : {}),
    dpa_canton: a.parroquia.slice(0, 4),
    dpa_parroquia: a.parroquia,
    help_types: ['techo'],
    ...fuente,
    is_public: true,
  };
});
