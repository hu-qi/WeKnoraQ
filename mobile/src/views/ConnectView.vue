<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useInstanceStore } from '../stores/instance';
import { useI18n } from '../i18n/index';

/**
 * 连接页：服务地址 + 鉴权。既支持 API Key（等同小程序），
 * 也支持账号登录形态，为后续账号体系留出扩展位。
 */
const router = useRouter();
const store = useInstanceStore();
const { t } = useI18n();

const serverUrl = ref('');
const name = ref('');
const authType = ref<'api-key' | 'password'>('api-key');
const secret = ref('');
const testing = ref(false);
const feedback = ref<{ ok: boolean; message: string } | null>(null);

const canSubmit = computed(() => serverUrl.value.trim().length > 0 && secret.value.length > 0);

async function submit(): Promise<void> {
  if (!canSubmit.value) return;
  feedback.value = null;
  try {
    const instance = await store.add({
      serverUrl: serverUrl.value.trim(),
      authType: authType.value,
      apiKey: secret.value,
      ...(name.value.trim() ? { name: name.value.trim() } : {}),
    });
    const check = await store.verifyConnection();
    feedback.value = check;
    if (check.ok) {
      await store.activate(instance.id);
      await router.replace({ name: 'chat' });
    }
  } catch (cause) {
    feedback.value = {
      ok: false,
      message: cause instanceof Error ? cause.message : String(cause),
    };
  }
}

async function testConnection(): Promise<void> {
  testing.value = true;
  try {
    if (canSubmit.value) {
      await store.add({
        serverUrl: serverUrl.value.trim(),
        authType: authType.value,
        apiKey: secret.value,
        ...(name.value.trim() ? { name: name.value.trim() } : {}),
      });
    }
    const check = await store.verifyConnection();
    feedback.value = check;
  } finally {
    testing.value = false;
  }
}
</script>

<template>
  <div class="wkq-page connect">
    <div class="wkq-scroll">
      <header class="connect__hero">
        <h1 class="connect__title">{{ t('connect.title') }}</h1>
        <p class="wkq-muted">{{ t('connect.subtitle') }}</p>
      </header>

      <div class="wkq-card">
        <t-input
          v-model="serverUrl"
          :label="t('connect.serverUrl')"
          :placeholder="t('connect.serverPlaceholder')"
          clearable
        />
        <t-input
          v-model="name"
          :label="t('connect.name')"
          placeholder="Assistant / 公司知识库 / …"
          clearable
        />

        <div class="connect__auth">
          <span class="connect__auth-label">{{ t('connect.authType') }}</span>
          <div class="connect__segmented" role="radiogroup">
            <button
              type="button"
              role="radio"
              :aria-checked="authType === 'api-key'"
              :class="{ 'is-active': authType === 'api-key' }"
              @click="authType = 'api-key'"
            >
              API Key
            </button>
            <button
              type="button"
              role="radio"
              :aria-checked="authType === 'password'"
              :class="{ 'is-active': authType === 'password' }"
              @click="authType = 'password'"
            >
              {{ t('connect.password') }}
            </button>
          </div>
        </div>

        <t-input
          v-model="secret"
          :label="authType === 'api-key' ? t('connect.apiKey') : t('connect.password')"
          :placeholder="
            authType === 'api-key' ? t('connect.apiKeyPlaceholder') : t('connect.passwordPlaceholder')
          "
          type="password"
          clearable
        />
      </div>

      <p v-if="feedback" class="connect__feedback" :class="feedback.ok ? 'is-ok' : 'is-error'">
        {{ feedback.ok ? t('connect.success') : `${t('connect.failed')}: ${feedback.message}` }}
      </p>

      <div class="connect__actions">
        <t-button theme="primary" block :disabled="!canSubmit" :loading="testing" @click="submit">
          {{ t('connect.submit') }}
        </t-button>
        <t-button theme="default" variant="outline" block :loading="testing" @click="testConnection">
          {{ t('connect.test') }}
        </t-button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.connect__hero {
  margin: 8px 0 16px;
}

.connect__title {
  font-size: 22px;
  margin: 0 0 6px;
}

.connect__auth {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 0;
  gap: 12px;
}

.connect__auth-label {
  font-size: 14px;
  color: var(--wkq-text-secondary);
}

.connect__segmented {
  display: flex;
  border: 1px solid var(--wkq-border);
  border-radius: 999px;
  overflow: hidden;
}

.connect__segmented button {
  border: 0;
  background: transparent;
  padding: 6px 14px;
  font-size: 13px;
  color: var(--wkq-text-secondary);
  cursor: pointer;
}

.connect__segmented button.is-active {
  background: var(--wkq-primary);
  color: #fff;
}

.connect__feedback {
  margin: 0 0 12px;
  font-size: 13px;
}

.connect__feedback.is-ok {
  color: #059669;
}

.connect__feedback.is-error {
  color: #d54941;
}

.connect__actions {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
</style>
