<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue';
import { useChatStore } from '../stores/chat';
import { useInstanceStore } from '../stores/instance';
import { useI18n } from '../i18n/index';
import MarkdownView from '../components/MarkdownView.vue';
import type { KnowledgeBase } from '@weknoraq/core';

/**
 * 对话页：真实增量流式渲染（小程序是收完整响应后解析），
 * 并支持引用溯源与失败重试。
 */
const chat = useChatStore();
const instanceStore = useInstanceStore();
const { t } = useI18n();

const draft = ref('');
const showKbPicker = ref(false);
const scrollRef = ref<HTMLElement | null>(null);

async function scrollToBottom(): Promise<void> {
  await nextTick();
  const element = scrollRef.value;
  if (element) element.scrollTop = element.scrollHeight;
}

watch(
  () => chat.messages,
  () => void scrollToBottom(),
  { deep: true },
);

async function loadKnowledgeBases(): Promise<void> {
  const client = instanceStore.client;
  if (!client) return;
  try {
    const { KnowledgeService } = await import('@weknoraq/core');
    const service = new KnowledgeService({ client });
    const list: readonly KnowledgeBase[] = await service.list();
    chat.setKnowledgeBases(list);
  } catch {
    // 知识库不可用时不影响纯对话，静默降级
  }
}

onMounted(async () => {
  await chat.hydrate();
  await loadKnowledgeBases();
});

async function send(): Promise<void> {
  const text = draft.value;
  if (!text.trim() || chat.streaming) return;
  draft.value = '';
  await chat.send(text);
}

function toggleKb(id: string): void {
  chat.toggleKnowledgeBase(id);
}
</script>

<template>
  <div class="wkq-page chat">
    <header class="chat__header">
      <div class="chat__title">
        <strong>{{ instanceStore.activeInstance?.name ?? t('app.title') }}</strong>
        <span class="wkq-muted">{{
          chat.selectedKnowledgeBaseIds.length
            ? `${chat.selectedKnowledgeBaseIds.length} KB`
            : t('chat.selectKb')
        }}</span>
      </div>
      <button class="chat__kb-button" type="button" @click="showKbPicker = !showKbPicker">
        {{ t('chat.selectKb') }}
      </button>
    </header>

    <div v-if="showKbPicker" class="chat__kb-panel">
      <p v-if="!chat.knowledgeBases.length" class="wkq-muted">{{ t('knowledge.empty') }}</p>
      <label v-for="kb in chat.knowledgeBases" :key="kb.id" class="chat__kb-item">
        <input
          type="checkbox"
          :checked="chat.selectedKnowledgeBaseIds.includes(kb.id)"
          @change="toggleKb(kb.id)"
        />
        <span>{{ kb.name }}</span>
        <span v-if="kb.documentCount !== undefined" class="wkq-muted">
          {{ kb.documentCount }} {{ t('knowledge.documents') }}
        </span>
      </label>
    </div>

    <div ref="scrollRef" class="chat__scroll">
      <div v-if="!chat.messages.length" class="wkq-empty">{{ t('chat.empty') }}</div>

      <div
        v-for="message in chat.messages"
        :key="message.id"
        class="chat__row"
        :class="`is-${message.role}`"
      >
        <div class="chat__bubble" :class="{ 'is-error': message.status === 'error' }">
          <MarkdownView v-if="message.role === 'assistant'" :source="message.content" />
          <p v-else class="chat__user-text">{{ message.content }}</p>

          <div v-if="message.status === 'streaming'" class="chat__streaming">
            <span class="chat__dot" /><span class="chat__dot" /><span class="chat__dot" />
            <span class="wkq-muted">{{ t('chat.streaming') }}</span>
          </div>

          <p v-if="message.status === 'error'" class="chat__error">
            {{ message.error }}
            <button type="button" class="chat__retry" @click="chat.retry()">
              {{ t('chat.retry') }}
            </button>
          </p>

          <details v-if="message.references.length" class="chat__refs">
            <summary>{{ t('chat.references') }} ({{ message.references.length }})</summary>
            <ul>
              <li v-for="reference in message.references" :key="reference.id">
                <a
                  v-if="reference.url"
                  :href="reference.url"
                  target="_blank"
                  rel="noreferrer"
                  >{{ reference.title }}</a
                >
                <span v-else>{{ reference.title }}</span>
                <span v-if="reference.snippet" class="wkq-muted"> — {{ reference.snippet }}</span>
              </li>
            </ul>
          </details>
        </div>
      </div>
    </div>

    <p v-if="chat.error" class="chat__error-bar">{{ chat.error }}</p>

    <footer class="chat__composer">
      <textarea
        v-model="draft"
        class="chat__input"
        rows="1"
        :placeholder="t('chat.placeholder')"
        @keydown.enter.exact.prevent="send"
      />
      <t-button
        v-if="chat.streaming"
        theme="default"
        size="small"
        variant="outline"
        @click="chat.abort()"
      >
        {{ t('chat.stop') }}
      </t-button>
      <t-button v-else theme="primary" size="small" :disabled="!draft.trim()" @click="send">
        {{ t('chat.send') }}
      </t-button>
    </footer>
  </div>
</template>

<style scoped>
.chat {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.chat__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 16px;
  border-bottom: 1px solid var(--wkq-border);
  background: var(--wkq-surface);
}

.chat__title {
  display: flex;
  flex-direction: column;
  font-size: 14px;
  gap: 2px;
}

.chat__kb-button {
  border: 1px solid var(--wkq-border);
  background: transparent;
  color: var(--wkq-text-secondary);
  border-radius: 999px;
  padding: 5px 12px;
  font-size: 12px;
  cursor: pointer;
}

.chat__kb-panel {
  padding: 8px 16px;
  background: var(--wkq-surface);
  border-bottom: 1px solid var(--wkq-border);
  max-height: 40%;
  overflow-y: auto;
}

.chat__kb-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 0;
  font-size: 14px;
  border-bottom: 1px solid var(--wkq-border);
}

.chat__scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  padding: 12px 16px 20px;
}

.chat__row {
  display: flex;
  margin-bottom: 12px;
}

.chat__row.is-user {
  justify-content: flex-end;
}

.chat__bubble {
  max-width: 88%;
  background: var(--wkq-surface);
  border: 1px solid var(--wkq-border);
  border-radius: 12px;
  padding: 10px 12px;
}

.chat__row.is-user .chat__bubble {
  background: var(--wkq-primary);
  border-color: var(--wkq-primary);
  color: #fff;
}

.chat__bubble.is-error {
  border-color: #d54941;
}

.chat__user-text {
  margin: 0;
  white-space: pre-wrap;
  font-size: 15px;
}

.chat__streaming {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 6px;
}

.chat__dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--wkq-primary);
  animation: blink 1.2s infinite;
}

.chat__dot:nth-child(2) {
  animation-delay: 0.2s;
}

.chat__dot:nth-child(3) {
  animation-delay: 0.4s;
}

@keyframes blink {
  0%,
  100% {
    opacity: 0.25;
  }
  50% {
    opacity: 1;
  }
}

.chat__error {
  margin: 6px 0 0;
  font-size: 13px;
  color: #d54941;
}

.chat__retry {
  border: 0;
  background: transparent;
  color: var(--wkq-primary);
  font-size: 13px;
  cursor: pointer;
  padding: 0 4px;
}

.chat__refs {
  margin-top: 8px;
  font-size: 12px;
  color: var(--wkq-text-secondary);
}

.chat__refs ul {
  margin: 6px 0 0;
  padding-left: 16px;
}

.chat__error-bar {
  margin: 0;
  padding: 6px 16px;
  font-size: 12px;
  color: #d54941;
}

.chat__composer {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  padding: 8px 12px calc(8px + var(--wkq-safe-bottom));
  border-top: 1px solid var(--wkq-border);
  background: var(--wkq-surface);
}

.chat__input {
  flex: 1;
  resize: none;
  max-height: 120px;
  border: 1px solid var(--wkq-border);
  border-radius: 10px;
  padding: 8px 10px;
  font-size: 15px;
  font-family: inherit;
  background: var(--wkq-bg);
  color: var(--wkq-text);
}

.chat__input:focus {
  outline: 2px solid rgba(0, 82, 217, 0.25);
}
</style>
