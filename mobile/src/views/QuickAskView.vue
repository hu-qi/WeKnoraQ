<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Conversation } from '@weknoraq/core';
import { useInstanceStore } from '../stores/instance';
import { useI18n } from '../i18n/index';
import { platform } from '../platform';

/**
 * 快捷问答浮窗（桌面端 Cmd/Ctrl+Shift+Space 唤起）。
 *
 * 刻意做窄：一个输入、一个答案、一个「在完整应用中打开」。
 * 需要流式与引用时用户会去主窗口，这里追求“唤起即可问”。
 */
const instanceStore = useInstanceStore();
const { t } = useI18n();

const query = ref('');
const answer = ref('');
const busy = ref(false);
const error = ref<string | null>(null);
const inputRef = ref<HTMLTextAreaElement | null>(null);

onMounted(async () => {
  if (!instanceStore.instances.length) await instanceStore.bootstrap();
  inputRef.value?.focus();
});

async function ask(): Promise<void> {
  const trimmed = query.value.trim();
  if (!trimmed || busy.value) return;
  const client = instanceStore.client;
  if (!client) {
    error.value = '尚未连接服务';
    return;
  }

  busy.value = true;
  error.value = null;
  answer.value = '';
  try {
    const conversation = new Conversation({ client });
    const message = await conversation.send({ query: trimmed, stream: true });
    answer.value = message.content;
    if (message.status === 'error') error.value = message.error ?? '回答失败';
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  } finally {
    busy.value = false;
  }
}

async function openInApp(): Promise<void> {
  const opened = await platform.openWindow?.({
    label: 'main',
    title: 'WeKnoraQ',
    route: '#/chat',
    width: 1200,
    height: 820,
  });
  if (!opened && typeof window !== 'undefined') {
    window.location.hash = '#/chat';
  }
}

async function close(): Promise<void> {
  await platform.toggleQuickAsk?.();
}

defineExpose({ ask });
</script>

<template>
  <div class="quick">
    <div class="quick__bar" data-tauri-drag-region>
      <span class="quick__title">{{ t('chat.placeholder') }}</span>
      <button class="quick__close" type="button" @click="close">✕</button>
    </div>

    <div class="quick__body">
      <textarea
        ref="inputRef"
        v-model="query"
        class="quick__input"
        rows="2"
        :placeholder="t('chat.placeholder')"
        @keydown.enter.exact.prevent="ask"
      />
      <div class="quick__actions">
        <button class="quick__button" type="button" :disabled="busy || !query.trim()" @click="ask">
          {{ busy ? t('chat.streaming') : t('chat.send') }}
        </button>
        <button class="quick__link" type="button" @click="openInApp">
          在完整应用中打开
        </button>
      </div>

      <p v-if="error" class="quick__error">{{ error }}</p>
      <p v-else-if="answer" class="quick__answer">{{ answer }}</p>
    </div>
  </div>
</template>

<style scoped>
.quick {
  display: flex;
  flex-direction: column;
  height: 100vh;
  background: var(--wkq-surface, #fff);
  border-radius: 12px;
  overflow: hidden;
}

.quick__bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
  border-bottom: 1px solid var(--wkq-border, #e7e7e7);
  -webkit-app-region: drag;
}

.quick__title {
  font-size: 12px;
  color: var(--wkq-text-secondary, #7a7a7a);
}

.quick__close {
  -webkit-app-region: no-drag;
  border: 0;
  background: transparent;
  cursor: pointer;
  font-size: 12px;
  color: var(--wkq-text-secondary, #7a7a7a);
}

.quick__body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 8px 10px 10px;
  gap: 6px;
}

.quick__input {
  width: 100%;
  resize: none;
  border: 1px solid var(--wkq-border, #e7e7e7);
  border-radius: 8px;
  padding: 6px 8px;
  font-size: 13px;
  font-family: inherit;
}

.quick__actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.quick__button {
  border: 0;
  background: var(--wkq-primary, #0052d9);
  color: #fff;
  border-radius: 8px;
  padding: 5px 12px;
  font-size: 12px;
  cursor: pointer;
}

.quick__button:disabled {
  opacity: 0.5;
  cursor: default;
}

.quick__link {
  border: 0;
  background: transparent;
  color: var(--wkq-primary, #0052d9);
  font-size: 12px;
  cursor: pointer;
}

.quick__answer {
  margin: 0;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  font-size: 13px;
  line-height: 1.5;
  white-space: pre-wrap;
}

.quick__error {
  margin: 0;
  font-size: 12px;
  color: #d54941;
}
</style>
