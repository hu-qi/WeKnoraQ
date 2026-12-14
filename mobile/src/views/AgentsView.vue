<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ENDPOINTS } from '@weknoraq/api-client';
import { useInstanceStore } from '../stores/instance';
import { useChatStore } from '../stores/chat';
import { useI18n } from '../i18n/index';

/**
 * 智能体页：小程序未提供的能力。
 * 移动端支持选择智能体发起对话，复杂编排仍留在桌面端。
 */
const instanceStore = useInstanceStore();
const chat = useChatStore();
const router = useRouter();
const { t } = useI18n();

interface AgentItem {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
}

const agents = ref<readonly AgentItem[]>([]);
const loading = ref(false);
const error = ref<string | null>(null);

async function refresh(): Promise<void> {
  const client = instanceStore.client;
  if (!client) {
    error.value = '请先连接服务';
    return;
  }
  loading.value = true;
  error.value = null;
  try {
    const payload = await client.request<unknown>(ENDPOINTS.agents);
    agents.value = normalizeAgents(payload);
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  } finally {
    loading.value = false;
  }
}

function normalizeAgents(payload: unknown): readonly AgentItem[] {
  if (!payload || typeof payload !== 'object') return [];
  const record = payload as { data?: unknown; items?: unknown };
  const list = Array.isArray(record.data)
    ? record.data
    : Array.isArray(record.items)
      ? record.items
      : [];
  return list
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .filter((item) => typeof item.id === 'string')
    .map((item) => ({
      id: item.id as string,
      name: typeof item.name === 'string' && item.name ? item.name : (item.id as string),
      ...(typeof item.description === 'string' && item.description
        ? { description: item.description }
        : {}),
    }));
}

async function startChat(agent: AgentItem): Promise<void> {
  chat.reset();
  await router.push({ name: 'chat' });
}

onMounted(refresh);
</script>

<template>
  <div class="wkq-page">
    <header class="agents__header">
      <h2 class="agents__title">{{ t('agents.title') }}</h2>
      <t-button size="small" variant="outline" @click="refresh">{{ t('common.retry') }}</t-button>
    </header>

    <div class="wkq-scroll">
      <p v-if="error" class="agents__error">{{ error }}</p>
      <div v-if="loading" class="wkq-empty">{{ t('common.loading') }}</div>
      <div v-else-if="!agents.length" class="wkq-empty">{{ t('agents.empty') }}</div>

      <div v-for="agent in agents" :key="agent.id" class="wkq-card agents__item">
        <div>
          <strong>{{ agent.name }}</strong>
          <p v-if="agent.description" class="wkq-muted">{{ agent.description }}</p>
        </div>
        <t-button size="extra-small" theme="primary" variant="outline" @click="startChat(agent)">
          {{ t('agents.start') }}
        </t-button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.agents__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px 4px;
}

.agents__title {
  font-size: 18px;
  margin: 0;
}

.agents__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.agents__item p {
  margin: 4px 0 0;
}

.agents__error {
  color: #d54941;
  font-size: 13px;
}
</style>
