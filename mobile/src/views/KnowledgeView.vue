<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import {
  KnowledgeService,
  uploadFileList,
  uploadPickedFiles,
  type KnowledgeBase,
  type UploadOutcome,
} from '@weknoraq/core';
import { useInstanceStore } from '../stores/instance';
import { useChatStore } from '../stores/chat';
import { useI18n } from '../i18n/index';
import { platform } from '../platform';

/**
 * 知识库页：列表 / URL 导入 / 文件上传（文件、相册、拍照）。
 * 移动端的定位是知识消费 + 采集，因此这里只保留轻量操作，不做模型与 RAG 调参。
 */
const instanceStore = useInstanceStore();
const chat = useChatStore();
const { t } = useI18n();

const items = ref<readonly KnowledgeBase[]>([]);
const loading = ref(false);
const error = ref<string | null>(null);
const importUrl = ref('');
const importing = ref(false);
const showImport = ref(false);

function service(): KnowledgeService | null {
  const client = instanceStore.client;
  return client ? new KnowledgeService({ client }) : null;
}

async function refresh(): Promise<void> {
  const svc = service();
  if (!svc) {
    error.value = '请先连接服务';
    return;
  }
  loading.value = true;
  error.value = null;
  try {
    items.value = await svc.list();
    chat.setKnowledgeBases(items.value);
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  } finally {
    loading.value = false;
  }
}

async function submitImport(): Promise<void> {
  const svc = service();
  if (!svc || !importUrl.value.trim()) return;
  importing.value = true;
  error.value = null;
  try {
    await svc.importUrl(items.value[0]?.id ?? '', importUrl.value.trim());
    importUrl.value = '';
    showImport.value = false;
    await refresh();
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  } finally {
    importing.value = false;
  }
}

const uploading = ref(false);
const feedback = ref<string | null>(null);

function reportOutcome(outcome: UploadOutcome): void {
  if (outcome.uploaded.length) {
    feedback.value = `已上传 ${outcome.uploaded.length} 个文件`;
  }
  if (outcome.skipped.length) {
    error.value = `当前平台无法读取这些文件：${outcome.skipped.join('、')}`;
  }
  if (outcome.failed.length) {
    error.value = outcome.failed.map((item) => `${item.name}: ${item.error}`).join('；');
  }
}

async function pickAndUpload(): Promise<void> {
  const svc = service();
  const kbId = items.value[0]?.id;
  if (!svc) {
    error.value = '请先连接服务';
    return;
  }
  if (!kbId) {
    error.value = '请先创建或选择一个知识库';
    return;
  }

  uploading.value = true;
  error.value = null;
  feedback.value = null;
  try {
    // 完整链路：选文件 → 原生读字节（Tauri/鸿蒙/Wails）或浏览器直读 → 上传。
    const outcome = await uploadPickedFiles({
      platform,
      service: svc,
      knowledgeBaseId: kbId,
      pick: { multiple: true },
    });
    reportOutcome(outcome);
    if (outcome.uploaded.length) await refresh();
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  } finally {
    uploading.value = false;
  }
}

/** 系统级拖放：Tauri 给路径（再 readFile），浏览器直接给字节，统一走 uploadFileList。 */
async function handleDrop(files: readonly { name: string }[]): Promise<void> {
  const svc = service();
  const kbId = items.value[0]?.id;
  if (!svc || !kbId) {
    error.value = '请先连接服务并选择一个知识库';
    return;
  }
  if (!files.length) return;

  uploading.value = true;
  error.value = null;
  feedback.value = null;
  try {
    const outcome = await uploadFileList({
      platform,
      service: svc,
      knowledgeBaseId: kbId,
      files: files as readonly Parameters<typeof uploadFileList>[0]['files'][number][],
    });
    reportOutcome(outcome);
    if (outcome.uploaded.length) await refresh();
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  } finally {
    uploading.value = false;
  }
}

let stopDrop: (() => void | Promise<void>) | null = null;

onMounted(async () => {
  await refresh();
  stopDrop =
    (await platform.onFileDrop?.((files) => {
      void handleDrop(files);
    })) ?? null;
});

onUnmounted(() => {
  void stopDrop?.();
});

onMounted(refresh);
</script>

<template>
  <div class="wkq-page">
    <header class="kb__header">
      <h2 class="kb__title">{{ t('knowledge.title') }}</h2>
      <div class="kb__actions">
        <t-button size="small" variant="outline" @click="showImport = !showImport">
          {{ t('knowledge.import') }}
        </t-button>
        <t-button size="small" variant="outline" :loading="uploading" @click="pickAndUpload">
          {{ t('knowledge.upload') }}
        </t-button>
      </div>
    </header>

    <div v-if="showImport" class="wkq-card">
      <t-input
        v-model="importUrl"
        :placeholder="t('knowledge.importPlaceholder')"
        clearable
        :label="t('knowledge.importTitle')"
      />
      <t-button
        theme="primary"
        size="small"
        block
        :loading="importing"
        :disabled="!importUrl.trim()"
        @click="submitImport"
      >
        {{ t('knowledge.importSubmit') }}
      </t-button>
    </div>

    <div class="wkq-scroll">
      <p v-if="error" class="kb__error">{{ error }}</p>
      <div v-if="loading" class="wkq-empty">{{ t('common.loading') }}</div>
      <div v-else-if="!items.length" class="wkq-empty">{{ t('knowledge.empty') }}</div>

      <div v-for="kb in items" :key="kb.id" class="wkq-card kb__item">
        <div class="kb__item-main">
          <strong>{{ kb.name }}</strong>
          <p v-if="kb.description" class="wkq-muted">{{ kb.description }}</p>
        </div>
        <div class="kb__item-side">
          <span v-if="kb.documentCount !== undefined" class="wkq-muted">
            {{ kb.documentCount }}
          </span>
          <t-button size="extra-small" variant="text" @click="chat.toggleKnowledgeBase(kb.id)">
            {{ chat.selectedKnowledgeBaseIds.includes(kb.id) ? '✓' : '+' }}
          </t-button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.kb__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px 4px;
}

.kb__title {
  font-size: 18px;
  margin: 0;
}

.kb__actions {
  display: flex;
  gap: 8px;
}

.kb__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.kb__item-main p {
  margin: 4px 0 0;
}

.kb__item-side {
  display: flex;
  align-items: center;
  gap: 6px;
}

.kb__error {
  color: #d54941;
  font-size: 13px;
  margin: 0 0 8px;
}
</style>
