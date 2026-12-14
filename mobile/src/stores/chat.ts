import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { Conversation, type ChatMessage, type KnowledgeBase } from '@weknoraq/core';
import { useInstanceStore } from './instance';

/**
 * 对话 store：包装 core 的 Conversation 状态机。
 * 关键差异（相对微信小程序）：增量流式渲染、引用溯源、失败可重试。
 */
export const useChatStore = defineStore('chat', () => {
  const instanceStore = useInstanceStore();

  const messages = ref<readonly ChatMessage[]>([]);
  const streaming = ref(false);
  const error = ref<string | null>(null);
  const selectedKnowledgeBaseIds = ref<readonly string[]>([]);
  const knowledgeBases = ref<readonly KnowledgeBase[]>([]);

  let conversation: Conversation | null = null;

  const canSend = computed(() => Boolean(instanceStore.client) && !streaming.value);

  function ensureConversation(): Conversation | null {
    const http = instanceStore.client;
    if (!http) return null;
    if (!conversation) {
      conversation = new Conversation({ client: http });
    }
    return conversation;
  }

  async function send(query: string): Promise<void> {
    const trimmed = query.trim();
    if (!trimmed || streaming.value) return;
    const session = ensureConversation();
    if (!session) {
      error.value = '尚未连接服务，请先在“我的 → 服务连接”中配置';
      return;
    }

    error.value = null;
    streaming.value = true;
    try {
      await session.send({
        query: trimmed,
        ...(selectedKnowledgeBaseIds.value.length
          ? { knowledgeBaseIds: selectedKnowledgeBaseIds.value }
          : {}),
        onUpdate: (next) => {
          messages.value = [...next];
        },
      });
      messages.value = [...session.history];
      const last = session.history[session.history.length - 1];
      if (last?.status === 'error') {
        error.value = last.error ?? '对话失败';
      }
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause);
    } finally {
      streaming.value = false;
    }
  }

  function abort(): void {
    conversation?.abort();
    streaming.value = false;
  }

  function reset(): void {
    conversation?.reset();
    messages.value = [];
    error.value = null;
  }

  function toggleKnowledgeBase(id: string): void {
    selectedKnowledgeBaseIds.value = selectedKnowledgeBaseIds.value.includes(id)
      ? selectedKnowledgeBaseIds.value.filter((item) => item !== id)
      : [...selectedKnowledgeBaseIds.value, id];
  }

  function setKnowledgeBases(list: readonly KnowledgeBase[]): void {
    knowledgeBases.value = list;
  }

  function retry(): void {
    const query = conversation?.lastRetryableQuery();
    if (query) void send(query);
  }

  return {
    messages,
    streaming,
    error,
    knowledgeBases,
    selectedKnowledgeBaseIds,
    canSend,
    send,
    abort,
    reset,
    retry,
    toggleKnowledgeBase,
    setKnowledgeBases,
  };
});
