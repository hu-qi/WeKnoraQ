#!/usr/bin/env node
/**
 * 把鸿蒙 rawfile 里的前端产物内联进 index.html。
 *
 * 为什么必须内联：ArkWeb 用 `resource://rawfile/` 加载本地页面，页面 origin 是 null，
 * `<script type="module">` 与 `<link rel="stylesheet">` 的外部资源会触发 CORS 检查并被拦：
 *   Access to script at 'resource://rawfile/assets/xxx.js' from origin 'null' blocked by CORS
 * 结果就是白屏。内联后的 module script 与 style 不发起跨源请求，可正常执行。
 *
 * 前提：mobile/vite.config.ts 已设 `inlineDynamicImports: true`（单 chunk，无动态 import）。
 *
 * 用法：node scripts/inline-rawfile.mjs [rawfile 目录]
 */

import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAWFILE = resolve(process.argv[2] ?? join(ROOT, 'harmony/entry/src/main/resources/rawfile'));
const INDEX = join(RAWFILE, 'index.html');

if (!existsSync(INDEX)) {
  console.error(`找不到 ${INDEX}`);
  process.exit(1);
}

const escapeInline = (code) => code.replace(/<\/script>/gi, '<\\/script>');

let html = readFileSync(INDEX, 'utf8');
let inlinedScripts = 0;
let inlinedStyles = 0;

// 1. 内联 <script type="module" crossorigin src="..."></script>
html = html.replace(
  /<script\b([^>]*?)\bsrc="([^"]+)"([^>]*)>\s*<\/script>/gi,
  (match, before, src, after) => {
    const attrs = `${before} ${after}`;
    if (!/\btype="module"/i.test(attrs)) return match; // 只处理 module 脚本（classic 脚本在 rawfile 下可用）
    const file = join(RAWFILE, src.replace(/^\.?\//, ''));
    if (!existsSync(file)) {
      console.warn(`跳过（文件不存在）：${src}`);
      return match;
    }
    inlinedScripts += 1;
    const code = escapeInline(readFileSync(file, 'utf8'));
    return `<script type="module">\n${code}\n</script>`;
  },
);

// 2. 内联 <link rel="stylesheet" href="...">
html = html.replace(/<link\b([^>]*?)rel="stylesheet"([^>]*?)href="([^"]+)"([^>]*?)\/?>/gi, (match, a, b, href, c) => {
  const file = join(RAWFILE, href.replace(/^\.?\//, ''));
  if (!existsSync(file)) {
    console.warn(`跳过（文件不存在）：${href}`);
    return match;
  }
  inlinedStyles += 1;
  const css = readFileSync(file, 'utf8').replace(/<\/style>/gi, '<\\/style>');
  return `<style>\n${css}\n</style>`;
});

// 3. 兜底：href 在 rel 之前的写法
html = html.replace(/<link\b([^>]*?)href="([^"]+)"([^>]*?)rel="stylesheet"([^>]*?)\/?>/gi, (match, a, href, b, c) => {
  const file = join(RAWFILE, href.replace(/^\.?\//, ''));
  if (!existsSync(file)) return match;
  inlinedStyles += 1;
  const css = readFileSync(file, 'utf8').replace(/<\/style>/gi, '<\\/style>');
  return `<style>\n${css}\n</style>`;
});

// 4. 保险：去掉残留的 crossorigin（rawfile 下无意义，且会触发 CORS）
html = html.replace(/\s+crossorigin(?:="[^"]*")?/gi, '');

writeFileSync(INDEX, html);

const remaining = [...html.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map((m) => m[1]);
const missing = remaining.filter((p) => !existsSync(join(RAWFILE, p.replace(/^\.?\//, ''))));

console.log(`内联完成：script ${inlinedScripts} 个、style ${inlinedStyles} 个`);
console.log(`index.html 体积：${(statSync(INDEX).size / 1024).toFixed(0)} KB`);
if (remaining.length > 0) {
  console.log(`仍有 ${remaining.length} 个本地引用：${remaining.slice(0, 5).join(', ')}${remaining.length > 5 ? ' …' : ''}`);
  if (missing.length > 0) {
    console.error(`其中缺失：${missing.join(', ')}`);
    process.exit(1);
  }
}
