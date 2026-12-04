import { Env, generateState, isAllowedUser, createSession, setSessionCookie, clearSessionCookie, jsonResponse, getSession, timingSafeEqualText } from './utils';

const PASSWORD_SESSION_TTL = 30 * 24 * 60 * 60; // 30 days
const FAIL_WINDOW_TTL = 600; // 10 minutes
const MAX_FAILS = 8;

const GITHUB_AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const SITE_URL = 'https://alidadei.github.io';

export async function handleLogin(request: Request, env: Env): Promise<Response> {
  const state = generateState();
  const url = new URL(request.url);
  const redirectUri = `${url.origin}/api/auth/callback`;

  const params = new URLSearchParams({
    client_id: env.GITHUB_APP_CLIENT_ID,
    redirect_uri: redirectUri,
    state,
    scope: '',
  });

  await env.SESSIONS.put(`oauth_state:${state}`, '1', { expirationTtl: 300 });

  return new Response(null, {
    status: 302,
    headers: { Location: `${GITHUB_AUTHORIZE_URL}?${params}` },
  });
}

export async function handleCallback(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');

  if (!code || !state) {
    return new Response('Missing code or state', { status: 400 });
  }

  const storedState = await env.SESSIONS.get(`oauth_state:${state}`);
  if (!storedState) {
    return new Response('Invalid or expired state', { status: 403 });
  }
  await env.SESSIONS.delete(`oauth_state:${state}`);

  let tokenData: { access_token?: string; error?: string };
  try {
    const tokenResponse = await fetch(GITHUB_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        client_id: env.GITHUB_APP_CLIENT_ID,
        client_secret: env.GITHUB_APP_CLIENT_SECRET || '',
        code,
      }),
    });
    tokenData = await tokenResponse.json() as typeof tokenData;
  } catch (e) {
    return new Response('Token exchange failed', { status: 502 });
  }

  if (!tokenData.access_token) {
    return new Response(`Token error: ${tokenData.error || 'unknown'}`, { status: 400 });
  }

  let userData: { id: number; login: string; avatar_url?: string };
  try {
    const userResponse = await fetch('https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: 'application/vnd.github.v3+json',
        'User-Agent': 'yhl-blog-cms',
      },
    });
    userData = await userResponse.json() as typeof userData;
  } catch (e) {
    return new Response('Failed to fetch user info', { status: 502 });
  }

  if (!userData.id) {
    return new Response('Invalid user data', { status: 400 });
  }

  if (!isAllowedUser(userData.id, env.ALLOWED_USER_IDS)) {
    return new Response(null, {
      status: 302,
      headers: {
        Location: `${SITE_URL}/zh/admin/?error=unauthorized`,
        'Set-Cookie': clearSessionCookie(),
      },
    });
  }

  const sessionId = await createSession(env.SESSIONS, userData.id, tokenData.access_token);

  return new Response(null, {
    status: 302,
    headers: {
      Location: `${SITE_URL}/zh/admin/#session=${sessionId}`,
    },
  });
}

export async function handlePasswordLogin(request: Request, env: Env): Promise<Response> {
  if (!env.ADMIN_PASSWORD || !env.GITHUB_PAT) {
    return jsonResponse({ error: '服务端未配置密码登录（缺少 ADMIN_PASSWORD 或 GITHUB_PAT）' }, 503);
  }
  let body: { password?: unknown };
  try {
    body = await request.json() as { password?: unknown };
  } catch {
    return jsonResponse({ error: '请求体格式错误' }, 400);
  }
  if (typeof body?.password !== 'string') {
    return jsonResponse({ error: '请输入密码' }, 400);
  }

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const failKey = `login_fail:${ip}`;
  const failCount = Number((await env.SESSIONS.get(failKey)) || '0');
  if (failCount >= MAX_FAILS) {
    return jsonResponse({ error: '尝试次数过多，请 10 分钟后再试' }, 429);
  }

  const ok = await timingSafeEqualText(body.password, env.ADMIN_PASSWORD);
  if (!ok) {
    await env.SESSIONS.put(failKey, String(failCount + 1), { expirationTtl: FAIL_WINDOW_TTL });
    return jsonResponse({ error: '密码错误' }, 401);
  }

  await env.SESSIONS.delete(failKey);
  const sessionId = await createSession(env.SESSIONS, 0, env.GITHUB_PAT, {
    ttlSeconds: PASSWORD_SESSION_TTL,
    authMethod: 'password',
  });
  return jsonResponse({
    ok: true,
    session: sessionId,
    user: { id: 0, login: env.REPO_OWNER },
  });
}

export async function handleLogout(request: Request, env: Env): Promise<Response> {
  const headerToken = request.headers.get('X-Session-Token');
  if (headerToken) {
    await env.SESSIONS.delete(`session:${headerToken}`);
  }
  const session = await getSession(env.SESSIONS, request);
  if (session) {
    const cookie = request.headers.get('Cookie') || '';
    const match = cookie.match(/cms_session=([a-f0-9]+)/);
    if (match) {
      await env.SESSIONS.delete(`session:${match[1]}`);
    }
  }

  return new Response(null, {
    status: 302,
    headers: {
      Location: `${SITE_URL}/zh/admin/`,
      'Set-Cookie': clearSessionCookie(),
    },
  });
}

export async function handleGetUser(request: Request, env: Env): Promise<Response> {
  const session = await getSession(env.SESSIONS, request);
  if (!session) {
    return jsonResponse({ authenticated: false }, 401);
  }
  if (session.authMethod === 'password') {
    return jsonResponse({ authenticated: true, user: { id: 0, login: env.REPO_OWNER } });
  }

  try {
    const userResponse = await fetch('https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        Accept: 'application/vnd.github.v3+json',
        'User-Agent': 'yhl-blog-cms',
      },
    });

    if (!userResponse.ok) {
      return jsonResponse({ error: 'Failed to fetch user info' }, 500);
    }

    const userData = await userResponse.json() as { id: number; login: string; avatar_url?: string };
    return jsonResponse({
      authenticated: true,
      user: {
        id: userData.id,
        login: userData.login,
        avatar_url: userData.avatar_url,
      },
    });
  } catch (e) {
    return jsonResponse({ error: 'Failed to fetch user info' }, 502);
  }
}
