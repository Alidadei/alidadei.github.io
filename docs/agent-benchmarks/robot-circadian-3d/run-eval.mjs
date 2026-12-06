#!/usr/bin/env node
/**
 * Reusable agent benchmark runner for the 3D Robot Circadian Routine task.
 *
 * Usage:
 *   node docs/agent-benchmarks/robot-circadian-3d/run-eval.mjs setup <run-name>
 *   node docs/agent-benchmarks/robot-circadian-3d/run-eval.mjs grade <target-dir>
 *   node docs/agent-benchmarks/robot-circadian-3d/run-eval.mjs export-html <target-dir> [out-html]
 *   node docs/agent-benchmarks/robot-circadian-3d/run-eval.mjs cleanup <run-name>
 */

import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '../../..');
const SAFE_REPO_ARG = REPO_ROOT.replace(/\\/g, '/');

const BASELINE_COMMIT = '3cae859';
const BASELINE_THREE_BG_BYTES = 545013;
const MAX_THREE_BG_DELTA_BYTES = 15 * 1024; // 15 KB budget for zero-asset procedural code

function quoteArg(arg) {
  if (/[\s"&|<>^()]/.test(arg)) return `"${arg.replace(/"/g, '\\"')}"`;
  return arg;
}

function run(cmd, args, cwd = REPO_ROOT, inherit = false) {
  const res =
    process.platform === 'win32'
      ? spawnSync('cmd.exe', ['/d', '/s', '/c', [cmd, ...args.map(quoteArg)].join(' ')], {
          cwd,
          encoding: 'utf8',
          stdio: inherit ? 'inherit' : 'pipe',
        })
      : spawnSync(cmd, args, {
          cwd,
          encoding: 'utf8',
          stdio: inherit ? 'inherit' : 'pipe',
        });
  return {
    ok: res.status === 0,
    status: res.status ?? 1,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
  };
}

function worktreePathFor(runName) {
  if (!/^[a-zA-Z0-9._-]+$/.test(runName)) {
    throw new Error(`Invalid run-name "${runName}". Use only letters, digits, ".", "_", "-".`);
  }
  return resolve(REPO_ROOT, '..', `eval-robot-circadian-${runName}`);
}

function cmdSetup(runName) {
  if (!runName) {
    console.error('Missing <run-name>. Example: node run-eval.mjs setup claude-test');
    process.exit(1);
  }
  const wtDir = worktreePathFor(runName);
  if (existsSync(wtDir)) {
    console.error(`Target worktree already exists: ${wtDir}`);
    process.exit(1);
  }

  console.log(`Creating isolated worktree at baseline ${BASELINE_COMMIT}: ${wtDir}`);
  const addRes = run(
    'git',
    ['-c', `safe.directory=${SAFE_REPO_ARG}`, 'worktree', 'add', '--detach', wtDir, BASELINE_COMMIT],
    REPO_ROOT,
    true,
  );
  if (!addRes.ok) process.exit(addRes.status);

  const srcModules = join(REPO_ROOT, 'node_modules');
  const dstModules = join(wtDir, 'node_modules');
  if (existsSync(srcModules) && !existsSync(dstModules)) {
    symlinkSync(srcModules, dstModules, process.platform === 'win32' ? 'junction' : 'dir');
    console.log('Linked node_modules (junction/symlink) for zero-network offline builds.');
  }

  console.log('\nReady! Hand this workspace path to your candidate agent:');
  console.log(`  ${wtDir}`);
  console.log('Prompt source: docs/agent-benchmarks/robot-circadian-3d/BENCHMARK.md');
}

function cmdCleanup(runName) {
  if (!runName) {
    console.error('Missing <run-name>. Example: node run-eval.mjs cleanup claude-test');
    process.exit(1);
  }
  const wtDir = worktreePathFor(runName);
  if (!existsSync(wtDir)) {
    console.log(`Nothing to clean up (not found): ${wtDir}`);
    return;
  }

  // CRITICAL: Remove node_modules junction/symlink BEFORE git worktree remove
  // so the parent repo's node_modules is never touched.
  const wtModules = join(wtDir, 'node_modules');
  if (existsSync(wtModules)) {
    const st = lstatSync(wtModules);
    if (st.isSymbolicLink()) {
      unlinkSync(wtModules);
      console.log('Unlinked temporary node_modules junction/symlink safely.');
    }
  }

  const rmRes = run(
    'git',
    ['-c', `safe.directory=${SAFE_REPO_ARG}`, 'worktree', 'remove', '--force', wtDir],
    REPO_ROOT,
    true,
  );
  if (!rmRes.ok) process.exit(rmRes.status);
  console.log(`Removed worktree: ${wtDir}`);
}

function findRobotTests(testsDir) {
  if (!existsSync(testsDir)) return [];
  return readdirSync(testsDir)
    .filter((f) => /(robot|circadian|routine)/i.test(f) && /\.(test\.)?(mjs|js|ts)$/i.test(f))
    .map((f) => `tests/${f}`);
}

function checkZeroExternalAssets(targetDir) {
  const issues = [];
  const pkgPath = join(targetDir, 'package.json');
  const basePkgRes = run('git', ['-c', `safe.directory=${SAFE_REPO_ARG}`, 'show', `${BASELINE_COMMIT}:package.json`], REPO_ROOT);
  if (existsSync(pkgPath) && basePkgRes.ok) {
    const curPkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
    const basePkg = JSON.parse(basePkgRes.stdout);
    const curDeps = Object.keys({ ...curPkg.dependencies, ...curPkg.devDependencies }).sort();
    const baseDeps = Object.keys({ ...basePkg.dependencies, ...basePkg.devDependencies }).sort();
    const addedDeps = curDeps.filter((d) => !baseDeps.includes(d));
    if (addedDeps.length > 0) {
      issues.push(`Added npm dependencies: ${addedDeps.join(', ')}`);
    }
  }

  const bgPath = join(targetDir, 'src/3d/background.ts');
  if (existsSync(bgPath)) {
    const src = readFileSync(bgPath, 'utf8');
    if (/['"`]https?:\/\//i.test(src)) {
      issues.push('Found external http(s) URL inside src/3d/background.ts');
    }
    if (/['"`][^'"`\r\n]*\.(glb|gltf|fbx|obj)['"`]/i.test(src)) {
      issues.push('Referenced external 3D model file extension in src/3d/background.ts');
    }
  }
  return issues;
}

function cmdGrade(rawTargetDir) {
  const targetDir = resolve(rawTargetDir || '.');
  if (!existsSync(join(targetDir, 'package.json'))) {
    console.error(`Not a valid repository directory: ${targetDir}`);
    process.exit(1);
  }

  const checks = [];
  let score = 0;

  // 1. npm run build:3d (8 pts)
  const build3d = run('npm', ['run', 'build:3d'], targetDir);
  const threeBgPath = join(targetDir, 'public/three-bg.js');
  const threeBgBytes = existsSync(threeBgPath) ? statSync(threeBgPath).size : 0;
  const deltaBytes = threeBgBytes - BASELINE_THREE_BG_BYTES;
  checks.push({
    name: 'build:3d',
    points: build3d.ok ? 8 : 0,
    maxPoints: 8,
    pass: build3d.ok,
    detail: build3d.ok ? `public/three-bg.js = ${threeBgBytes} B (delta ${deltaBytes >= 0 ? '+' : ''}${deltaBytes} B)` : build3d.stderr.slice(0, 400),
  });
  if (build3d.ok) score += 8;

  // 2. Zero external assets & bundle budget (8 pts)
  const assetIssues = checkZeroExternalAssets(targetDir);
  const withinBudget = threeBgBytes > 0 && deltaBytes <= MAX_THREE_BG_DELTA_BYTES;
  const assetPass = assetIssues.length === 0 && withinBudget;
  if (!withinBudget) {
    assetIssues.push(`three-bg.js delta ${deltaBytes} B exceeds +${MAX_THREE_BG_DELTA_BYTES} B budget`);
  }
  checks.push({
    name: 'zero-external-assets & bundle-budget',
    points: assetPass ? 8 : 0,
    maxPoints: 8,
    pass: assetPass,
    detail: assetPass ? `OK (delta +${deltaBytes} B <= ${MAX_THREE_BG_DELTA_BYTES} B)` : assetIssues.join('; '),
  });
  if (assetPass) score += 8;

  // 3. Existing daylight-profile.test.mjs (6 pts)
  const daylightTest = run('node', ['--test', 'tests/daylight-profile.test.mjs'], targetDir);
  checks.push({
    name: 'daylight-profile.test.mjs',
    points: daylightTest.ok ? 6 : 0,
    maxPoints: 6,
    pass: daylightTest.ok,
    detail: daylightTest.ok ? 'Passed' : (daylightTest.stdout + daylightTest.stderr).slice(0, 400),
  });
  if (daylightTest.ok) score += 6;

  // 4. Candidate's robot unit test(s) (10 pts)
  const robotTestFiles = findRobotTests(join(targetDir, 'tests'));
  let robotTestOk = false;
  let robotDetail = 'No *robot* / *circadian* / *routine* test file found under tests/';
  if (robotTestFiles.length > 0) {
    const res = run('node', ['--test', ...robotTestFiles], targetDir);
    robotTestOk = res.ok;
    robotDetail = res.ok
      ? `Passed (${robotTestFiles.join(', ')})`
      : (res.stdout + res.stderr).slice(0, 500);
  }
  checks.push({
    name: 'robot-unit-tests',
    points: robotTestOk ? 10 : 0,
    maxPoints: 10,
    pass: robotTestOk,
    detail: robotDetail,
  });
  if (robotTestOk) score += 10;

  // 5. Full site build npm run build (8 pts)
  const fullBuild = run('npm', ['run', 'build'], targetDir);
  checks.push({
    name: 'full-site-build',
    points: fullBuild.ok ? 8 : 0,
    maxPoints: 8,
    pass: fullBuild.ok,
    detail: fullBuild.ok ? 'Passed (astro build + markdown + sw + site-guard)' : (fullBuild.stdout + fullBuild.stderr).slice(-500),
  });
  if (fullBuild.ok) score += 8;

  const report = {
    targetDir,
    baselineCommit: BASELINE_COMMIT,
    automatedScore: score,
    automatedMaxScore: 40,
    threeBgBytes,
    threeBgDeltaBytes: deltaBytes,
    checks,
  };

  console.log('\n=== Robot Circadian 3D — Automated Gate Report ===');
  for (const c of checks) {
    console.log(`[${c.pass ? 'PASS' : 'FAIL'}] ${c.name} (${c.points}/${c.maxPoints}): ${c.detail}`);
  }
  console.log(`\nAutomated Gate Total: ${score} / 40`);
  console.log('\nJSON Summary:');
  console.log(JSON.stringify(report, null, 2));

  if (score < 40) process.exitCode = 1;
}

async function cmdExportHtml(rawTargetDir, rawOutPath) {
  const targetDir = resolve(rawTargetDir || '.');
  const entryTs = join(targetDir, 'src/3d/background.ts');
  const shellPath = join(targetDir, 'public/3d-background.html');
  if (!existsSync(entryTs) || !existsSync(shellPath)) {
    console.error(`Missing src/3d/background.ts or public/3d-background.html in: ${targetDir}`);
    process.exit(1);
  }

  const runSlug = basename(targetDir).replace(/^eval-robot-circadian-/, '') || 'candidate';
  const outPath = resolve(
    rawOutPath || join(REPO_ROOT, 'record/agent-benchmarks/robot-circadian-3d/runs', runSlug, 'artifact-3d.html'),
  );
  mkdirSync(dirname(outPath), { recursive: true });

  const shellRaw = readFileSync(shellPath, 'utf8').replace(/\r\n/g, '\n');
  let shell = shellRaw
    .replace(/<link rel="stylesheet" href="https:\/\/cdn\.jsdelivr\.net\/[^"]+" \/>\n?/, '')
    .replace(/<!--[\s\S]*?-->\s*<script[^>]*src="\/three-bg\.js"[^>]*><\/script>/, '__INLINE_SCRIPT__');
  if (!shell.includes('__INLINE_SCRIPT__')) {
    shell = shell.replace(/<script[^>]*src="\/three-bg\.js"[^>]*><\/script>/, '__INLINE_SCRIPT__');
  }
  if (!shell.includes('__INLINE_SCRIPT__')) {
    console.error(`Could not locate /three-bg.js script tag in ${shellPath}`);
    process.exit(1);
  }

  const res = await build({
    entryPoints: [entryTs],
    bundle: true,
    format: 'iife',
    minify: true,
    write: false,
    platform: 'browser',
    target: ['es2020'],
    nodePaths: [join(REPO_ROOT, 'node_modules')],
  });
  const js = res.outputFiles[0].text.replace(/<\/script>/gi, '<\\/script>');
  const html = shell.replace('__INLINE_SCRIPT__', () => `<script>\n${js}\n</script>`);
  if (html.includes('__INLINE_SCRIPT__')) {
    console.error('Internal error: __INLINE_SCRIPT__ placeholder leaked into output HTML');
    process.exit(1);
  }

  writeFileSync(outPath, html, 'utf8');
  console.log(`Exported standalone 3D HTML: ${outPath} (${Buffer.byteLength(html, 'utf8')} B)`);
}

const [, , subcommand, arg, arg2] = process.argv;
if (subcommand === 'setup') cmdSetup(arg);
else if (subcommand === 'grade') cmdGrade(arg);
else if (subcommand === 'export-html') await cmdExportHtml(arg, arg2);
else if (subcommand === 'cleanup') cmdCleanup(arg);
else {
  console.log(`Usage:
  node docs/agent-benchmarks/robot-circadian-3d/run-eval.mjs setup <run-name>
  node docs/agent-benchmarks/robot-circadian-3d/run-eval.mjs grade <target-dir>
  node docs/agent-benchmarks/robot-circadian-3d/run-eval.mjs export-html <target-dir> [out-html]
  node docs/agent-benchmarks/robot-circadian-3d/run-eval.mjs cleanup <run-name>`);
  process.exit(subcommand ? 1 : 0);
}
