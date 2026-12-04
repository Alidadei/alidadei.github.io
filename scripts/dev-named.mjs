// 多机通用的命名本地域名启动脚本：自动确保 portless HTTP 代理运行，并以 http://blog.localhost 启动 dev；
// 若 portless 代理无法启动（如 80 端口被占且未配置权限），自动回退到普通 npm run dev（动态端口）。
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const localBin = path.join(ROOT, 'node_modules', '.bin', process.platform === 'win32' ? 'portless.cmd' : 'portless');
const portlessCmd = fs.existsSync(localBin) ? `"${localBin}"` : 'portless';

function runSync(cmd) {
  return spawnSync(cmd, { cwd: ROOT, shell: true, encoding: 'utf8' });
}

let usePortless = false;
const doc = runSync(`${portlessCmd} doctor`);
if (/Proxy is responding/i.test(doc.stdout + doc.stderr)) {
  usePortless = true;
} else {
  const start = runSync(`${portlessCmd} proxy start --no-tls`);
  if (start.status === 0) usePortless = true;
  else console.warn('⚠ portless 代理未启动，回退到普通 npm run dev（动态端口）');
}

if (usePortless) runSync(`${portlessCmd} prune`);

const cmd = usePortless ? `${portlessCmd} blog --force npm run dev` : 'npm run dev';
const child = spawn(cmd, { cwd: ROOT, shell: true, stdio: 'inherit' });
child.once('exit', (code) => process.exit(code ?? 0));
