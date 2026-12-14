#!/usr/bin/env node
/**
 * 真实实例接口核对工具。
 *
 * 用法：
 *   node scripts/probe-endpoints.mjs --base-url https://weknora.example.com --token "$TOKEN"
 *   node scripts/probe-endpoints.mjs --base-url ... --token ... --md docs/upstream-compat.md
 *
 * 逻辑：
 * 1. 从 packages/api-client/src/endpoints.ts 解析路径常量（保持单一来源，不复制一份路径表）；
 * 2. 对每条路径发一次请求（带 Bearer），记录 status；
 * 3. 输出 Markdown 表格：404 表示路径不存在（需要改常量），401/403 表示鉴权问题，
 *    2xx/400/405 表示路径存在（400/405 常常是「GET 了只接受 POST 的路径」，属正常）。
 *
 * 注意：本脚本只做只读探测（除 /chat 相关是 POST 但空 body，服务端应返回 400 而非副作用）。
 */

import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENDPOINTS_FILE = path.join(ROOT, 'packages/api-client/src/endpoints.ts');

function parseArgs(argv) {
  const args = { baseUrl: '', token: '', md: '', timeout: 8000 };
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    const value = argv[index + 1];
    if (key === '--base-url') args.baseUrl = value ?? '';
    if (key === '--token') args.token = value ?? '';
    if (key === '--md') args.md = value ?? '';
    if (key === '--timeout') args.timeout = Number(value ?? 8000);
  }
  return args;
}

/** 从 endpoints.ts 解析 { name, path, method } 列表。 */
async function loadEndpoints() {
  const source = await readFile(ENDPOINTS_FILE, 'utf8');
  const entries = new Map();

  // 形如 health: '/api/v1/health',
  for (const match of source.matchAll(/^\s{2}(\w+):\s*'([^']+)',?$/gm)) {
    entries.set(match[1], { name: match[1], path: match[2], hasParam: false });
  }
  // 形如 knowledgeBase: (id: string) => `/api/v1/knowledge-bases/${encodeURIComponent(id)}`,
  for (const match of source.matchAll(
    /^\s{2}(\w+):\s*\((\w+):\s*string\)\s*=>\s*`([^`]+)`,?$/gm,
  )) {
    entries.set(match[1], {
      name: match[1],
      path: match[3].replace(/\$\{encodeURIComponent\(\w+\)\}/g, 'probe-id'),
      hasParam: true,
    });
  }

  const POST_ONLY = new Set(['login', 'chat', 'chatStream', 'importUrl', 'documents']);
  return [...entries.values()].map((entry) => ({
    ...entry,
    method: POST_ONLY.has(entry.name) ? 'POST' : 'GET',
  }));
}

function classify(status) {
  if (status === 404) return '❌ 路径不存在（需修正常量）';
  if (status === 401 || status === 403) return '🔑 鉴权失败';
  if (status === 405) return '⚠️ 方法不匹配';
  if (status >= 200 && status < 300) return '✅ 存在';
  if (status === 400 || status === 422) return '✅ 存在（参数校验拒绝，符合预期）';
  if (status >= 500) return '💥 服务端错误';
  return `⚠️ ${status}`;
}

async function probeOne(baseUrl, token, endpoint, timeout) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  const url = `${baseUrl.replace(/\/+$/, '')}${endpoint.path}`;

  try {
    const response = await fetch(url, {
      method: endpoint.method,
      headers: {
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(endpoint.method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(endpoint.method === 'POST' ? { body: '{}' } : {}),
      signal: controller.signal,
    });
    return { status: response.status, verdict: classify(response.status) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { status: 0, verdict: `🚫 请求失败：${message}` };
  } finally {
    clearTimeout(timer);
  }
}

const args = parseArgs(process.argv.slice(2));
if (!args.baseUrl) {
  console.error('缺少 --base-url，例如：--base-url https://weknora.example.com --token "$TOKEN"');
  process.exit(2);
}

const endpoints = await loadEndpoints();
console.log(`探测 ${endpoints.length} 条路径 → ${args.baseUrl}\n`);

const rows = [];
for (const endpoint of endpoints) {
  // eslint-disable-next-line no-await-in-loop
  const result = await probeOne(args.baseUrl, args.token, endpoint, args.timeout);
  rows.push({ ...endpoint, ...result });
  const flag = result.status === 404 ? 'FAIL' : 'INFO';
  console.log(`[${flag}] ${endpoint.method.padEnd(4)} ${endpoint.path.padEnd(58)} ${result.status || '-'} ${result.verdict}`);
}

const table = [
  '| 常量 | 方法 | 路径 | 状态 | 结论 |',
  '| --- | --- | --- | --- | --- |',
  ...rows.map((row) => `| \`${row.name}\` | ${row.method} | \`${row.path}\` | ${row.status || '-'} | ${row.verdict} |`),
  '',
  `探测时间：${new Date().toISOString()} ｜ 目标：\`${args.baseUrl}\``,
].join('\n');

if (args.md) {
  await writeFile(args.md, `${table}\n`, 'utf8');
  console.log(`\n已写入 ${args.md}`);
} else {
  console.log(`\n${table}`);
}

const missing = rows.filter((row) => row.status === 404);
if (missing.length > 0) {
  console.error(`\n有 ${missing.length} 条路径返回 404，请对照 packages/api-client/src/endpoints.ts 修正。`);
  process.exitCode = 1;
}
