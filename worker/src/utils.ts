export interface Env {
  GITHUB_APP_CLIENT_ID: string;
  GITHUB_APP_CLIENT_SECRET: string;
  GITHUB_APP_ID: string;
  ALLOWED_USER_IDS: string;
  ALLOWED_ORIGINS: string;
  REPO_OWNER: string;
  REPO_NAME: string;
  BRANCH: string;
  SESSIONS: KVNamespace;
  ADMIN_PASSWORD?: string;
  GITHUB_PAT?: string;
}

export interface SessionData {
  userId: number;
  accessToken: string;
  authMethod?: 'oauth' | 'password';
}

export async function timingSafeEqualText(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const va = new Uint8Array(ha);
  const vb = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < va.length; i++) diff |= va[i] ^ vb[i];
  return diff === 0;
}

const SESSION_TTL = 8 * 60 * 60; // 8 hours

export function isAllowedCorsOrigin(origin: string | null, allowedOrigins: string | undefined): boolean {
  // Requests made by Worker/CI do not carry a browser Origin header. CORS is a
  // browser boundary, so authentication remains responsible for API access.
  if (!origin) return true;
  if (!allowedOrigins) return false;

  return allowedOrigins
    .split(',')
    .map(value => value.trim().replace(/\/$/, ''))
    .filter(Boolean)
    .some((allowedOrigin) => {
      if (allowedOrigin.endsWith(':*')) {
        try {
          const actual = new URL(origin);
          const allowed = new URL(allowedOrigin.slice(0, -2));
          return actual.protocol === allowed.protocol
            && actual.hostname === allowed.hostname
            && actual.port !== '';
        } catch {
          return false;
        }
      }
      return origin === allowedOrigin;
    });
}

export function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin');
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Session-Token',
    'Vary': 'Origin',
  };

  if (origin && isAllowedCorsOrigin(origin, env.ALLOWED_ORIGINS)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
  }

  return headers;
}

export function jsonResponse(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
  });
}

export function corsResponse(data: unknown, request: Request, env: Env, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...corsHeaders(request, env),
    },
  });
}

export function generateState(): string {
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  return Array.from(array, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function isAllowedUser(userId: number, allowedIds: string | undefined): boolean {
  if (!allowedIds) return false;
  return allowedIds.split(',').map(Number).includes(userId);
}

export async function createSession(
  kv: KVNamespace,
  userId: number,
  accessToken: string,
  opts: { ttlSeconds?: number; authMethod?: 'oauth' | 'password' } = {},
): Promise<string> {
  const sessionId = generateState();
  const data: SessionData = { userId, accessToken, authMethod: opts.authMethod ?? 'oauth' };
  await kv.put(`session:${sessionId}`, JSON.stringify(data), { expirationTtl: opts.ttlSeconds ?? SESSION_TTL });
  return sessionId;
}

export async function getSession(kv: KVNamespace, request: Request): Promise<SessionData | null> {
  // Check X-Session-Token header first (for API calls from admin page)
  const headerToken = request.headers.get('X-Session-Token');
  if (headerToken) {
    const data = await kv.get(`session:${headerToken}`);
    if (!data) return null;
    return JSON.parse(data);
  }

  // Fallback to cookie
  const cookie = request.headers.get('Cookie') || '';
  const match = cookie.match(/cms_session=([a-f0-9]+)/);
  if (!match) return null;
  const data = await kv.get(`session:${match[1]}`);
  if (!data) return null;
  return JSON.parse(data);
}

export function setSessionCookie(sessionId: string): string {
  return `cms_session=${sessionId}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=28800`;
}

export function clearSessionCookie(): string {
  return 'cms_session=; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=0';
}
