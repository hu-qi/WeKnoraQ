import { describe, expect, it } from 'vitest';
import {
  InstanceRegistry,
  InstanceValidationError,
  createMemoryStorage,
  createMemoryVault,
  normalizeServerUrl,
  secretRefFor,
} from '@weknoraq/api-client';

describe('normalizeServerUrl', () => {
  it('补齐 https 并去掉尾部斜杠', () => {
    expect(normalizeServerUrl('weknora.example.com/')).toBe('https://weknora.example.com');
    expect(normalizeServerUrl('  https://weknora.example.com//  ')).toBe('https://weknora.example.com');
  });

  it('本地地址默认 http', () => {
    expect(normalizeServerUrl('localhost:8080')).toBe('http://localhost:8080');
    expect(normalizeServerUrl('127.0.0.1:8080/api')).toBe('http://127.0.0.1:8080/api');
  });

  it('保留子路径（反向代理场景）', () => {
    expect(normalizeServerUrl('https://example.com/weknora/')).toBe('https://example.com/weknora');
  });

  it('拒绝非法协议与内嵌凭据', () => {
    expect(() => normalizeServerUrl('ftp://example.com')).toThrow(InstanceValidationError);
    expect(() => normalizeServerUrl('https://user:pass@example.com')).toThrow(InstanceValidationError);
    expect(() => normalizeServerUrl('https://example.com/?a=1')).toThrow(InstanceValidationError);
    expect(() => normalizeServerUrl('   ')).toThrow(InstanceValidationError);
  });
});

describe('InstanceRegistry', () => {
  const build = () => {
    const storage = createMemoryStorage();
    const vault = createMemoryVault();
    const registry = new InstanceRegistry({ storage, vault, idFactory: () => 'inst_test' });
    return { registry, storage, vault };
  };

  it('新增实例后成为默认实例', async () => {
    const { registry } = build();
    await registry.load();
    const created = await registry.add({
      serverUrl: 'https://a.example.com',
      authType: 'api-key',
      apiKey: 'sk-a',
    });
    expect(created.id).toBe('inst_test');
    expect(created.isDefault).toBe(true);
    expect(registry.activeId()).toBe('inst_test');
    expect(await registry.active()).toMatchObject({ serverUrl: 'https://a.example.com' });
  });

  it('凭据只进 vault，不进入持久化文档', async () => {
    const { registry, storage } = build();
    await registry.load();
    await registry.add({ serverUrl: 'https://a.example.com', authType: 'api-key', apiKey: 'sk-secret' });

    const persisted = (await storage.read()) as { instances: Record<string, unknown>[] };
    const serialized = JSON.stringify(persisted);
    expect(serialized).not.toContain('sk-secret');
    expect(persisted.instances[0]?.secretRef).toBe(secretRefFor('inst_test'));
    expect(await registry.credentialOf('inst_test')).toBe('sk-secret');
  });

  it('重复服务地址被拒绝', async () => {
    const { registry } = build();
    await registry.load();
    await registry.add({ serverUrl: 'https://a.example.com', authType: 'api-key', apiKey: 'k' });
    await expect(
      registry.add({ serverUrl: 'a.example.com', authType: 'api-key', apiKey: 'k2' }),
    ).rejects.toThrow(/已存在/);
  });

  it('重新加载后实例与凭据仍可恢复', async () => {
    const storage = createMemoryStorage();
    const vault = createMemoryVault();
    const first = new InstanceRegistry({ storage, vault, idFactory: () => 'inst_a' });
    await first.load();
    await first.add({ serverUrl: 'https://a.example.com', authType: 'password', password: 'p@ss' });

    const second = new InstanceRegistry({ storage, vault });
    const list = await second.load();
    expect(list).toHaveLength(1);
    expect(second.activeId()).toBe('inst_a');
    expect(await second.credentialOf('inst_a')).toBe('p@ss');
  });

  it('删除实例时同步清理凭据并切换默认', async () => {
    const storage = createMemoryStorage();
    const vault = createMemoryVault();
    let seq = 0;
    const registry = new InstanceRegistry({
      storage,
      vault,
      idFactory: () => `inst_${++seq}`,
    });
    await registry.load();
    const a = await registry.add({ serverUrl: 'https://a.example.com', authType: 'api-key', apiKey: 'ka' });
    const b = await registry.add({ serverUrl: 'https://b.example.com', authType: 'api-key', apiKey: 'kb' });

    await registry.remove(a.id);
    expect(registry.list().map((item) => item.id)).toEqual([b.id]);
    expect(registry.activeId()).toBe(b.id);
    expect(await registry.credentialOf(a.id)).toBeNull();
  });

  it('损坏的持久化数据被安全忽略', async () => {
    const storage = createMemoryStorage({ version: 1, activeId: 42, instances: [{ id: 1 }] });
    const registry = new InstanceRegistry({ storage, vault: createMemoryVault() });
    expect(await registry.load()).toEqual([]);
    expect(registry.activeId()).toBeNull();
  });
});
