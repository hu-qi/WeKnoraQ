#!/usr/bin/env node
/**
 * bundleName / identifier 规则校验。
 *
 * 规则（OpenHarmony / 应用包名）：
 *   - 长度 7~128；
 *   - 只允许字母、数字、下划线，段之间用点分隔，必须字母开头；
 *   - 至少三段（a.b.c），每段以字母或数字结尾。
 *
 * 同时校验两处必须一致：
 *   - `src-tauri/tauri.conf.json` 的 `identifier`（桌面/移动端产物用）；
 *   - `harmony/AppScope/app.json5` 的 `app.bundleName`（HAP 用）。
 *
 * 不一致会导致「签名 profile 的 bundle-name 与 HAP 不符」，安装被拒。
 *
 * 用法：node scripts/check-bundle-name.mjs
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const MIN_LENGTH = 7;
const MAX_LENGTH = 128;
const SEGMENT = /^[A-Za-z0-9_]+$/;

function validate(value) {
  const problems = [];
  if (typeof value !== 'string' || value.length === 0) {
    return ['为空'];
  }
  if (value.length < MIN_LENGTH) problems.push(`长度 ${value.length} < ${MIN_LENGTH}`);
  if (value.length > MAX_LENGTH) problems.push(`长度 ${value.length} > ${MAX_LENGTH}`);
  if (!/^[A-Za-z]/.test(value)) problems.push('未以字母开头');
  if (!/^[A-Za-z0-9_.]+$/.test(value)) problems.push('含非法字符（只允许字母、数字、下划线与点）');

  const segments = value.split('.');
  if (segments.length < 3) problems.push(`只有 ${segments.length} 段，至少需要 3 段`);
  for (const segment of segments) {
    if (!SEGMENT.test(segment)) problems.push(`段「${segment}」非法（空段或含非法字符）`);
    if (!/[A-Za-z0-9]$/.test(segment)) problems.push(`段「${segment}」未以字母或数字结尾`);
  }
  return problems;
}

const tauriIdentifier = JSON.parse(
  readFileSync(join(ROOT, 'src-tauri/tauri.conf.json'), 'utf8'),
).identifier;

const harmonyApp = JSON.parse(readFileSync(join(ROOT, 'harmony/AppScope/app.json5'), 'utf8'));
const harmonyBundle = harmonyApp?.app?.bundleName;

const targets = [
  ['src-tauri/tauri.conf.json → identifier', tauriIdentifier],
  ['harmony/AppScope/app.json5 → app.bundleName', harmonyBundle],
];

let failed = 0;
for (const [label, value] of targets) {
  const problems = validate(value);
  if (problems.length === 0) {
    console.log(`  PASS  ${label} = ${value}`);
  } else {
    failed += 1;
    console.error(`  FAIL  ${label} = ${value}`);
    for (const problem of problems) console.error(`        · ${problem}`);
  }
}

if (tauriIdentifier !== harmonyBundle) {
  failed += 1;
  console.error(
    `  FAIL  两处 bundleName 不一致：tauri=${tauriIdentifier} harmony=${harmonyBundle}` +
      '（HAP 与签名 profile 必须同名，否则安装被拒）',
  );
}

if (failed > 0) {
  console.error(`\nbundleName 校验失败（${failed} 项）。`);
  process.exit(1);
}

console.log(`\nbundleName 校验通过：${tauriIdentifier}（${tauriIdentifier.split('.').length} 段、${tauriIdentifier.length} 字符）`);
