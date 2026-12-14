<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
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
</style>
