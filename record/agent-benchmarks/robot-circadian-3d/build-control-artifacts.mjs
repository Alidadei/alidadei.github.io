#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '../../..');
const SAFE_REPO = REPO_ROOT.replace(/\\/g, '/');
const OUT_DIR = join(__dirname, 'artifacts');

function mustReplace(src, target, replacement, label) {
  if (!src.includes(target)) {
    throw new Error(`Pattern not found for [${label}]: ${target.slice(0, 80)}`);
  }
  return src.replace(target, replacement);
}

function mustReplaceAll(src, target, replacement, label) {
  if (!src.includes(target)) {
    throw new Error(`Pattern not found for [${label}]: ${target.slice(0, 80)}`);
  }
  return src.split(target).join(replacement);
}

function normalizeEol(s) {
  return s.replace(/\r\n/g, '\n');
}

const htmlShellRaw = normalizeEol(readFileSync(join(REPO_ROOT, 'public/3d-background.html'), 'utf8'));
const htmlShell = htmlShellRaw
  .replace(/<link rel="stylesheet" href="https:\/\/cdn\.jsdelivr\.net\/[^"]+" \/>\n?/, '')
  .replace(/<!-- 3D 逻辑已迁移[\s\S]*?<script type="module" src="\/three-bg\.js"><\/script>/, '__INLINE_SCRIPT__');

if (!htmlShell.includes('__INLINE_SCRIPT__')) {
  throw new Error('Failed to prepare offline HTML shell from public/3d-background.html');
}

async function bundleTsToHtml(tsCode, outName, titleLabel) {
  const tmpPath = join(REPO_ROOT, 'src/3d', `.tmp-${outName.replace(/[^a-z0-9]/gi, '_')}.ts`);
  writeFileSync(tmpPath, tsCode, 'utf8');
  try {
    const res = await build({
      entryPoints: [tmpPath],
      bundle: true,
      format: 'iife',
      minify: true,
      write: false,
      platform: 'browser',
      target: ['es2020'],
    });
    const js = res.outputFiles[0].text.replace(/<\/script>/gi, '<\\/script>');
    let html = htmlShell.replace(/<title>[^<]*<\/title>/, () => `<title>${titleLabel}</title>`);
    html = html.replace('__INLINE_SCRIPT__', () => `<script>\n${js}\n</script>`);
    if (html.includes('__INLINE_SCRIPT__')) {
      throw new Error(`Placeholder leaked into ${outName}`);
    }
    const outPath = join(OUT_DIR, outName);
    writeFileSync(outPath, html, 'utf8');
    return Buffer.byteLength(html, 'utf8');
  } finally {
    try { unlinkSync(tmpPath); } catch {}
  }
}

mkdirSync(OUT_DIR, { recursive: true });

// 0. Baseline 3cae859
const gitBase = spawnSync(
  'git',
  ['-c', `safe.directory=${SAFE_REPO}`, 'show', '3cae859:src/3d/background.ts'],
  { cwd: REPO_ROOT, encoding: 'utf8' },
);
if (gitBase.status !== 0 || !gitBase.stdout) {
  throw new Error(`Failed to read 3cae859:src/3d/background.ts: ${gitBase.stderr}`);
}
const srcRound0 = normalizeEol(gitBase.stdout);

const srcCurrent = normalizeEol(readFileSync(join(REPO_ROOT, 'src/3d/background.ts'), 'utf8'));
const routineCurrent = normalizeEol(readFileSync(join(REPO_ROOT, 'src/3d/robot-routine.ts'), 'utf8'));

// Round 5: preview HUD enabled by default unless ?robot-preview=0
const srcRound5 = mustReplace(
  srcCurrent,
  "if (new URLSearchParams(window.location.search).get('robot-preview') === '1' && container)",
  "if (new URLSearchParams(window.location.search).get('robot-preview') !== '0' && container)",
  'R5 preview default-on',
);

// Round 4–1 historical snapshots: keep frozen historical files if already generated cleanly
const rebuildHistory =
  process.argv.includes('--all') ||
  !existsSync(join(OUT_DIR, 'round1-initial-circadian.html')) ||
  !existsSync(join(OUT_DIR, 'round3-nocut-open-eyes.html')) ||
  !existsSync(join(OUT_DIR, 'round4-closed-eyes.html'));

const specs = [
  ['round0-baseline-3cae859.html', srcRound0, 'R0 基线 (3cae859) — TOI-700 d'],
  ['round5-final-hud.html', srcRound5, 'R5 终版+五态预览总览 — TOI-700 d'],
];

if (!rebuildHistory) {
  for (const [name, code, title] of specs) {
    const bytes = await bundleTsToHtml(code, name, title);
    console.log(`Built ${name} (${bytes} B)`);
  }
  console.log('Kept frozen R1/R3/R4 historical 3D HTML artifacts.');
  process.exit(0);
}

// Round 4: closed eyes fix, without preview HUD
const hudMarker = '// === Opt-in Preview HUD (?robot-preview=1) ===';
const hudIdx = srcCurrent.indexOf(hudMarker);
if (hudIdx < 0) throw new Error('Could not locate preview HUD marker');
const srcRound4 = srcCurrent.slice(0, hudIdx);

// Round 3: zero-clipping & night sky sync, with original scale.z=0.6 & pupils always visible
let srcRound3 = srcRound4;
srcRound3 = mustReplaceAll(srcRound3, 'upPivot.scale.set(1, 1, 0.78);', 'upPivot.scale.set(1, 1, 0.6);', 'R3 upPivot scale');
srcRound3 = mustReplaceAll(srcRound3, 'loPivot.scale.set(1, 1, 0.78);', 'loPivot.scale.set(1, 1, 0.6);', 'R3 loPivot scale');
srcRound3 = mustReplace(
  srcRound3,
  `  for (const e of eyeMeshes) e.visible = !eyesClosed;\n  for (const p of pupilMeshes) p.visible = !eyesClosed;\n  for (const l of closedEyeLines) l.visible = eyesClosed;`,
  '',
  'R3 remove shut-eye toggle',
);

// Round 1-2: initial circadian schedule + clipping poses + daytime sky + Zzz at robot origin
let routineRound1 = mustReplace(routineCurrent, 'if (hour >= 22.0 || hour < 5.25)', 'if (hour >= 22.5 || hour < 6.0)', 'R1 sleep boundary');
routineRound1 = mustReplace(routineRound1, 'if (hour >= 5.25 && hour < 6.75)', 'if (hour >= 6.0 && hour < 7.0)', 'R1 stretch boundary');
const tmpRoutineR1Path = join(REPO_ROOT, 'src/3d/.tmp-routine-r1.ts');
writeFileSync(tmpRoutineR1Path, routineRound1, 'utf8');

try {
  let srcRound1 = srcRound3;
  srcRound1 = mustReplace(srcRound1, "} from './robot-routine';", "} from './.tmp-routine-r1';", 'R1 routine import');
  srcRound1 = mustReplace(
    srcRound1,
    'const h = getEffectiveHour(new Date(), robotOverride);',
    'const h = new Date().getHours() + new Date().getMinutes() / 60;',
    'R1 unsynced sun altitude',
  );
  srcRound1 = mustReplace(
    srcRound1,
    'book.position.set(0, -3.2, 15.0); book.rotation.set(-1.15, 0, 0.04);',
    'book.position.set(0, -7, 9); book.rotation.x = -1.25; book.rotation.z = 0.05;',
    'R1 init lap book',
  );
  srcRound1 = mustReplace(
    srcRound1,
    'const BOOK_GROUND_POS = { x: BOOK_GROUND_X, y: getPlanetSurfaceY(BOOK_GROUND_X, BOOK_GROUND_Z) + 2.0, z: BOOK_GROUND_Z };',
    'const BOOK_GROUND_POS = { x: 47, y: getPlanetSurfaceY(47, 17) + 1.5, z: 17 };',
    'R1 ground book pos',
  );
  srcRound1 = mustReplace(
    srcRound1,
    `    book.position.set(0, -3.2, 15.0);\n    book.rotation.set(-1.15, 0, 0.04);`,
    `    book.position.set(0, -7, 9);\n    book.rotation.set(-1.25, 0, 0.05);`,
    'R1 reparent lap book',
  );
  srcRound1 = mustReplace(
    srcRound1,
    `  } else if (state === 'sleep') {\n    targetPosX = SLEEP_POS_X;\n    targetPosY = getPlanetSurfaceY(SLEEP_POS_X, SLEEP_POS_Z) + 11.5 + Math.sin(t * 0.7) * 0.4;\n    targetPosZ = SLEEP_POS_Z;\n    targetRotX = -1.42;\n    targetRotY = SLEEP_YAW;\n    targetRotZ = 0.08;\n    targetHeadRotZ = 0.12;\n    eyesClosed = true;\n  }\n\n  if (state === 'read' || state === 'nap') {\n    const armX = state === 'nap' ? -0.85 : -1.05;\n    const armZSpread = state === 'nap' ? 0.05 : 0.12;\n    for (const a of armPivots) {\n      a.group.rotation.x += (armX - a.group.rotation.x) * 0.1;\n      a.group.rotation.z += (-a.side * armZSpread - a.group.rotation.z) * 0.1;\n    }\n    for (const l of legPivots) {\n      l.group.rotation.x += (-Math.PI / 2 - l.group.rotation.x) * 0.1;\n    }\n  } else if (state === 'sleep') {\n    for (const a of armPivots) {\n      a.group.rotation.x += (-0.1 - a.group.rotation.x) * 0.08;\n      a.group.rotation.z += (a.side * 0.28 - a.group.rotation.z) * 0.08;\n    }\n    for (const l of legPivots) {\n      l.group.rotation.x += (-0.15 - l.group.rotation.x) * 0.08;\n    }\n  }`,
    `  } else if (state === 'sleep') {\n    targetPosX = 38;\n    targetPosY = getPlanetSurfaceY(38, 15) + 9 + Math.sin(t * 0.7) * 0.4;\n    targetPosZ = 15;\n    targetRotX = -1.35;\n    targetRotY = 1.1;\n    targetRotZ = 0.25;\n    targetHeadRotZ = 0.15;\n    eyesClosed = true;\n  }\n\n  if (state === 'read' || state === 'nap') {\n    const armX = state === 'nap' ? -0.45 : -0.95;\n    for (const a of armPivots) {\n      a.group.rotation.x += (armX - a.group.rotation.x) * 0.1;\n      a.group.rotation.z += (-a.side * 0.25 - a.group.rotation.z) * 0.1;\n    }\n    for (const l of legPivots) {\n      l.group.rotation.x += (-Math.PI / 2 - l.group.rotation.x) * 0.1;\n    }\n  } else if (state === 'sleep') {\n    for (const a of armPivots) {\n      a.group.rotation.x += (-0.25 - a.group.rotation.x) * 0.08;\n      a.group.rotation.z += (a.side * 0.18 - a.group.rotation.z) * 0.08;\n    }\n    for (const l of legPivots) {\n      l.group.rotation.x += (-0.2 - l.group.rotation.x) * 0.08;\n    }\n  }`,
    'R1 sleep & arms pose',
  );
  srcRound1 = mustReplace(
    srcRound1,
    `    headGroup.getWorldPosition(headWorldPos);\n    zzzGroup.position.set(headWorldPos.x, headWorldPos.y + (isNap ? 14 : 15), headWorldPos.z);`,
    `    zzzGroup.position.set(robot.position.x, robot.position.y + (isNap ? 26 : 16), robot.position.z);`,
    'R1 Zzz position',
  );

  const specs = [
    ['round0-baseline-3cae859.html', srcRound0, 'R0 基线 (3cae859) — TOI-700 d'],
    ['round1-initial-circadian.html', srcRound1, 'R1-R2 初版作息 (穿模/昼夜未联动) — TOI-700 d'],
    ['round3-nocut-open-eyes.html', srcRound3, 'R3 防穿模+夜空 (瞳孔穿透眼皮) — TOI-700 d'],
    ['round4-closed-eyes.html', srcRound4, 'R4 闭眼修复版 — TOI-700 d'],
    ['round5-final-hud.html', srcRound5, 'R5 终版+五态预览总览 — TOI-700 d'],
  ];

  for (const [name, code, title] of specs) {
    const bytes = await bundleTsToHtml(code, name, title);
    console.log(`Built ${name} (${bytes} B)`);
  }
} finally {
  try { unlinkSync(tmpRoutineR1Path); } catch {}
}
