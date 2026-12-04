// 博客批注审稿：用 Astro 真实构建的文章页（保留 100% 博客样式）+ annotatable 批注层。
// 用法: npm run review -- [slug 或 .md 路径] [--lang zh|en] [--no-build]
// 首次: annotatable inject；再次: annotatable regen --go（保留批注历史）+ anchors 审计。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const REVIEW = path.join(ROOT, '.review');
const POSTS = path.join(ROOT, 'src', 'content', 'posts');

const args = process.argv.slice(2);
let lang = 'zh';
let noBuild = false;
let target = '';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--lang') lang = args[++i];
  else if (args[i] === '--no-build') noBuild = true;
  else if (!target) target = args[i];
}

function die(msg, code = 1) {
  console.error('✗ ' + msg);
  process.exit(code);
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

// ── 解析目标文章 ──
let mdPath = '';
if (!target) {
  const files = walkMd(path.join(POSTS, lang)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  if (!files.length) die(`src/content/posts/${lang}/ 下没有文章`);
  mdPath = files[0];
  console.log('ℹ 未指定文章，自动选最近修改的: ' + path.relative(ROOT, mdPath));
} else {
  const norm = target.replace(/\\/g, '/');
  const m = norm.match(/posts\/(zh|en)\//);
  if (m) lang = m[1];
  const base = path.basename(norm).replace(/\.md$/i, '');
  const all = walkMd(path.join(POSTS, lang));
  mdPath = all.find((f) => path.basename(f, '.md') === base) ||
    all.find((f) => path.basename(f, '.md').toLowerCase() === base.toLowerCase()) || '';
  if (!mdPath) die(`找不到文章 "${target}"（lang=${lang}）`);
}
const mdBase = path.basename(mdPath, '.md');

// ── 构建 ──
if (!noBuild) {
  console.log('→ astro build（含草稿）…');
  const r = spawnSync('npx astro build', { cwd: ROOT, shell: true, stdio: 'inherit', env: { ...process.env, INCLUDE_DRAFTS: '1' } });
  if (r.status !== 0) die('astro build 失败', r.status || 1);
}

// ── 找到构建产物 ──
const blogDir = path.join(DIST, lang, 'blog');
if (!fs.existsSync(blogDir)) die('dist 中没有 ' + path.relative(ROOT, blogDir) + '，请去掉 --no-build 重试');
const slugify = (s) => s.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-').replace(/^-+|-+$/g, '');
const dirs = fs.readdirSync(blogDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const slug = dirs.find((d) => d === mdBase) ||
  dirs.find((d) => d === slugify(mdBase)) ||
  dirs.find((d) => d.toLowerCase() === mdBase.toLowerCase());
if (!slug) die(`dist/${lang}/blog/ 中找不到 "${mdBase}" 对应页面`);
const srcHtml = path.join(blogDir, slug, 'index.html');
if (!fs.existsSync(srcHtml)) die('缺少 ' + srcHtml);

// ── 暂存 .review/ ──
fs.mkdirSync(REVIEW, { recursive: true });
function linkDir(name) {
  const t = path.join(DIST, name);
  const l = path.join(REVIEW, name);
  if (!fs.existsSync(t)) return;
  try {
    const st = fs.lstatSync(l);
    if (st.isSymbolicLink() && path.resolve(path.dirname(l), fs.readlinkSync(l)) === t) return;
    fs.rmSync(l, { recursive: true, force: true });
  } catch {}
  try {
    fs.symlinkSync(t, l, 'junction');
  } catch {
    fs.cpSync(t, l, { recursive: true });
  }
}
linkDir('_astro');
linkDir('images');
for (const f of ['favicon.png', 'favicon.svg', 'feather.png']) {
  if (fs.existsSync(path.join(DIST, f))) fs.copyFileSync(path.join(DIST, f), path.join(REVIEW, f));
}

let html = fs.readFileSync(srcHtml, 'utf8');
html = html.replace(/<script type="module">[^<]*serviceWorker[^<]*register\([^<]*<\/script>/g, '');

const live = path.join(REVIEW, slug + '.html');
const bp = path.join(REVIEW, '.blueprint-' + slug + '.html');
function run(cmd) {
  return spawnSync(cmd, { cwd: ROOT, shell: true, stdio: 'inherit' });
}
const rel = (p) => path.relative(ROOT, p).replace(/\\/g, '/');

if (!fs.existsSync(live)) {
  fs.writeFileSync(live, html);
  const r = run(`annotatable inject "${rel(live)}"`);
  if (r.status !== 0) die('annotatable inject 失败', r.status || 1);
} else {
  fs.writeFileSync(bp, html);
  const r = run(`annotatable regen "${rel(live)}" "${rel(bp)}" --go`);
  if (r.status === 3) {
    console.error('⏸ 用户正在浏览器里编辑/批注，稍后再试（退出码 3）。');
    process.exit(3);
  }
  if (r.status !== 0) die('annotatable regen 失败', r.status || 1);
  fs.rmSync(bp, { force: true });
  run(`annotatable anchors "${rel(live)}"`);
}

console.log('\n✓ 审稿页就绪');
console.log('  源文件: ' + rel(mdPath));
console.log('  审稿页: ' + rel(live));
console.log('  启动:   annotatable serve .review --port 0  → 打开 /' + slug + '.html');
