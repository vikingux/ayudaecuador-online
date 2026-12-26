const TOKEN_KEY = 'ayudaec_curator_token';
const SESSION_HINT_KEY = 'ayudaec_curator_session';

/** Holds no secret: it only says this browser opened a staff session, because the cookie itself is HttpOnly. */
export function hasCuratorSessionHint(): boolean {
  try {
    return localStorage.getItem(SESSION_HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function markCuratorSession(open: boolean): void {
  try {
    if (open) localStorage.setItem(SESSION_HINT_KEY, '1');
    else localStorage.removeItem(SESSION_HINT_KEY);
  } catch {
    /* localStorage puede estar bloqueado */
  }
}

/** Lo que el equipo vio queda guardado para usarlo sin señal: no debe quedar para quien use el equipo después. */
async function forgetOfflineData(): Promise<void> {
  try {
    await caches.delete('ayudaec-offline-data');
  } catch {
    /* sin caché disponible */
  }
}

export function readCuratorToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function writeCuratorToken(token: string): void {
  try {
    const clean = token.trim();
    if (clean) sessionStorage.setItem(TOKEN_KEY, clean);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* sessionStorage puede estar bloqueado */
  }
}

export function curatorAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra || {}) };
  const token = readCuratorToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

/** Con el texto vacío cierra la sesión. `logoutUrl`: dónde cerrar también la cuenta de Authentik. */
export async function openCuratorSession(token: string): Promise<{ ok: boolean; role?: string; error?: string; logoutUrl?: string }> {
  const clean = token.trim();
  try {
    if (!clean) {
      writeCuratorToken('');
      await forgetOfflineData();
      const res = await fetch('/api/v1/auth/logout', { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      markCuratorSession(false);
      await forgetOfflineData();
      return { ok: true, logoutUrl: typeof body.logout_url === 'string' ? body.logout_url : undefined };
    }
    const res = await fetch('/api/v1/auth/curator-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${clean}` },
      body: JSON.stringify({ token: clean }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: body.error || 'Esa credencial no es válida.' };
    writeCuratorToken(clean);
    markCuratorSession(true);
    await forgetOfflineData();
    return { ok: true, role: body.role };
  } catch {
    return { ok: false, error: 'Sin conexión. No pudimos comprobar la credencial.' };
  }
}

export interface CuratorSession {
  authenticated: boolean;
  role: string;
  /** Solo con cuenta propia. */
  name?: string;
  /** El servidor tiene configurado el inicio con usuario y contraseña. */
  sso?: boolean;
  /** Centros que tiene asignados un gestor. */
  centers?: string[];
  /** El servidor real no tiene clave de cifrado. Solo se avisa a administración y coordinación. */
  unencrypted?: boolean;
}

export async function readCuratorSession(signal?: AbortSignal): Promise<CuratorSession> {
  try {
    const res = await fetch('/api/v1/auth/me', { headers: curatorAuthHeaders(), signal });
    if (!res.ok) return { authenticated: false, role: 'public' };
    const body = await res.json();
    // La sesión venció o cambió desde la última vez
    if (hasCuratorSessionHint() !== Boolean(body.authenticated)) await forgetOfflineData();
    markCuratorSession(Boolean(body.authenticated));
    return { authenticated: Boolean(body.authenticated), role: String(body.role || 'public'), name: body.name || undefined, sso: Boolean(body.sso), centers: Array.isArray(body.centers) ? body.centers : [], unencrypted: Boolean(body.unencrypted) };
  } catch {
    return { authenticated: false, role: 'public' };
  }
}
