import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const workerBuild = await build({
  entryPoints: ['worker/src/index.ts'],
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  write: false,
  logLevel: 'silent',
});
const workerSource = Buffer.from(workerBuild.outputFiles[0].text).toString('base64');
const worker = (await import('data:text/javascript;base64,' + workerSource)).default;

function mockKV() {
  const store = new Map();
  return {
    put: async (key, value) => { store.set(key, value); },
    get: async (key) => store.get(key) ?? null,
    delete: async (key) => { store.delete(key); },
  };
}

function pwReq(password, ip = '1.2.3.4') {
  return new Request('https://worker.example/api/auth/password', {
    method: 'POST',
    headers: {
      Origin: 'https://alidadei.github.io',
      'Content-Type': 'application/json',
      'CF-Connecting-IP': ip,
    },
    body: JSON.stringify({ password }),
  });
}

test('缺少服务端密码或 PAT 时返回 503', async () => {
  const env = { ALLOWED_ORIGINS: 'https://alidadei.github.io', REPO_OWNER: 'Alidadei', SESSIONS: mockKV() };
  const res = await worker.fetch(pwReq('123'), env);
  assert.equal(res.status, 503);
});

test('任意格式密码(短/中文/空格/符号)均无限制可登录，并免查 GitHub', async () => {
  for (const pw of ['1', '密码 带空格!@#', 'a']) {
    const env = {
      ALLOWED_ORIGINS: 'https://alidadei.github.io',
      REPO_OWNER: 'Alidadei',
      ADMIN_PASSWORD: pw,
      GITHUB_PAT: 'pat_test_token',
      SESSIONS: mockKV(),
    };
    const res = await worker.fetch(pwReq(pw), env);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.ok(data.session);
    assert.equal(data.user.login, 'Alidadei');

    const userRes = await worker.fetch(new Request('https://worker.example/api/user', {
      headers: { Origin: 'https://alidadei.github.io', 'X-Session-Token': data.session },
    }), env);
    assert.equal(userRes.status, 200);
    const userData = await userRes.json();
    assert.equal(userData.authenticated, true);
    assert.equal(userData.user.login, 'Alidadei');
  }
});

test('错误密码返回 401，连续失败 8 次触发 429 限频', async () => {
  const env = {
    ALLOWED_ORIGINS: 'https://alidadei.github.io',
    REPO_OWNER: 'Alidadei',
    ADMIN_PASSWORD: 'secret',
    GITHUB_PAT: 'pat_test_token',
    SESSIONS: mockKV(),
  };
  for (let i = 0; i < 8; i++) {
    const r = await worker.fetch(pwReq('wrong', '9.9.9.9'), env);
    assert.equal(r.status, 401);
  }
  const blocked = await worker.fetch(pwReq('secret', '9.9.9.9'), env);
  assert.equal(blocked.status, 429);
});
