/** Lectura de la API de redir.page. */

export function resolveRedirBearerToken(): {
  token: string | null;
  authMode: 'api_key' | 'oauth_access_token' | 'none';
} {
  const directApiKey = process.env.REDIR_API_KEY?.trim() || '';
  if (directApiKey) {
    return { token: directApiKey, authMode: 'api_key' };
  }

  const oauthAccessToken = process.env.REDIR_OAUTH_ACCESS_TOKEN?.trim() || '';
  if (oauthAccessToken) {
    return { token: oauthAccessToken, authMode: 'oauth_access_token' };
  }

  return { token: null, authMode: 'none' };
}

export function isRedirApiSuccess(json: Record<string, unknown>): boolean {
  if (!('error' in json)) return true;
  const err = json.error;
  return err === false || err === 0 || err === '0';
}
