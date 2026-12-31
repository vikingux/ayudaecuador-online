import type { DonationTrackingStatus } from '../types/sitedeck';

/** Lo que hace falta para volver a ver una donación. Queda solo en este teléfono. */
export interface MyDonation { folio: string; what: string; center: string }
export interface DonationLabel { folio: string; status: DonationTrackingStatus; center: string; province: string; short_url: string; qr_svg: string; cached: boolean }

const KEY = 'ayudaec-mis-donaciones-v1';
const MAX = 20;
export const FOLIO = /^DON-EC-\d{8}-[A-F0-9]{4}$/;

/** El estado como lo entiende quien dona. `arrived`: el centro ya la recibió. */
export const DONOR_STATUS: Record<DonationTrackingStatus, { title: string; arrived: boolean }> = {
  comprometido: { title: 'Todavía no llega', arrived: false },
  almacenado: { title: 'Guardada, lista para salir', arrived: false },
  en_transito: { title: 'Va en camino', arrived: false },
  recibido_en_destino: { title: '¡Llegó!', arrived: true },
  entregado: { title: '¡Ya se entregó!', arrived: true },
  verificado: { title: '¡Ya se entregó!', arrived: true },
};

const valid = (d: unknown): d is MyDonation => {
  const { folio, what, center } = (d ?? {}) as Record<string, unknown>;
  return typeof folio === 'string' && FOLIO.test(folio) && typeof what === 'string' && typeof center === 'string';
};

export function readMine(): MyDonation[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter(valid).slice(0, MAX) : [];
  } catch {
    return [];
  }
}

function write(list: MyDonation[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
    return true;
  } catch {
    return false;
  }
}

export const keepMine = ({ folio, what, center }: MyDonation) =>
  write([{ folio, what, center }, ...readMine().filter((d) => d.folio !== folio)]);
export const forgetMine = (folio: string) => write(readMine().filter((d) => d.folio !== folio));

/** `null` indica un código inexistente. La app instalada puede responder con la última copia. */
export async function readLabel(folio: string, signal?: AbortSignal): Promise<DonationLabel | null> {
  const res = await fetch(`/api/v1/donations/${encodeURIComponent(folio)}/qr`, { signal, cache: 'no-store' });
  if (res.status === 404) return null;
  const body = await res.json();
  if (!res.ok || !Object.hasOwn(DONOR_STATUS, body?.donation?.status) || typeof body.qr_svg !== 'string') throw new Error('Respuesta no válida');
  return {
    folio: body.folio, status: body.donation.status, center: body.donation.target_center_name, province: body.donation.target_province,
    short_url: body.short_url, qr_svg: body.qr_svg, cached: res.headers.get('X-AyudaEC-Cached') === '1',
  };
}
