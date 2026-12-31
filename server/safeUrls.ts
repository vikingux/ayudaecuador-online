import dns from 'node:dns/promises';
import net from 'node:net';

/** Enlaces externos: solo HTTPS público, nunca la red privada del servidor. */

export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '');
  const version = net.isIP(clean);
  if (version === 4) {
    const parts = clean.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    ) {
      return true;
    }
    return false;
  }
  if (version === 6) {
    const lower = clean.toLowerCase();
    if (
      lower === '::' ||
      lower === '::1' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe8') ||
      lower.startsWith('fe9') ||
      lower.startsWith('fea') ||
      lower.startsWith('feb') ||
      lower.startsWith('ff')
    ) {
      return true;
    }
    return false;
  }
  return true;
}

export function validateSafePublicHttpsUrl(rawUrl: string): { valid: boolean; reason: string; host?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: true, reason: 'Sin enlace adjunto' };
  }
  if (trimmed.length > 500) {
    return { valid: false, reason: 'La URL supera la longitud máxima permitida (500 caracteres).' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return { valid: false, reason: 'Solo se permiten enlaces HTTPS públicos.' };
    }
    if (parsed.username || parsed.password) {
      return { valid: false, reason: 'URL bloqueada: no se permiten credenciales embebidas.' };
    }
    if (parsed.port && parsed.port !== '443') {
      return { valid: false, reason: 'Solo se permite el puerto HTTPS estándar (443).' };
    }
    const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    const blockedHosts = ['localhost', 'localhost.localdomain', '127.0.0.1', '0.0.0.0', '::1', '169.254.169.254'];
    if (
      !host ||
      blockedHosts.includes(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      (net.isIP(host) !== 0 && isPrivateOrReservedIp(host))
    ) {
      return { valid: false, reason: 'Host bloqueado por política de seguridad de red.' };
    }
    return { valid: true, reason: 'URL HTTPS pública válida', host };
  } catch {
    return { valid: false, reason: 'Formato de URL inválido.' };
  }
}

export function isTestLoopbackUrl(rawUrl: string): { valid: boolean; reason: string; host?: string } | null {
  if (process.env.NODE_ENV !== 'test') return null;
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    const loopback = host === '127.0.0.1' || host === 'localhost' || host === '::1';
    if (loopback && (parsed.protocol === 'http:' || parsed.protocol === 'https:')) {
      return { valid: true, reason: 'Loopback permitido solo en NODE_ENV=test', host };
    }
  } catch {
    return { valid: false, reason: 'Formato de URL inválido.' };
  }
  return null;
}

export async function validateSafeExternalUrlWithDns(
  rawUrl: string
): Promise<{ valid: boolean; reason: string; host?: string }> {
  const testLoopback = isTestLoopbackUrl(rawUrl);
  if (testLoopback) return testLoopback;
  const basic = validateSafePublicHttpsUrl(rawUrl);
  if (!basic.valid || !basic.host) {
    return basic;
  }
  if (net.isIP(basic.host) !== 0) {
    return isPrivateOrReservedIp(basic.host)
      ? { valid: false, reason: 'IP destino bloqueada por seguridad de red.' }
      : basic;
  }
  try {
    const records = await dns.lookup(basic.host, { all: true, verbatim: true });
    if (!records.length || records.some((r) => isPrivateOrReservedIp(r.address))) {
      return { valid: false, reason: 'Resolución DNS apunta a dirección privada o reservada.' };
    }
    return basic;
  } catch {
    return { valid: false, reason: 'No se pudo verificar la resolución DNS pública del host.' };
  }
}
