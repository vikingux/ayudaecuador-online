/**
 * Namespace PÚBLICO de Paquidermus.
 *
 * El índice de ayuda (centros de acopio, alertas, paquete offline) vive en su
 * propio namespace porque el namespace interno `ayudaecuador` es la memoria del
 * proyecto: tiene documentos de infraestructura (bóveda, llaves, rotación) que
 * un ciudadano no debe poder leer.
 *
 * El token que se usa aquí es de solo lectura y está acotado a ese namespace:
 * pedir otro namespace con él devuelve 403 en el servidor.
 */

export interface PaquidermusPublicConfig {
  baseUrl: string;
  mcpUrl: string;
  namespace: string;
  readToken: string;
}

const NAMESPACE_RE = /^[a-z0-9][a-z0-9_-]{0,62}$/;

function trimSlash(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

export function resolvePaquidermusPublicConfig(): PaquidermusPublicConfig | null {
  const rawNs = (process.env.PAQUIDERMUS_PUBLIC_NAMESPACE || 'ayuda').trim().toLowerCase();
  const namespace = NAMESPACE_RE.test(rawNs) ? rawNs : 'ayuda';

  const configuredMcp = trimSlash(process.env.PAQUIDERMUS_PUBLIC_MCP_URL || '');
  let baseUrl = trimSlash(process.env.PAQUIDERMUS_BASE_URL || '');
  if (!baseUrl) {
    const mainMcp = trimSlash(process.env.PAQUIDERMUS_MCP_URL || '');
    baseUrl = mainMcp.replace(/\/mcp\/[^/]+$/, '');
  }
  const mcpUrl = configuredMcp || (baseUrl ? `${baseUrl}/mcp/${namespace}` : '');
  const readToken = (process.env.PAQUIDERMUS_PUBLIC_READ_TOKEN || '').trim();

  if (!mcpUrl || !readToken) return null;
  return { baseUrl, mcpUrl, namespace, readToken };
}
