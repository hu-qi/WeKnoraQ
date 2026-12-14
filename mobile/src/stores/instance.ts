import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import {
  InstanceRegistry,
  WeKnoraHttpClient,
  type WeKnoraInstance,
  normalizeServerUrl,
} from '@weknoraq/api-client';
import { platform } from '../platform';

/**
 * 服务实例管理（多实例 + 加密凭据）。
 * 这是“对齐并超越微信小程序”的第一项能力：小程序只支持单实例。
 */
export const useInstanceStore = defineStore('instance', () => {
  const registry = new InstanceRegistry({
    storage: platform.createInstanceStorage(),
    vault: platform.createSecretsVault(),
  });

  const instances = ref<readonly WeKnoraInstance[]>([]);
  const activeId = ref<string | null>(null);
  const bootstrapped = ref(false);
  const error = ref<string | null>(null);
  const credential = ref<string | null>(null);

  const activeInstance = computed(
    () => instances.value.find((item) => item.id === activeId.value) ?? null,
  );
  const hasInstance = computed(() => instances.value.length > 0 && activeInstance.value !== null);

  const client = computed(() => {
    const instance = activeInstance.value;
    if (!instance) return null;
    return new WeKnoraHttpClient({
      baseUrl: instance.serverUrl,
      credential: credential.value,
      tenantId: instance.tenantId ?? null,
    });
  });

  async function bootstrap(): Promise<void> {
    if (bootstrapped.value) return;
    instances.value = await registry.load();
    activeId.value = registry.activeId();
    if (activeId.value) {
      credential.value = await registry.credentialOf(activeId.value);
    }
    bootstrapped.value = true;
  }

  async function add(input: {
    serverUrl: string;
    name?: string;
    authType: 'password' | 'api-key';
    apiKey?: string;
    tenantId?: string;
  }): Promise<WeKnoraInstance> {
    error.value = null;
    try {
      const created = await registry.add({
        serverUrl: normalizeServerUrl(input.serverUrl),
        authType: input.authType,
        ...(input.name ? { name: input.name } : {}),
        ...(input.apiKey ? { apiKey: input.apiKey } : {}),
        ...(input.tenantId ? { tenantId: input.tenantId } : {}),
      });
      instances.value = registry.list();
      activeId.value = registry.activeId();
      credential.value = await registry.credentialOf(created.id);
      return created;
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause);
      throw cause;
    }
  }

  async function activate(id: string): Promise<void> {
    await registry.activate(id);
    activeId.value = id;
    credential.value = await registry.credentialOf(id);
  }

  async function remove(id: string): Promise<void> {
    await registry.remove(id);
    instances.value = registry.list();
    activeId.value = registry.activeId();
    credential.value = activeId.value ? await registry.credentialOf(activeId.value) : null;
  }

  async function verifyConnection(): Promise<{ ok: boolean; message: string }> {
    const http = client.value;
    if (!http) return { ok: false, message: '请先配置服务地址' };
    try {
      await http.request('/api/v1/health');
      return { ok: true, message: '连接成功' };
    } catch (cause) {
      return { ok: false, message: cause instanceof Error ? cause.message : String(cause) };
    }
  }

  return {
    instances,
    activeId,
    activeInstance,
    hasInstance,
    client,
    error,
    bootstrap,
    add,
    activate,
    remove,
    verifyConnection,
  };
});
