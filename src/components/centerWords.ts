import { NEED_CATEGORY_LABEL, type PreviewCenter, type PreviewNeed } from '../types/sitedeck';
import type { Tone } from './ui/admin';

export const CENTER_STATUS: Record<PreviewCenter['operational_status'], [string, Tone]> = {
  activo: ['Activo', 'success'],
  por_confirmar: ['Por confirmar', 'warn'],
  casi_lleno: ['Casi lleno', 'warn'],
  saturado: ['Lleno', 'warn'],
  reubicado: ['Se movió', 'warn'],
  cerrado_temporal: ['Cerrado por ahora', 'danger'],
};
export const ORGANIZERS = {
  ong: 'ONG o fundación', municipio: 'Municipio', iglesia: 'Iglesia o parroquia', universidad: 'Universidad', colectivo_ciudadano: 'Grupo ciudadano', empresa_privada: 'Empresa',
} as const;
export const URGENCY_WORDS: Record<PreviewNeed['urgency'], string> = { critica: 'muy urgente', alta: 'urgente', media: 'hace falta', cubierta: 'cubierto' };

const RANK = Object.keys(URGENCY_WORDS);
/** Lo que todavía hace falta, primero lo más urgente. */
export const openNeeds = (c: PreviewCenter): PreviewNeed[] =>
  c.needs.filter((n) => n.urgency !== 'cubierta').sort((a, b) => RANK.indexOf(a.urgency) - RANK.indexOf(b.urgency));

/** "Manta, Manabí"; si el cantón y la provincia son iguales, una sola vez. */
export const place = (canton: string, province: string): string => (!canton || canton === province ? province : `${canton}, ${province}`);

export const acceptedText = (c: PreviewCenter): string => (c.accepted_items ?? c.accepted_types.map((t) => NEED_CATEGORY_LABEL[t])).join(', ') || 'Por confirmar';
