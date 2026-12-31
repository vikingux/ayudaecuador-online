import { useRef } from 'react';
import type { DonationLot } from '../types/sitedeck';
import { newKey } from './submit';

/** Un intento vive en el formulario hasta que llega el folio o se cambian los datos de la caja. */
export function useRegisterDonation() {
  const pending = useRef<{ details: string; key: string } | null>(null);
  return async (payload: Record<string, unknown>) => {
    // La actualización automática del saldo no convierte un reintento en otra donación.
    const { balance_confirmed_at: _balance, ...details } = payload;
    const signature = JSON.stringify(details);
    if (pending.current?.details !== signature) pending.current = { details: signature, key: newKey() };
    const attempt = pending.current;
    const res = await fetch('/api/v1/donations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': attempt.key },
      body: JSON.stringify(payload),
    });
    const body: { donation?: DonationLot; error?: string } = await res.json();
    const donation = res.ok && typeof body?.donation?.folio === 'string' ? body.donation : undefined;
    if (donation && pending.current === attempt) pending.current = null;
    return { status: res.status, donation, error: body?.error };
  };
}
