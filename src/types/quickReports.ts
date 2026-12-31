export type QuickReportKind = 'ayuda' | 'reporte';
export type QuickReportStatus = 'nuevo' | 'en_atencion' | 'resuelto';

export const QUICK_TOPICS: Record<QuickReportKind, { id: string; label: string }[]> = {
  ayuda: [
    { id: 'rescate', label: 'Rescate o evacuación' },
    { id: 'agua_comida', label: 'Agua o comida' },
    { id: 'medicina', label: 'Medicinas o salud' },
    { id: 'albergue', label: 'Un lugar donde dormir' },
    { id: 'otra_ayuda', label: 'Otra cosa' },
  ],
  reporte: [
    { id: 'via_cerrada', label: 'Vía cerrada' },
    { id: 'inundacion', label: 'Inundación' },
    { id: 'deslizamiento', label: 'Deslizamiento' },
    { id: 'puente', label: 'Puente dañado' },
    { id: 'edificio', label: 'Casa o edificio dañado' },
    { id: 'otro_reporte', label: 'Otra cosa' },
  ],
};

export const MAX_PHOTOS = 3;

export const DELIVERY_ANSWERS = {
  recibio_todo: 'Recibí todo',
  recibio_parte: 'Recibí una parte',
  sigue_esperando: 'Sigo esperando',
} as const;
export const MISSING_HELP = {
  agua: 'Agua', alimentos: 'Alimentos', salud: 'Medicinas o salud', albergue: 'Dónde dormir', otra: 'Otra ayuda',
} as const;

export interface DeliveryReply {
  answer: keyof typeof DELIVERY_ANSWERS;
  missing: (keyof typeof MISSING_HELP)[];
  /** Versión que consultó la persona antes de responder. */
  updated_at: string;
}

export const needsDeliveryReview = (r: QuickReport) =>
  r.kind === 'ayuda' && !r.archived_at && r.status === 'resuelto' && !!r.delivery && r.delivery.answer !== 'recibio_todo';

/** Solo lo ven coordinación y administración. Nunca sale en rutas públicas. */
export interface QuickReport {
  id: string;
  idempotency_key: string | null;
  kind: QuickReportKind;
  topic: string;
  details: string;
  phone: string;
  province: string;
  place: string;
  latitude: number | null;
  longitude: number | null;
  photos: { key: string; type: string }[];
  status: QuickReportStatus;
  published_code: string | null;
  created_at: string;
  /** Cuándo se escribió, si esperó sin señal en el teléfono. */
  written_at?: string;
  updated_at: string;
  /** Lo trajo otra persona en un QR. Dice qué falta. `lost`: las fotos ya llegaron, pero no se pudieron guardar. */
  relayed?: { at: string; photos: number; cut: boolean; lost?: boolean };
  /** Última respuesta privada. Se conserva al atender el pedido y se retira al resolverlo de nuevo. */
  delivery?: DeliveryReply;
  /** La versión queda como «desconocida» si no se reconoce. accepted_at indica cuándo el servidor registró la aceptación. */
  consent?: { version: string; accepted_at: string };
  /** Archivado: sale de la bandeja, pero se conserva. */
  archived_at?: string | null;
  history?: { at: string; by: string; action: QuickReportStatus | DeliveryReply['answer'] | 'archivado' | 'recuperado' | 'a_revision' | 'completado' | 'completado_sin_fotos' }[];
}

export function topicLabel(kind: QuickReportKind, topic: string): string {
  return QUICK_TOPICS[kind].find((t) => t.id === topic)?.label ?? topic;
}
