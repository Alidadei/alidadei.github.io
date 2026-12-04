// 仅开发模式生效的 Vite 中间件：在 /__write/ 提供 Vditor Typora 风格写作页，
// 读写 src/content/posts/ 下的真实 .md，支持粘贴截图保存到 public/images/posts/。
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STUDIO = path.join(ROOT, 'scripts', 'write-studio');
const POSTS = path.join(ROOT, 'src', 'content', 'posts');
const VDITOR = path.join(ROOT, 'node_modules', 'vditor');
const IMG_OUT = path.join(ROOT, 'public', 'images', 'posts');

let serveProc = null;
let serveUrl = '';
function ensureReviewServer() {
  if (serveProc && !serveProc.killed && serveUrl) return Promise.resolve(serveUrl);
  return new Promise((resolve, reject) => {
    const p = spawn('annotatable serve .review --port 0', { cwd: ROOT, shell: true });
    serveProc = p;
    let buf = '';
    const timer = setTimeout(() => reject(new Error('annotatable serve 启动超时')), 6000);
    const onData = (d) => {
      buf += d.toString('utf8');
      const m = buf.match(/https?:\/\/(?:localhost|127\.0\.0\.1):(\d+)/);
      if (m) {
        clearTimeout(timer);
        let url = m[0];
        const bin = path.join(ROOT, 'node_modules', '.bin', process.platform === 'win32' ? 'portless.cmd' : 'portless');
        const pl = fs.existsSync(bin) ? `"${bin}"` : 'portless';
        const al = spawnSync(`${pl} alias blog-review ${m[1]}`, { cwd: ROOT, shell: true, stdio: 'ignore' });
        if (al.status === 0) url = 'http://blog-review.localhost';
        serveUrl = url;
        resolve(serveUrl);
      }
    };
    p.stdout.on('data', onData);
    p.stderr.on('data', onData);
    p.once('exit', () => { serveProc = null; serveUrl = ''; });
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.gif': 'image/gif',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
  '.eot': 'application/vnd.ms-fontobject', '.json': 'application/json', '.map': 'application/json',
};

function slugify(s) {
  return s.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-').replace(/^-+|-+$/g, '');
}

function walkMd(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walkMd(p));
    else if (e.name.endsWith('.md')) out.push(p);
  }
  return out;
}

function resolvePost(lang, slug) {
  const dir = path.join(POSTS, lang === 'en' ? 'en' : 'zh');
  const clean = decodeURIComponent(String(slug || '')).replace(/^\/+|\/+$/g, '');
  if (!clean) return '';
  const all = walkMd(dir);
  const relSlug = (f) => path.relative(dir, f).replace(/\\/g, '/').replace(/\.md$/i, '');
  return all.find((f) => relSlug(f) === clean) ||
    all.find((f) => slugify(relSlug(f)) === clean) ||
    all.find((f) => path.basename(f, '.md').toLowerCase() === clean.toLowerCase()) || '';
}

function splitDoc(raw) {
  raw = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?/);
  return { fm: m ? m[1] : '', body: (m ? raw.slice(m[0].length) : raw).replace(/^\n+/, '') };
}

function parseMeta(fm) {
  const t = fm.match(/^title:\s*(.*)$/m);
  const title = t ? t[1].trim().replace(/^['"]|['"]$/g, '').replace(/''/g, "'") : '';
  const d = fm.match(/^draft:\s*(true|false)\s*$/m);
  const draft = d ? d[1] === 'true' : false;
  let tags = [];
  const inline = fm.match(/^tags:\s*\[([^\]]*)\]\s*$/m);
  if (inline) {
    tags = inline[1].split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
  } else {
    const block = fm.match(/^tags:\s*\n((?:[ \t]+-[ \t]+.*\n?)*)/m);
    if (block) tags = block[1].split('\n').map((l) => l.replace(/^\s*-\s*/, '').trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
  }
  return { title, draft, tags };
}

function updateFm(fm, { title, draft, tags }) {
  let next = fm;
  if (typeof title === 'string' && title) {
    const q = "'" + title.replace(/'/g, "''") + "'";
    next = /^title:/m.test(next) ? next.replace(/^title:.*$/m, () => 'title: ' + q) : `title: ${q}\n` + next;
  }
  if (typeof draft === 'boolean') {
    if (/^draft:/m.test(next)) next = next.replace(/^draft:.*$/m, () => `draft: ${draft}`);
    else if (draft) next = next.replace(/\n?$/, () => `\ndraft: true`);
  }
  if (Array.isArray(tags)) {
    const line = 'tags: [' + tags.map((s) => `'${s.replace(/'/g, "''")}'`).join(', ') + ']';
    if (/^tags:\s*\n(?:[ \t]+-[ \t]+.*\n?)*/m.test(next)) {
      next = next.replace(/^tags:\s*\n(?:[ \t]+-[ \t]+.*\n?)*/m, () => line + '\n');
    } else if (/^tags:.*$/m.test(next)) {
      next = next.replace(/^tags:.*$/m, () => line);
    } else {
      next = next.replace(/\n?$/, () => '\n' + line);
    }
  }
  return next.replace(/\n+$/, '');
}

function studioHtml() {
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>写作模式</title><link rel="icon" href="/favicon.png">
<link rel="stylesheet" href="/__write/vditor/dist/index.css">
<link rel="stylesheet" href="/__write/write.css">
</head><body>
<div id="topbar">
  <a id="back-link" class="btn" href="/zh/blog/">← 返回文章页</a>
  <button id="open-review">💬 批注叫 Agent 改</button>
  <span id="filepill"></span>
  <button id="sec-undo" disabled>↶ 撤回结构调整</button>
  <button id="showraw">查看底层 Markdown</button>
  <span id="status">加载中…</span>
</div>
<div id="newbox">
  <h2>新建博客文章（草稿）</h2>
  <label>文件名（英文 slug，如 <code>my-new-note</code>）</label>
  <input id="new-slug" placeholder="例如 agent-workflow-notes">
  <label>文章标题</label>
  <input id="new-title" placeholder="例如 我的新笔记">
  <div class="acts"><button id="new-go">创建并开始写作</button><span id="new-err" class="err"></span></div>
</div>
<div id="layout">
  <main id="main">
    <h1 id="title" contenteditable="true" spellcheck="false"></h1>
    <div class="article-title-line"></div>
    <div id="meta">
      <label class="chk"><input id="draft-chk" type="checkbox"><span>草稿（不上线）</span></label>
      <label>标签：<input id="tags-in" placeholder="逗号分隔，如 LLM, Agent"></label>
    </div>
    <div id="vditor"></div>
  </main>
  <aside id="toc"><h3>目录 <small>悬停 ↑↓ 或拖动 = 整节移动</small></h3><nav id="toc-nav"></nav></aside>
</div>
<div id="raw"><div class="h"><b>底层 Markdown（实时同步）</b><button onclick="document.getElementById('raw').style.display='none'">关闭</button></div><pre id="rawtext"></pre></div>
<script src="/__write/vditor/dist/index.min.js"></script>
<script src="/__write/write-app.js"></script>
</body></html>`;
}

function readBuf(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

export default function writeStudioPlugin() {
  return {
    name: 'blog-write-studio',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url || !req.url.startsWith('/__write')) return next();
        try {
          const url = new URL(req.url, 'http://localhost');
          const p = url.pathname;

          if (req.method === 'GET' && (p === '/__write' || p === '/__write/')) {
            res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
            return res.end(studioHtml());
          }
          if (req.method === 'GET' && (p === '/__write/write.css' || p === '/__write/write-app.js')) {
            const f = path.join(STUDIO, path.basename(p));
            res.writeHead(200, { 'Content-Type': MIME[path.extname(f)], 'Cache-Control': 'no-store' });
            return res.end(fs.readFileSync(f));
          }
          if (req.method === 'GET' && p.startsWith('/__write/vditor/')) {
            const vf = path.resolve(VDITOR, decodeURIComponent(p.slice('/__write/vditor/'.length)));
            if (vf.startsWith(VDITOR) && fs.existsSync(vf) && fs.statSync(vf).isFile()) {
              res.writeHead(200, { 'Content-Type': MIME[path.extname(vf)] || 'application/octet-stream' });
              return fs.createReadStream(vf).pipe(res);
            }
          }
          if (req.method === 'GET' && p === '/__write/api/post') {
            const fp = resolvePost(url.searchParams.get('lang'), url.searchParams.get('slug'));
            if (!fp) return json(res, 404, { ok: false, error: '找不到对应文章' });
            const { fm, body } = splitDoc(fs.readFileSync(fp, 'utf8'));
            const meta = parseMeta(fm);
            return json(res, 200, {
              ok: true,
              relPath: path.relative(ROOT, fp).replace(/\\/g, '/'),
              ...meta,
              body: body.replace(/(?:\.\.\/)+public\/images\//g, '/images/'),
            });
          }
          if (req.method === 'GET' && p === '/__write/api/raw') {
            const fp = resolvePost(url.searchParams.get('lang'), url.searchParams.get('slug'));
            if (!fp) { res.writeHead(404); return res.end('not found'); }
            res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
            return res.end(fs.readFileSync(fp, 'utf8'));
          }
          if (req.method === 'POST' && p === '/__write/api/save') {
            const { lang, slug, title, draft, tags, body } = JSON.parse((await readBuf(req)).toString('utf8'));
            const fp = resolvePost(lang, slug);
            if (!fp) return json(res, 404, { ok: false, error: '找不到对应文章' });
            const { fm } = splitDoc(fs.readFileSync(fp, 'utf8'));
            const nextFm = updateFm(fm, { title, draft, tags });
            fs.writeFileSync(fp, `---\n${nextFm}\n---\n\n${String(body || '').replace(/\s+$/, '')}\n`, 'utf8');
            return json(res, 200, { ok: true, relPath: path.relative(ROOT, fp).replace(/\\/g, '/') });
          }
          if (req.method === 'POST' && p === '/__write/api/new') {
            const { lang, slug, title } = JSON.parse((await readBuf(req)).toString('utf8'));
            const safe = slugify(String(slug || ''));
            if (!safe) return json(res, 400, { ok: false, error: '文件名不合法' });
            const l = lang === 'en' ? 'en' : 'zh';
            const fp = path.join(POSTS, l, safe + '.md');
            if (fs.existsSync(fp)) return json(res, 409, { ok: false, error: '同名文章已存在' });
            fs.mkdirSync(path.dirname(fp), { recursive: true });
            const today = new Date().toISOString().slice(0, 10);
            const qTitle = "'" + String(title || safe).replace(/'/g, "''") + "'";
            fs.writeFileSync(fp, `---\ntitle: ${qTitle}\ndate: ${today}\ntags: []\ncategories: ['note']\ndraft: true\nlang: ${l}\n---\n\n`, 'utf8');
            return json(res, 200, { ok: true, slug: safe });
          }
          if (req.method === 'POST' && p === '/__write/api/review') {
            const { lang, slug } = JSON.parse((await readBuf(req)).toString('utf8'));
            const fp = resolvePost(lang, slug);
            if (!fp) return json(res, 404, { ok: false, error: '找不到对应文章' });
            const l = lang === 'en' ? 'en' : 'zh';
            const cleanSlug = slugify(path.basename(fp, '.md'));
            const r = spawnSync(`node scripts/review-post.mjs "${path.relative(ROOT, fp)}" --lang ${l}`, {
              cwd: ROOT, shell: true, encoding: 'utf8',
            });
            if (r.status !== 0) {
              return json(res, r.status === 3 ? 409 : 500, { ok: false, error: (r.stderr || r.stdout || 'review 失败').slice(-400) });
            }
            const base = await ensureReviewServer();
            const htmlFile = fs.existsSync(path.join(ROOT, '.review', cleanSlug + '.html'))
              ? cleanSlug + '.html'
              : (fs.readdirSync(path.join(ROOT, '.review')).find((f) => f.endsWith('.html') && !f.startsWith('.')) || cleanSlug + '.html');
            return json(res, 200, { ok: true, url: `${base}/${htmlFile}`, reviewFile: `.review/${htmlFile}` });
          }
          if (req.method === 'POST' && p === '/__write/api/upload') {
            const buf = await readBuf(req);
            const webReq = new Request('http://localhost/__write/api/upload', { method: 'POST', headers: req.headers, body: buf });
            const form = await webReq.formData();
            fs.mkdirSync(IMG_OUT, { recursive: true });
            const succMap = {}, errFiles = [];
            for (const [, val] of form.entries()) {
              if (typeof val === 'string') continue;
              const ext = (path.extname(val.name || '') || '.png').toLowerCase();
              const outName = `pasted-${Date.now()}-${Math.random().toString(36).slice(2, 6)}${ext}`;
              fs.writeFileSync(path.join(IMG_OUT, outName), Buffer.from(await val.arrayBuffer()));
              succMap[val.name || outName] = `/images/posts/${outName}`;
            }
            return json(res, 200, { msg: '', code: 0, data: { errFiles, succMap } });
          }
          res.writeHead(404); res.end('not found');
        } catch (e) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end(String(e.stack || e));
        }
      });
    },
  };
}
