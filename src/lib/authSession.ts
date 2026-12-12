// Holds the active authenticated session token strictly in JavaScript memory
// (never persisted to localStorage or sessionStorage).
let memorySessionToken: string | null = null;

export function setAuthSessionToken(token: string | null): void {
  memorySessionToken = token && typeof token === 'string' && token.trim() ? token.trim() : null;
}

export function getAuthSessionToken(): string | null {
  return memorySessionToken;
}

export function getAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra || {}) };
  if (memorySessionToken) {
    headers['Authorization'] = `Bearer ${memorySessionToken}`;
  }
  return headers;
}
