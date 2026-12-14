<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from '../i18n/index';

/**
 * 移动端布局：单列内容 + 底部导航。
 * 鸿蒙平板/鸿蒙 PC 由 deviceType 决定是否切到双列，这里先统一单列，
 * 宽屏由 CSS 媒体查询渐进增强（见 .wkq-layout 的 @media）。
 */
const route = useRoute();
const router = useRouter();
const { t } = useI18n();

interface TabItem {
  readonly key: string;
  readonly label: string;
  readonly icon: string;
  readonly route: string;
}

const tabs: readonly TabItem[] = [
  { key: 'chat', label: t('nav.chat'), icon: '💬', route: 'chat' },
  { key: 'knowledge', label: t('nav.knowledge'), icon: '📚', route: 'knowledge' },
  { key: 'agents', label: t('nav.agents'), icon: '🤖', route: 'agents' },
  { key: 'profile', label: t('nav.profile'), icon: '👤', route: 'profile' },
];

const activeTab = computed(() => (route.meta.tab as string | undefined) ?? 'chat');

function go(tab: TabItem): void {
  if (tab.key === activeTab.value) return;
  void router.push({ name: tab.route });
}
</script>

<template>
  <div class="wkq-page wkq-layout">
    <main class="wkq-content">
      <router-view />
    </main>

    <nav class="wkq-tabbar" role="tablist">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        class="wkq-tabbar__item"
        :class="{ 'is-active': tab.key === activeTab }"
        :aria-selected="tab.key === activeTab"
        role="tab"
        type="button"
        @click="go(tab)"
      >
        <span class="wkq-tabbar__icon" aria-hidden="true">{{ tab.icon }}</span>
        <span class="wkq-tabbar__label">{{ tab.label }}</span>
      </button>
    </nav>
  </div>
</template>

<style scoped>
.wkq-layout {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--wkq-bg);
}

.wkq-content {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.wkq-tabbar {
  display: flex;
  border-top: 1px solid var(--wkq-border);
  background: var(--wkq-surface);
  padding-bottom: var(--wkq-safe-bottom);
}

.wkq-tabbar__item {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 8px 0 6px;
  background: transparent;
  border: 0;
  color: var(--wkq-text-secondary);
  font-size: 11px;
  cursor: pointer;
}

.wkq-tabbar__item.is-active {
  color: var(--wkq-primary);
}

.wkq-tabbar__icon {
  font-size: 20px;
  line-height: 1;
}

/* 鸿蒙 PC / 平板：内容限宽，避免长行 */
@media (min-width: 900px) {
  .wkq-content > :deep(*) {
    max-width: 860px;
    margin: 0 auto;
  }
}
</style>
