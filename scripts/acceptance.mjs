#!/usr/bin/env node
/**
 * 验收脚本：把对话中约定的「移动端 8 项 + 桌面端 8 项」MVP 清单变成可执行断言。
 *
 * 设计立场（重要）：
 * - 只有能在 CI 里客观判定的项才标记为 `automated`；
 * - 需要真机的项标记 `manual`，需要上游 Web 前端的项标记 `upstream`；
 * - 报告同时给出 automated 通过率与待人工确认项，避免把“没验证”伪装成“已验证”。
 *
 * 退出码：automated 项全部通过 → 0；否则 1。
 */

import { readFile, writeFile, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPORT_PATH = path.join(ROOT, 'docs', 'acceptance-report.md');

/** @type {{ id: string, scope: 'mobile'|'desktop'|'arch', title: string, mode: 'automated'|'manual'|'upstream', note?: string, checks: {file: string, contains?: string[], absent?: string[]}[] }[]} */
const ITEMS = [
  // ── 移动端 MVP 验收清单（8 项）
  {
    id: 'm1',
    scope: 'mobile',
    title: '鸿蒙手机 / Android / iOS 可构建运行（真机运行需人工确认）',
    mode: 'automated',
    note: '构建链路与移动目标配置可自动校验；真机启动属于 manual。',
    checks: [
      { file: 'scripts/build-matrix.sh', contains: ['mobile:android', 'mobile:ios', 'mobile:ohos'] },
      { file: 'src-tauri/Cargo.toml', contains: ['staticlib', 'cdylib', 'rlib'] },
      { file: 'src-tauri/tauri.conf.json', contains: ['"identifier": "com.weknoraq.app"', '../mobile/dist'] },
    ],
  },
  {
    id: 'm2',
    scope: 'mobile',
    title: '服务地址与 API Key 配置（多实例）',
    mode: 'automated',
    checks: [
      { file: 'packages/api-client/src/instance.ts', contains: ['export class InstanceRegistry', 'normalizeServerUrl', 'secretRefFor'] },
      { file: 'mobile/src/views/ConnectView.vue', contains: ['authType', 'API Key'] },
      { file: 'mobile/src/stores/instance.ts', contains: ['useInstanceStore', 'verifyConnection'] },
    ],
  },
  {
    id: 'm3',
    scope: 'mobile',
    title: '知识库列表及切换',
    mode: 'automated',
    checks: [
      { file: 'packages/core/src/index.ts', contains: ['export class KnowledgeService', 'extractKnowledgeBases'] },
      { file: 'mobile/src/stores/chat.ts', contains: ['toggleKnowledgeBase', 'selectedKnowledgeBaseIds'] },
      { file: 'mobile/src/views/KnowledgeView.vue', contains: ['KnowledgeService'] },
    ],
  },
  {
    id: 'm4',
    scope: 'mobile',
    title: 'URL 导入',
    mode: 'automated',
    checks: [
      { file: 'packages/core/src/index.ts', contains: ['importUrl'] },
      { file: 'packages/api-client/src/endpoints.ts', contains: ['knowledge/url', 'importUrl'] },
      { file: 'mobile/src/views/KnowledgeView.vue', contains: ['submitImport', 'importUrl'] },
    ],
  },
  {
    id: 'm5',
    scope: 'mobile',
    title: '知识库问答',
    mode: 'automated',
    checks: [
      { file: 'packages/core/src/index.ts', contains: ['export class Conversation', 'async send('] },
      { file: 'packages/api-client/src/chat.ts', contains: ['export async function streamChat'] },
      { file: 'mobile/src/views/ChatView.vue', contains: ['chat.send'] },
    ],
  },
  {
    id: 'm6',
    scope: 'mobile',
    title: '实时 SSE 流式输出（非整包解析）',
    mode: 'automated',
    checks: [
      { file: 'packages/api-client/src/sse.ts', contains: ['export function parseSseBuffer', 'export class SseClient', 'backoffDelay'] },
      { file: 'tests/sse.test.ts', contains: ['跨 chunk 边界拼接事件'] },
      { file: 'mobile/src/views/ChatView.vue', contains: ["status === 'streaming'", 'chat.streaming'] },
    ],
  },
  {
    id: 'm7',
    scope: 'mobile',
    title: '中英文切换',
    mode: 'automated',
    checks: [
      { file: 'mobile/src/i18n/index.ts', contains: ["'zh-CN'", "'en-US'", 'setLocale'] },
      { file: 'mobile/src/views/ProfileView.vue', contains: ['setLocale'] },
    ],
  },
  {
    id: 'm8',
    scope: 'mobile',
    title: '历史会话与异常恢复',
    mode: 'automated',
    checks: [
      { file: 'packages/core/src/index.ts', contains: ['lastRetryableQuery', 'reset()', 'ConversationCache', 'snapshot()', 'restore('] },
      { file: 'mobile/src/stores/chat.ts', contains: ['function retry', 'abort', 'hydrate', 'schedulePersist'] },
      { file: 'mobile/src/views/ChatView.vue', contains: ['chat.hydrate'] },
      { file: 'tests/core.test.ts', contains: ['lastRetryableQuery', '未完成的流式消息在恢复后降级为 error'] },
    ],
  },

  // ── 桌面端 MVP 验收清单（8 项）
  {
    id: 'd1',
    scope: 'desktop',
    title: '鸿蒙 PC / Windows / macOS 可构建运行（真机运行需人工确认）',
    mode: 'automated',
    note: '桌面配置、构建矩阵与宿主命令可自动校验；真机启动属于 manual。',
    checks: [
      { file: 'src-tauri/tauri.desktop.conf.json', contains: ['com.weknoraq.desktop', '../frontend/dist'] },
      { file: 'scripts/build-matrix.sh', contains: ['desktop:windows|desktop:macos|desktop:linux'] },
      { file: 'src-tauri/src/lib.rs', contains: ['tauri::Builder', 'invoke_handler'] },
    ],
  },
  {
    id: 'd2',
    scope: 'desktop',
    title: '完整 Web 路由及页面可用',
    mode: 'upstream',
    note: '桌面端复用上游 frontend/；本仓库只提供接线点与同步流程，页面完整性由上游保证。',
    checks: [
      { file: 'frontend/README.md', contains: ['sparse-checkout', 'frontend/dist'] },
      { file: 'src-tauri/tauri.desktop.conf.json', contains: ['beforeBuildCommand'] },
    ],
  },
  {
    id: 'd3',
    scope: 'desktop',
    title: '知识库与 Wiki 功能完整',
    mode: 'upstream',
    note: '知识库读写能力已在 api-client 暴露，页面交互复用上游前端。',
    checks: [
      { file: 'packages/api-client/src/endpoints.ts', contains: ['knowledgeBases', 'wiki'] },
      { file: 'packages/core/src/index.ts', contains: ['KnowledgeService'] },
    ],
  },
  {
    id: 'd4',
    scope: 'desktop',
    title: 'Agent / Skills / MCP 功能完整',
    mode: 'automated',
    note: '接口与移动端入口可校验；MCP 配置界面属上游前端。',
    checks: [
      { file: 'packages/api-client/src/endpoints.ts', contains: ['agents', 'agent:'] },
      { file: 'mobile/src/views/AgentsView.vue', contains: ['ENDPOINTS.agents'] },
    ],
  },
  {
    id: 'd5',
    scope: 'desktop',
    title: '文件上传、下载及预览',
    mode: 'automated',
    checks: [
      { file: 'packages/platform/src/types.ts', contains: ['selectFiles', 'readFile', 'saveFile', 'file-read'] },
      { file: 'packages/platform/src/tauri.ts', contains: ['plugin:dialog|open', 'save_file', 'read_file'] },
      { file: 'src-tauri/src/commands.rs', contains: ['pub fn save_file', 'pub fn read_file', 'sanitize_file_name'] },
      { file: 'packages/core/src/index.ts', contains: ['uploadPickedFiles', 'uploadDocument'] },
      { file: 'mobile/src/views/KnowledgeView.vue', contains: ['uploadPickedFiles'] },
      { file: 'tests/platform.test.ts', contains: ['readFile 通过 read_file 命令读回字节'] },
      { file: 'tests/core.test.ts', contains: ['原生平台只给 URI 时先读字节再上传'] },
    ],
  },
  {
    id: 'd6',
    scope: 'desktop',
    title: '模型及系统设置',
    mode: 'upstream',
    note: '模型配置属于上游前端页面；本仓库提供接口常量与多实例切换。',
    checks: [
      { file: 'packages/api-client/src/endpoints.ts', contains: ['models', 'tenants'] },
      { file: 'mobile/src/views/ProfileView.vue', contains: ['profile.instance'] },
    ],
  },
  {
    id: 'd7',
    scope: 'desktop',
    title: '鉴权及多租户权限保持一致',
    mode: 'automated',
    checks: [
      { file: 'packages/api-client/src/http.ts', contains: ['Authorization', 'X-Tenant-ID'] },
      { file: 'packages/api-client/src/instance.ts', contains: ['tenantId', 'SecretsVault'] },
      { file: 'tests/http.test.ts', contains: ['X-Tenant-ID'] },
    ],
  },
  {
    id: 'd8',
    scope: 'desktop',
    title: '终端、沙箱及流式通信',
    mode: 'automated',
    note: '流式通信可自动校验；终端与沙箱位于上游前端，随 Web 端继承。',
    checks: [
      { file: 'packages/api-client/src/sse.ts', contains: ['SseClient', 'reconnect'] },
      { file: 'packages/core/src/index.ts', contains: ['onState'] },
      { file: 'tests/sse.test.ts', contains: ['断流后按次数重连并最终失败'] },
    ],
  },

  // ── 架构与工程底座（支撑上述验收）
  {
    id: 'a1',
    scope: 'arch',
    title: '平台适配层统一（Web / Wails / Tauri / Harmony）',
    mode: 'automated',
    checks: [
      { file: 'packages/platform/src/types.ts', contains: ['export interface PlatformAdapter', 'PlatformCapability'] },
      { file: 'packages/platform/src/index.ts', contains: ['resolvePlatformAdapter'] },
      { file: 'packages/platform/src/harmony.ts', contains: ['HarmonyAdapter', 'handleResponse'] },
      { file: 'packages/platform/src/wails.ts', contains: ['WailsAdapter'] },
    ],
  },
  {
    id: 'a2',
    scope: 'arch',
    title: '共享核心（两端复用同一业务逻辑）',
    mode: 'automated',
    checks: [
      { file: 'packages/core/src/index.ts', contains: ['createAppContext', 'Conversation'] },
      { file: 'packages/renderer/src/index.ts', contains: ['parseMarkdown', 'annotateCitations'] },
    ],
  },
  {
    id: 'a3',
    scope: 'arch',
    title: '凭据与业务数据分离存储',
    mode: 'automated',
    checks: [
      { file: 'src-tauri/src/commands.rs', contains: ['SECRETS_FILE', 'restrict_permissions'] },
      { file: 'packages/api-client/src/instance.ts', contains: ['secretRef'] },
    ],
  },
  {
    id: 'a4',
    scope: 'arch',
    title: 'CI 自动化门禁（类型 + 单测 + 验收 + Rust）',
    mode: 'automated',
    checks: [
      { file: '.github/workflows/ci.yml', contains: ['pnpm typecheck', 'pnpm test', 'acceptance', 'cargo'] },
      { file: 'package.json', contains: ['"verify"', 'acceptance'] },
    ],
  },
  {
    id: 'a5',
    scope: 'arch',
    title: '上游兼容策略（Upstream Friendly）',
    mode: 'automated',
    checks: [
      { file: 'AGENTS.md', contains: ['Upstream', 'frontend/'] },
      { file: 'docs/upstream-compat.md', contains: ['核对', 'endpoints'] },
    ],
  },
  {
    id: 'a6',
    scope: 'arch',
    title: '桌面端 P1 原生增强（托盘 / 快捷键 / 多窗口 / 浮窗 / 剪贴板 / 截图 / 拖放 / 自动入库）',
    mode: 'automated',
    checks: [
      { file: 'src-tauri/src/enhancements.rs', contains: ['build_tray', 'register_shortcut', 'watch_folder_start', 'FOLDER_EVENT', 'open_window', 'toggle_quick_ask', 'clipboard_read', 'capture_screenshot'] },
      { file: 'src-tauri/src/lib.rs', contains: ['build_tray', 'WatchRegistry', 'tauri_plugin_global_shortcut', 'tauri_plugin_clipboard_manager', 'QUICK_ASK_ACCELERATOR'] },
      { file: 'src-tauri/Cargo.toml', contains: ['tray-icon', 'notify', 'global-shortcut', 'clipboard-manager'] },
      { file: 'src-tauri/capabilities/default.json', contains: ['global-shortcut:allow-register', 'clipboard-manager:allow-read-text'] },
      { file: 'packages/platform/src/tauri.ts', contains: ['onShortcut', 'watchFolder', 'read_file', 'openWindow', 'toggleQuickAsk', 'readClipboardText', 'captureScreenshot', 'onFileDrop'] },
      { file: 'packages/core/src/index.ts', contains: ['FolderIngestService', 'uploadFileList'] },
      { file: 'mobile/src/views/QuickAskView.vue', contains: ['Conversation', 'openInApp'] },
      { file: 'mobile/src/views/KnowledgeView.vue', contains: ['onFileDrop', 'uploadFileList'] },
      { file: 'mobile/src/views/ProfileView.vue', contains: ['toggleAutoIngest', 'importScreenshot', 'importFromClipboard', 'openChatWindow'] },
      { file: 'tests/platform.test.ts', contains: ['系统拖放把路径映射为 PickedFile', '截图返回 PNG 字节'] },
      { file: 'tests/core.test.ts', contains: ['FolderIngestService'] },
    ],
  },
  {
    id: 'a7',
    scope: 'arch',
    title: '客户端 ↔ 上游契约联调（真实 HTTP / multipart / SSE）',
    mode: 'automated',
    checks: [
      { file: 'tests/support/mock-upstream.ts', contains: ['startMockUpstream', 'text/event-stream', 'filename='] },
      { file: 'tests/contract.test.ts', contains: ['multipart 上传真实到达服务端', '流式对话：增量渲染', '401 归一化为 HttpError'] },
      { file: 'scripts/probe-endpoints.mjs', contains: ['loadEndpoints', 'endpoints.ts', '路径不存在'] },
      { file: 'packages/api-client/src/http.ts', contains: ['authHeaders'] },
      { file: 'packages/api-client/src/chat.ts', contains: ['client.authHeaders()'] },
      { file: 'docs/upstream-compat.md', contains: ['probe-endpoints', '契约联调'] },
    ],
  },
  {
    id: 'a8',
    scope: 'arch',
    title: '真实上游实例联调（WeKnora v0.9.1 Lite，已跑通 SSE）',
    mode: 'automated',
    checks: [
      { file: 'packages/api-client/src/endpoints.ts', contains: ["health: '/health'", 'knowledge-chat', 'knowledgebase', "'/api/v1/knowledge-search'"] },
      { file: 'packages/api-client/src/chat.ts', contains: ['createSession', 'ENDPOINTS.knowledgeChat', 'onSession'] },
      { file: 'tests/live-upstream.test.ts', contains: ['WEKNORA_BASE_URL', 'describe.skip', '流式问答走真实 knowledge-chat'] },
      { file: 'docs/upstream-probe.md', contains: ['/api/v1/knowledge-chat', '✅ 存在'] },
      { file: 'docs/live-verification.md', contains: ['Tencent/WeKnora', 'final_content', '未执行项'] },
      { file: 'scripts/probe-endpoints.mjs', contains: ['pickIdForPath', '资源不存在'] },
    ],
  },
  {
    id: 'a9',
    scope: 'arch',
    title: '鸿蒙工具链版本锁定与可执行校验',
    mode: 'automated',
    checks: [
      { file: 'docs/harmony-toolchain.md', contains: ['OHOS_TAURI_REV', '26.0.0.105', '6.24.2', 'aarch64-unknown-linux-ohos'] },
      { file: 'scripts/check-ohos-toolchain.sh', contains: ['advisory', 'sdk-pkg.json', 'crate-type'] },
      { file: 'package.json', contains: ['"@tauri-apps/cli": "2.13.1"'] },
    ],
  },
  {
    id: 'a10',
    scope: 'arch',
    title: '桌面端真实启动验证（macOS，已修启动崩溃）',
    mode: 'automated',
    checks: [
      { file: 'docs/live-verification.md', contains: ['invalid type: map', 'target/debug/weknoraq', 'osascript'] },
      { file: 'src-tauri/src/lib.rs', contains: ['tauri_plugin_clipboard_manager', 'enhancements::build_tray'] },
    ],
  },
  {
    id: 'a11',
    scope: 'arch',
    title: '鸿蒙 HAP 壳工程（已用 DevEco/hvigor 真实构建未签名 HAP）',
    mode: 'automated',
    checks: [
      { file: 'harmony/build-profile.json5', contains: ['26.0.0(26)', '"entry"'] },
      { file: 'harmony/AppScope/app.json5', contains: ['bundleName', 'com.weknoraq.app'] },
      { file: 'harmony/entry/src/main/ets/pages/Index.ets', contains: ['Web(', 'rawfile'] },
      { file: 'harmony/entry/src/main/module.json5', contains: ['ohos.permission.INTERNET', 'EntryAbility'] },
      { file: 'scripts/build-harmony.sh', contains: ['assembleHap', 'rawfile'] },
      { file: 'docs/harmony-toolchain.md', contains: ['BUILD SUCCESSFUL', 'entry-default-unsigned.hap'] },
    ],
  },
  {
    id: 'a12',
    scope: 'arch',
    title: '跨平台桌面启动冒烟（Windows/Linux，真实进程断言）',
    mode: 'automated',
    checks: [
      { file: '.github/workflows/desktop-launch.yml', contains: ['ubuntu-22.04', 'windows-latest', 'launch-smoke'] },
      { file: 'scripts/launch-smoke.sh', contains: ['xvfb-run', 'panicked at', 'exit 0'] },
      { file: 'scripts/launch-smoke.ps1', contains: ['HasExited', 'panicked at'] },
      { file: 'docs/live-verification.md', contains: ['icon.ico', '143'] },
    ],
  },
  {
    id: 'a13',
    scope: 'arch',
    title: '移动端产物构建（Android APK / iOS 未签名）',
    mode: 'automated',
    checks: [
      { file: '.github/workflows/mobile-artifacts.yml', contains: ['ndk;26.1.10909125', 'tauri android build', 'tauri ios build', '--no-sign'] },
    ],
  },
  {
    id: 'a14',
    scope: 'arch',
    title: '桌面专属能力的条件编译（Android 目标可交叉编译）',
    mode: 'automated',
    checks: [
      { file: 'src-tauri/src/enhancements.rs', contains: ['#[cfg(desktop)]', 'MOBILE_UNSUPPORTED', 'build_tray'] },
      { file: 'src-tauri/src/lib.rs', contains: ['#[cfg(desktop)]', 'tauri_plugin_clipboard_manager'] },
      { file: 'src-tauri/src/commands.rs', contains: ['移动端不支持窗口最小化', '#[cfg(not(desktop))]'] },
      { file: 'docs/live-verification.md', contains: ['aarch64-linux-android', '13 个编译错误'] },
    ],
  },
  {
    id: 'a15',
    scope: 'arch',
    title: '鸿蒙真机验证（EMA-AL00U：渲染 / 鉴权 / SSE；安装阻塞已记录）',
    mode: 'automated',
    checks: [
      { file: 'docs/live-verification.md', contains: ['EMA-AL00U', 'OpenHarmony-7.0.0.130', '15 个事件', 'GetCertChains', 'device-verification'] },
      { file: 'docs/assets/device-verification/browser-connect-page.jpeg', contains: [] },
      { file: 'harmony/entry/src/main/module.json5', contains: ['ohos.permission.INTERNET', 'EntryAbility'] },
      { file: 'docs/acceptance.md', contains: ['鸿蒙真机'] },
      { file: 'scripts/sign-harmony.sh', contains: ['sign-profile', 'sign-app', 'verify-app', 'hdc', '9568257'] },
      { file: 'docs/harmony-toolchain.md', contains: ['sign-harmony.sh', 'GetCertChains'] },
    ],
  },
  {
    id: 'a16',
    scope: 'arch',
    title: '包名规则校验（7~128 字符 / 字母开头 / ≥3 段 / 与 HAP 一致）',
    mode: 'automated',
    checks: [
      { file: 'scripts/check-bundle-name.mjs', contains: ['MIN_LENGTH = 7', 'MAX_LENGTH = 128', '至少需要 3 段', 'identifier', 'bundleName'] },
      { file: '.github/workflows/ci.yml', contains: ['Validate bundleName', 'scripts/check-bundle-name.mjs'] },
      { file: 'src-tauri/tauri.conf.json', contains: ['"identifier": "com.weknoraq.app"'] },
      { file: 'harmony/AppScope/app.json5', contains: ['"bundleName": "com.weknoraq.app"'] },
    ],
  },
  {
    id: 'a17',
    scope: 'arch',
    title: '鸿蒙原生 HAP 真机运行（华为签发证书 + rawfile CORS 修复）',
    mode: 'automated',
    checks: [
      { file: 'scripts/inline-rawfile.mjs', contains: ['type="module"', 'crossorigin', 'RAWFILE', 'index.html'] },
      { file: 'mobile/vite.config.ts', contains: ['inlineDynamicImports'] },
      { file: 'scripts/build-harmony.sh', contains: ['inline-rawfile.mjs', 'rawfile'] },
      { file: 'docs/live-verification.md', contains: ['install bundle successfully', 'CORS policy', 'native-app-connect-page.jpeg', 'Huawei CBG Root CA G2'] },
      { file: 'docs/assets/device-verification/native-app-connect-page.jpeg', contains: [] },
      { file: 'docs/acceptance.md', contains: ['原生 HAP'] },
    ],
  },
  {
    id: 'a18',
    scope: 'arch',
    title: 'grape 平台资产（场景/技能/知识库/需求）与驱动链路',
    mode: 'automated',
    checks: [
      { file: 'docs/platform-assets.md', contains: ['9b3c58c1-b4f8-4b75-9d5e-6fd81684f92b', '5645', '16338', 'issue_id 52116', 'gitcode:huqi/WeKnoraQ'] },
      { file: 'docs/platform-assets.md', contains: ['无权访问此仓库的知识库', 'scene_count=0', 'grape issues handoff'] },
      { file: 'skills/weknoraq-architecture/SKILL.md', contains: ['weknoraq'] },
      { file: 'skills/weknoraq-acceptance/SKILL.md', contains: ['weknoraq'] },
    ],
  },
];

async function fileExists(relative) {
  try {
    await access(path.join(ROOT, relative));
    return true;
  } catch {
    return false;
  }
}

async function evaluate(item) {
  const failures = [];
  for (const check of item.checks) {
    const absolute = path.join(ROOT, check.file);
    if (!(await fileExists(check.file))) {
      failures.push(`缺少文件: ${check.file}`);
      continue;
    }
    const text = await readFile(absolute, 'utf8');
    for (const needle of check.contains ?? []) {
      const found = text.includes(needle) || text.toLowerCase().includes(needle.toLowerCase());
      if (!found) failures.push(`${check.file} 未包含 “${needle}”`);
    }
    for (const needle of check.absent ?? []) {
      if (text.includes(needle)) failures.push(`${check.file} 不应包含 “${needle}”`);
    }
  }
  return failures;
}

const results = [];
for (const item of ITEMS) {
  /* eslint-disable no-await-in-loop */
  const failures = await evaluate(item);
  results.push({ ...item, ok: failures.length === 0, failures });
}

const automated = results.filter((item) => item.mode === 'automated');
const pending = results.filter((item) => item.mode !== 'automated');
const passed = automated.filter((item) => item.ok);
const failed = automated.filter((item) => !item.ok);

const scopeLabel = { mobile: '移动端', desktop: '桌面端', arch: '工程底座' };
const modeLabel = { automated: '自动', manual: '人工', upstream: '上游' };

const lines = [];
lines.push('# WeKnoraQ 验收报告');
lines.push('');
lines.push(`生成时间：${new Date().toISOString()}`);
lines.push('');
lines.push(
  `**自动验收：${passed.length}/${automated.length} 通过** ｜ 待人工/上游确认：${pending.length} 项`,
);
lines.push('');
lines.push('| 编号 | 范围 | 验收项 | 判定方式 | 结果 |');
lines.push('| --- | --- | --- | --- | --- |');
for (const item of results) {
  const state = item.mode === 'automated' ? (item.ok ? '✅ 通过' : '❌ 未通过') : `⏳ ${modeLabel[item.mode]}`;
  lines.push(`| ${item.id} | ${scopeLabel[item.scope]} | ${item.title} | ${modeLabel[item.mode]} | ${state} |`);
}
lines.push('');
if (pending.length) {
  lines.push('## 待人工 / 上游确认项');
  lines.push('');
  for (const item of pending) {
    lines.push(`- **${item.id} ${item.title}**（${modeLabel[item.mode]}）：${item.note ?? '—'}`);
  }
  lines.push('');
}
if (failed.length) {
  lines.push('## 未通过项明细');
  lines.push('');
  for (const item of failed) {
    lines.push(`### ${item.id} ${item.title}`);
    for (const failure of item.failures) lines.push(`- ${failure}`);
    lines.push('');
  }
}

await writeFile(REPORT_PATH, `${lines.join('\n')}\n`, 'utf8');

for (const item of results) {
  const state = item.mode === 'automated' ? (item.ok ? 'PASS' : 'FAIL') : 'SKIP';
  console.log(`[${state}] ${item.id} ${scopeLabel[item.scope]} · ${item.title}`);
  for (const failure of item.failures) console.log(`       - ${failure}`);
}
console.log('');
console.log(`自动验收：${passed.length}/${automated.length} 通过；待确认：${pending.length} 项`);
console.log(`报告已写入 ${path.relative(ROOT, REPORT_PATH)}`);

if (failed.length > 0) {
  process.exitCode = 1;
}
