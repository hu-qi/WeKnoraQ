import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import {
  Conversation,
  ConversationCache,
  type ChatMessage,
  type KnowledgeBase,
} from '@weknoraq/core';
import { platform } from '../platform';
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

  // 会话历史落盘：与实例数据共用 storage 端口但独立 scope，避免互相覆盖。
  const cache = new ConversationCache(platform.createStorage('conversation'));
  let persistTimer: ReturnType<typeof setTimeout> | null = null;

  function persistNow(): void {
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    if (!conversation) return;
    void cache.save(conversation.snapshot());
  }

  /** 流式增量很密集，合并写盘，避免每来一个 token 就落一次盘。 */
  function schedulePersist(): void {
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      persistTimer = null;
      if (conversation) void cache.save(conversation.snapshot());
    }, 400);
  }

  /**
   * 冷启动恢复：读回上次会话。
   * 未完成的流式消息由 core 降级为 error，避免界面永远停在“生成中”。
   */
  async function hydrate(): Promise<void> {
    const session = ensureConversation();
    if (!session) return;
    const snapshot = await cache.load();
    if (!snapshot || snapshot.messages.length === 0) return;
    session.restore(snapshot);
    messages.value = [...session.history];
  }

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
          schedulePersist();
        },
      });
      messages.value = [...session.history];
      persistNow();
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
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    void cache.clear();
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
    hydrate,
    abort,
    reset,
    retry,
    toggleKnowledgeBase,
    setKnowledgeBases,
  };
});
