import { Env, corsHeaders, isAllowedCorsOrigin, jsonResponse } from './utils';
import { isAllowedFilePath, isAllowedImagePath, isAllowedPostPath } from './paths';
import { handleLogin, handleCallback, handleLogout, handleGetUser, handlePasswordLogin } from './auth';
import {
  handleListPosts,
  handleGetPost,
  handleSavePost,
  handleDeletePost,
  handleGetFile,
  handleSaveFile,
  handleImageUpload,
  handleListImages,
  handleDeleteImage,
  handleDeployStatus,
} from './github-api';
import { handleBatchOperation } from './batch';
import { handleGetSiteMode, handleSetSiteMode } from './site-mode';

function wrapCors(handler: () => Promise<Response>, request: Request, env: Env): Promise<Response> {
  return handler().then(res => {
    const headers = new Headers(res.headers);
    const cors = corsHeaders(request, env);
    for (const [k, v] of Object.entries(cors)) headers.set(k, v);
    return new Response(res.body, { status: res.status, headers });
  });
}

// 路径白名单外的仓库路径一律 403(如 .github/workflows/,写入即等于 CI 任意代码执行)
function pathForbidden(): Response {
  return jsonResponse({ error: 'Path not allowed' }, 403);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const requestOrigin = request.headers.get('Origin');

    if (!isAllowedCorsOrigin(requestOrigin, env.ALLOWED_ORIGINS)) {
      return jsonResponse({ error: 'Origin not allowed' }, 403, { Vary: 'Origin' });
    }

    // CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    try {
      // Auth routes (redirect-based, no CORS needed)
      if (path === '/api/auth/login' && request.method === 'GET') {
        return handleLogin(request, env);
      }
      if (path === '/api/auth/callback' && request.method === 'GET') {
        return handleCallback(request, env);
      }
      if (path === '/api/auth/password' && request.method === 'POST') {
        return wrapCors(() => handlePasswordLogin(request, env), request, env);
      }
      if (path === '/api/auth/logout' && request.method === 'POST') {
        return wrapCors(() => handleLogout(request, env), request, env);
      }

      // API routes (CORS-wrapped)
      if (path === '/api/user' && request.method === 'GET') {
        return wrapCors(() => handleGetUser(request, env), request, env);
      }
      // 站点对外隐藏开关:读公开,写需要管理后台会话
      if (path === '/api/site-mode' && request.method === 'GET') {
        return wrapCors(() => handleGetSiteMode(env), request, env);
      }
      if (path === '/api/site-mode' && request.method === 'POST') {
        return wrapCors(() => handleSetSiteMode(request, env), request, env);
      }
      if (path === '/api/posts' && request.method === 'GET') {
        return wrapCors(() => handleListPosts(request, env), request, env);
      }
      if (path === '/api/posts/upload' && request.method === 'POST') {
        return wrapCors(() => handleImageUpload(request, env), request, env);
      }
      if (path === '/api/images' && request.method === 'GET') {
        return wrapCors(() => handleListImages(request, env), request, env);
      }
      if (path === '/api/images/upload' && request.method === 'POST') {
        return wrapCors(() => handleImageUpload(request, env), request, env);
      }

      if (path.startsWith('/api/posts/') && path !== '/api/posts/upload') {
        const filePath = decodeURIComponent(path.slice('/api/posts/'.length));
        if (!isAllowedPostPath(filePath)) return pathForbidden();
        if (request.method === 'GET') return wrapCors(() => handleGetPost(request, env, filePath), request, env);
        if (request.method === 'PUT') return wrapCors(() => handleSavePost(request, env, filePath), request, env);
        if (request.method === 'DELETE') return wrapCors(() => handleDeletePost(request, env, filePath), request, env);
      }

      if (path.startsWith('/api/file/')) {
        const filePath = decodeURIComponent(path.slice('/api/file/'.length));
        if (!isAllowedFilePath(filePath)) return pathForbidden();
        if (request.method === 'GET') return wrapCors(() => handleGetFile(request, env, filePath), request, env);
        if (request.method === 'PUT') return wrapCors(() => handleSaveFile(request, env, filePath), request, env);
      }

      if (path.startsWith('/api/images/') && request.method === 'DELETE') {
        const filePath = decodeURIComponent(path.slice('/api/images/'.length));
        if (!isAllowedImagePath(filePath)) return pathForbidden();
        return wrapCors(() => handleDeleteImage(request, env, filePath), request, env);
      }

      if (path === '/api/batch' && request.method === 'POST') {
        return wrapCors(() => handleBatchOperation(request, env), request, env);
      }

      if (path === '/api/deploy/status' && request.method === 'GET') {
        return wrapCors(() => handleDeployStatus(request, env), request, env);
      }

      // Feed proxy:构建时 CI 经此反代抓取被 Cloudflare 拦截的友链 feed(白名单防开放代理滥用)
      if (path === '/api/feed-proxy' && request.method === 'GET') {
        const target = url.searchParams.get('url');
        const ALLOWED_FEEDS = [
          'https://ngaizean.com/index.xml',
          'https://ngaizean.com/posts/index.xml',
        ];
        if (!target || !ALLOWED_FEEDS.includes(target)) {
          return new Response('forbidden', { status: 403 });
        }
        const up = await fetch(target, {
          headers: {
            'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            accept: 'application/rss+xml, application/xml, text/xml, */*',
          },
        });
        return new Response(up.body, {
          status: up.status,
          headers: {
            'content-type': up.headers.get('content-type') || 'application/xml',
            'cache-control': 'public, max-age=3600',
          },
        });
      }

      if (path === '/api/health') {
        return wrapCors(async () => new Response(JSON.stringify({ status: 'ok' }), {
          headers: { 'Content-Type': 'application/json' },
        }), request, env);
      }

      return wrapCors(async () => new Response(JSON.stringify({ error: 'Not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      }), request, env);
    } catch (err) {
      console.error('Worker error:', err);
      return wrapCors(async () => new Response(JSON.stringify({ error: 'Internal server error' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }), request, env);
    }
  },
} satisfies ExportedHandler<Env>;
