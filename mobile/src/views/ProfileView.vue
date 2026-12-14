<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { FolderIngestService, KnowledgeService } from '@weknoraq/core';
import { useInstanceStore } from '../stores/instance';
import { useChatStore } from '../stores/chat';
import { useI18n, type Locale } from '../i18n/index';
import { platform } from '../platform';

/**
 * “我的”页：实例管理、语言、主题、平台信息。
 * 移动端刻意不暴露模型配置、向量库、租户管理等后台能力（这些留在桌面端）。
 */
const instanceStore = useInstanceStore();
const chat = useChatStore();
const router = useRouter();
const { t, locale, setLocale } = useI18n();

const theme = ref<'light' | 'dark' | 'system'>('system');
const platformLabel = platform.getPlatform();
const version = ref('0.1.0');
const error = ref<string | null>(null);

const locales: readonly { value: Locale; label: string }[] = [
  { value: 'zh-CN', label: '简体中文' },
  { value: 'en-US', label: 'English' },
];

const activeName = computed(() => instanceStore.activeInstance?.name ?? '—');

async function applyTheme(next: 'light' | 'dark' | 'system'): Promise<void> {
  theme.value = next;
  await platform.setTheme(next);
  await platform.secureSet('theme', next);
}

async function activate(id: string): Promise<void> {
  await instanceStore.activate(id);
}

async function remove(id: string): Promise<void> {
  await instanceStore.remove(id);
  if (!instanceStore.hasInstance) {
    await router.replace({ name: 'connect' });
  }
}

function clearChat(): void {
  chat.reset();
}

/* ── 桌面增强（P1）：全局快捷键与文件夹监听 ─────────────────────────
 * 这两项只在桌面容器（Tauri 桌面 / 鸿蒙 PC）可用；手机端因能力矩阵不含
 * 对应 capability 而不显示，符合「移动端轻量、桌面端完整」的定位。 */
const shortcutAccelerator = 'CommandOrControl+Shift+K';
const shortcutRegistered = ref(false);
const watchPath = ref('');
const watching = ref(false);
const recentChanges = ref<readonly string[]>([]);
let stopWatching: (() => void | Promise<void>) | null = null;

const canShortcut = computed(() => platform.supports('global-shortcut'));
const canWatchFolder = computed(() => platform.supports('folder-watch'));

async function toggleShortcut(): Promise<void> {
  if (!platform.registerGlobalShortcut) {
    error.value = '当前平台不支持全局快捷键';
    return;
  }
  if (shortcutRegistered.value) {
    await platform.unregisterGlobalShortcut?.(shortcutAccelerator);
    shortcutRegistered.value = false;
    return;
  }
  try {
    await platform.registerGlobalShortcut(shortcutAccelerator);
    await platform.onShortcut?.(() => {
      void router.push({ name: 'chat' });
    });
    shortcutRegistered.value = true;
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  }
}

async function toggleWatch(): Promise<void> {
  if (!platform.watchFolder) {
    error.value = '当前平台不支持文件夹监听';
    return;
  }
  if (watching.value) {
    await stopWatching?.();
    stopWatching = null;
    watching.value = false;
    return;
  }
  const target = watchPath.value.trim();
  if (!target) {
    error.value = '请填写要监听的目录绝对路径';
    return;
  }
  try {
    stopWatching = await platform.watchFolder('manual', target, (event) => {
      recentChanges.value = [...event.paths, ...recentChanges.value].slice(0, 5);
    });
    watching.value = true;
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  }
}

const canWindow = computed(() => platform.supports('multi-window'));
const canQuickAsk = computed(() => platform.supports('global-shortcut'));
const canClipboard = computed(() => platform.supports('clipboard'));
const canScreenshot = computed(() => platform.supports('screenshot'));
const notice = ref<string | null>(null);

async function openChatWindow(): Promise<void> {
  const opened = await platform.openWindow?.({
    label: 'weknoraq-chat',
    title: 'WeKnoraQ · 对话',
    route: '#/chat',
    width: 1200,
    height: 820,
  });
  if (!opened) error.value = '当前平台不支持多窗口（Web 会降级为新标签页）';
}

async function openQuickAsk(): Promise<void> {
  const visible = await platform.toggleQuickAsk?.();
  if (visible === undefined) error.value = '当前平台不支持快捷问答浮窗';
}

function targetKnowledgeBaseId(): string | null {
  return chat.selectedKnowledgeBaseIds[0] ?? chat.knowledgeBases[0]?.id ?? null;
}

async function knowledgeService(): Promise<KnowledgeService | null> {
  const client = instanceStore.client;
  return client ? new KnowledgeService({ client }) : null;
}

/** 剪贴板采集：URL 走导入接口，其它文本按 Markdown 存成文档。 */
async function importFromClipboard(): Promise<void> {
  error.value = null;
  notice.value = null;
  const text = (await platform.readClipboardText?.()) ?? '';
  if (!text.trim()) {
    error.value = '剪贴板为空或未授权';
    return;
  }
  const kbId = targetKnowledgeBaseId();
  const service = await knowledgeService();
  if (!kbId || !service) {
    error.value = '请先连接服务并选择一个知识库';
    return;
  }

  try {
    if (/^https?:\/\//i.test(text.trim())) {
      await service.importUrl(kbId, text.trim());
      notice.value = '已从剪贴板导入链接';
    } else {
      await service.uploadDocument(kbId, {
        name: `clipboard-${Date.now()}.md`,
        bytes: new TextEncoder().encode(text),
        mimeType: 'text/markdown',
      });
      notice.value = '已把剪贴板内容存为笔记';
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  }
}

/** 截图采集：区域截图后直接作为图片文档入库。 */
async function importScreenshot(): Promise<void> {
  error.value = null;
  notice.value = null;
  const shot = await platform.captureScreenshot?.();
  if (!shot?.bytes) {
    error.value = '截图被取消，或当前平台/系统缺少截图工具';
    return;
  }
  const kbId = targetKnowledgeBaseId();
  const service = await knowledgeService();
  if (!kbId || !service) {
    error.value = '请先连接服务并选择一个知识库';
    return;
  }
  try {
    await service.uploadDocument(kbId, {
      name: shot.name,
      bytes: shot.bytes,
      mimeType: shot.mimeType,
    });
    notice.value = '截图已入库';
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  }
}

/* ── 文件夹监听自动入库 ─────────────────────────────────────────── */
const autoIngest = ref(false);
const ingestStats = ref({ uploaded: 0, skipped: 0, failed: 0 });
let ingestService: FolderIngestService | null = null;

async function toggleAutoIngest(): Promise<void> {
  error.value = null;
  notice.value = null;

  if (autoIngest.value) {
    await ingestService?.stop();
    ingestService = null;
    autoIngest.value = false;
    notice.value = '已停止自动入库';
    return;
  }

  const kbId = targetKnowledgeBaseId();
  const service = await knowledgeService();
  const path = watchPath.value.trim();
  if (!kbId) {
    error.value = '请先在对话页选择一个知识库作为入库目标';
    return;
  }
  if (!service) {
    error.value = '请先连接服务';
    return;
  }
  if (!path) {
    error.value = '请填写要监听的目录绝对路径';
    return;
  }

  try {
    ingestService = new FolderIngestService({
      platform,
      service,
      knowledgeBaseId: kbId,
      watchPath: path,
      onEvent: (event) => {
        recentChanges.value = [event.path, ...recentChanges.value].slice(0, 5);
        ingestStats.value = ingestService?.stats ?? ingestStats.value;
        if (event.type === 'uploaded') notice.value = `已入库：${event.path}`;
        if (event.type === 'failed') error.value = `${event.path}: ${event.reason ?? '失败'}`;
      },
    });
    await ingestService.start();
    autoIngest.value = true;
    notice.value = '自动入库已开启';
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  }
}

void platform.getVersion().then((value) => {
  version.value = value;
});
</script>

<template>
  <div class="wkq-page">
    <header class="profile__header">
      <h2 class="profile__title">{{ t('profile.title') }}</h2>
    </header>

    <div class="wkq-scroll">
      <div class="wkq-card">
        <div class="profile__row">
          <span>{{ t('profile.instance') }}</span>
          <span class="wkq-muted">{{ activeName }}</span>
        </div>
        <div
          v-for="instance in instanceStore.instances"
          :key="instance.id"
          class="profile__instance"
          :class="{ 'is-active': instance.id === instanceStore.activeId }"
        >
          <div class="profile__instance-main">
            <strong>{{ instance.name }}</strong>
            <span class="wkq-muted">{{ instance.serverUrl }}</span>
          </div>
          <div class="profile__instance-actions">
            <t-button
              v-if="instance.id !== instanceStore.activeId"
              size="extra-small"
              variant="outline"
              @click="activate(instance.id)"
            >
              {{ t('common.confirm') }}
            </t-button>
            <t-button size="extra-small" variant="text" @click="remove(instance.id)">✕</t-button>
          </div>
        </div>
        <t-button size="small" variant="outline" block @click="router.push({ name: 'connect' })">
          + {{ t('connect.title') }}
        </t-button>
      </div>

      <div class="wkq-card">
        <div class="profile__row">
          <span>{{ t('profile.locale') }}</span>
          <div class="profile__segmented">
            <button
              v-for="item in locales"
              :key="item.value"
              type="button"
              :class="{ 'is-active': locale === item.value }"
              @click="setLocale(item.value)"
            >
              {{ item.label }}
            </button>
          </div>
        </div>
        <div class="profile__row">
          <span>{{ t('profile.theme') }}</span>
          <div class="profile__segmented">
            <button
              v-for="item in (['light', 'dark', 'system'] as const)"
              :key="item"
              type="button"
              :class="{ 'is-active': theme === item }"
              @click="applyTheme(item)"
            >
              {{ item }}
            </button>
          </div>
        </div>
      </div>

      <div class="wkq-card">
        <div class="profile__row">
          <span>{{ t('profile.platform') }}</span>
          <span class="wkq-muted">{{ platformLabel }}</span>
        </div>
        <div class="profile__row">
          <span>{{ t('profile.version') }}</span>
          <span class="wkq-muted">{{ version }}</span>
        </div>
        <t-button size="small" variant="outline" block @click="clearChat">
          {{ t('profile.clear') }}
        </t-button>
      </div>

      <div
        v-if="canShortcut || canWatchFolder || canWindow || canClipboard || canScreenshot"
        class="wkq-card"
      >
        <div class="profile__row">
          <span>桌面增强</span>
          <span class="wkq-muted">P1</span>
        </div>

        <div v-if="canShortcut" class="profile__row">
          <span>全局唤起快捷键</span>
          <t-button
            size="extra-small"
            :theme="shortcutRegistered ? 'success' : 'primary'"
            variant="outline"
            @click="toggleShortcut"
          >
            {{ shortcutRegistered ? '已注册 ⌘⇧K' : '注册 ⌘⇧K' }}
          </t-button>
        </div>

        <div v-if="canWindow" class="profile__row">
          <span>独立窗口</span>
          <t-button size="extra-small" variant="outline" @click="openChatWindow">
            新窗口打开对话
          </t-button>
        </div>

        <div v-if="canQuickAsk" class="profile__row">
          <span>快捷问答浮窗</span>
          <t-button size="extra-small" variant="outline" @click="openQuickAsk">
            ⌘⇧Space 唤起
          </t-button>
        </div>

        <div v-if="canClipboard" class="profile__row">
          <span>剪贴板采集</span>
          <t-button size="extra-small" variant="outline" @click="importFromClipboard">
            从剪贴板入库
          </t-button>
        </div>

        <div v-if="canScreenshot" class="profile__row">
          <span>截图问答</span>
          <t-button size="extra-small" variant="outline" @click="importScreenshot">
            区域截图入库
          </t-button>
        </div>

        <template v-if="canWatchFolder">
          <t-input
            v-model="watchPath"
            label="监听目录"
            placeholder="/Users/me/Documents/knowledge"
            clearable
          />
          <t-button
            size="extra-small"
            variant="outline"
            block
            :theme="watching ? 'warning' : 'primary'"
            @click="toggleWatch"
          >
            {{ watching ? '停止监听' : '开始监听' }}
          </t-button>
          <ul v-if="recentChanges.length" class="profile__changes">
            <li v-for="(item, index) in recentChanges" :key="index">{{ item }}</li>
          </ul>

          <div class="profile__row">
            <span>自动入库</span>
            <t-button
              size="extra-small"
              variant="outline"
              :theme="autoIngest ? 'warning' : 'primary'"
              @click="toggleAutoIngest"
            >
              {{ autoIngest ? '停止自动入库' : '开启自动入库' }}
            </t-button>
          </div>
          <p v-if="autoIngest || ingestStats.uploaded" class="wkq-muted profile__stats">
            入库 {{ ingestStats.uploaded }} · 跳过 {{ ingestStats.skipped }} · 失败
            {{ ingestStats.failed }}
          </p>
        </template>

        <p v-if="notice" class="profile__notice">{{ notice }}</p>
        <p v-if="error" class="profile__error">{{ error }}</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.profile__header {
  padding: 12px 16px 4px;
}

.profile__title {
  font-size: 18px;
  margin: 0;
}

.profile__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 0;
  font-size: 14px;
}

.profile__instance {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px;
  border: 1px solid var(--wkq-border);
  border-radius: 10px;
  margin-bottom: 8px;
}

.profile__instance.is-active {
  border-color: var(--wkq-primary);
}

.profile__instance-main {
  display: flex;
  flex-direction: column;
  font-size: 13px;
  gap: 2px;
  min-width: 0;
}

.profile__instance-main span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.profile__instance-actions {
  display: flex;
  gap: 4px;
}

.profile__segmented {
  display: flex;
  border: 1px solid var(--wkq-border);
  border-radius: 999px;
  overflow: hidden;
}

.profile__segmented button {
  border: 0;
  background: transparent;
  padding: 4px 10px;
  font-size: 12px;
  color: var(--wkq-text-secondary);
  cursor: pointer;
}

.profile__segmented button.is-active {
  background: var(--wkq-primary);
  color: #fff;
}

.profile__changes {
  margin: 8px 0 0;
  padding-left: 18px;
  font-size: 12px;
  color: var(--wkq-text-secondary);
  word-break: break-all;
}

.profile__error {
  margin: 8px 0 0;
  font-size: 12px;
  color: #d54941;
}

.profile__notice {
  margin: 8px 0 0;
  font-size: 12px;
  color: #059669;
}

.profile__stats {
  margin: 4px 0 0;
}
</style>
