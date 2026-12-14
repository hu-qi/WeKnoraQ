import { describe, expect, it, vi } from 'vitest';
import {
  HarmonyAdapter,
  TauriAdapter,
  WebAdapter,
  WailsAdapter,
  assertMobileBaseline,
  detectHarmonyDeviceType,
  resolvePlatformAdapter,
} from '@weknoraq/platform';

describe('WebAdapter', () => {
  it('只声明浏览器可用的能力', () => {
    const adapter = new WebAdapter({ storage: null });
    expect(adapter.supports('file-select')).toBe(true);
    expect(adapter.supports('secure-storage')).toBe(false);
    expect(adapter.supports('tray')).toBe(false);
  });

  it('注入 storage 后可完成实例存储读写', async () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    } as unknown as Storage;

    const adapter = new WebAdapter({ storage, namespace: 'test' });
    const instanceStorage = adapter.createInstanceStorage();
    await instanceStorage.write({ version: 1, instances: [{ id: 'a' }] });
    expect(await instanceStorage.read()).toEqual({ version: 1, instances: [{ id: 'a' }] });

    const vault = adapter.createSecretsVault();
    await vault.set('k', 'v');
    expect(await vault.get('k')).toBe('v');
    await vault.delete('k');
    expect(await vault.get('k')).toBeNull();
  });
});

describe('TauriAdapter', () => {
  function buildAdapter() {
    const calls: { command: string; args?: Record<string, unknown> }[] = [];
    const invoke = vi.fn(async (command: string, args?: Record<string, unknown>) => {
      calls.push({ command, args });
      if (command === 'secure_get') return 'token-value';
      if (command === 'window_state') return { isMaximized: true, isFullscreen: false };
      if (command === 'plugin:dialog|open') return ['/tmp/report.pdf'];
      if (command === 'save_file') return '/tmp/out.bin';
      if (command === 'share') return false;
      return null;
    });
    return { adapter: new TauriAdapter({ invoke, version: '0.1.0', platform: 'macos' }), calls };
  }

  it('声明桌面端能力集', () => {
    const { adapter } = buildAdapter();
    expect(adapter.kind).toBe('tauri');
    expect(adapter.supports('tray')).toBe(true);
    expect(adapter.supports('screenshot')).toBe(true);
  });

  it('凭据走 secure_* 命令', async () => {
    const { adapter, calls } = buildAdapter();
    expect(await adapter.secureGet('key')).toBe('token-value');
    await adapter.secureSet('key', 'value');
    await adapter.secureDelete('key');
    expect(calls.map((call) => call.command)).toEqual([
      'secure_get',
      'secure_set',
      'secure_delete',
    ]);
  });

  it('文件选择结果归一化', async () => {
    const { adapter } = buildAdapter();
    const files = await adapter.selectFiles({ multiple: true, accept: ['pdf'] });
    expect(files).toEqual([
      { name: 'report.pdf', size: 0, mimeType: 'application/pdf', uri: '/tmp/report.pdf' },
    ]);
  });

  it('窗口状态字段映射为驼峰', async () => {
    const { adapter } = buildAdapter();
    expect(await adapter.windowState()).toEqual({ isMaximized: true, isFullscreen: false });
  });

  it('导出文件返回落盘路径', async () => {
    const { adapter, calls } = buildAdapter();
    const target = await adapter.saveFile('out.bin', new Uint8Array([1, 2, 3]));
    expect(target).toBe('/tmp/out.bin');
    expect(calls.at(-1)?.args?.bytes).toEqual([1, 2, 3]);
  });

  it('平台不支持的分享返回 false 由前端降级', async () => {
    const { adapter } = buildAdapter();
    expect(await adapter.share({ text: 'hi' })).toBe(false);
  });
});

describe('WailsAdapter', () => {
  it('通过桥接调用 Go 绑定方法名', async () => {
    const calls: string[] = [];
    const adapter = new WailsAdapter({
      bridge: {
        async call(method: string) {
          calls.push(method);
          if (method === 'WindowState') return { isMaximized: false, isFullscreen: true };
          return null;
        },
      },
      platform: 'desktop',
    });

    expect(await adapter.windowState()).toEqual({ isMaximized: false, isFullscreen: true });
    expect(calls).toContain('WindowState');
    expect(adapter.kind).toBe('wails');
  });
});

describe('HarmonyAdapter', () => {
  it('手机与 PC 的能力集不同', () => {
    const phone = new HarmonyAdapter({ bridge: { postMessage: () => {} }, deviceType: 'phone' });
    const pc = new HarmonyAdapter({ bridge: { postMessage: () => {} }, deviceType: 'pc' });
    expect(phone.getPlatform()).toBe('harmony-phone');
    expect(phone.supports('window-control')).toBe(false);
    expect(pc.supports('window-control')).toBe(true);
  });

  it('请求 / 响应协议可完成原生调用', async () => {
    const sent: { id: string; method: string; args: Record<string, unknown> }[] = [];
    const adapter = new HarmonyAdapter({
      bridge: {
        postMessage(message: string) {
          const payload = JSON.parse(message) as {
            id: string;
            method: string;
            args: Record<string, unknown>;
          };
          sent.push(payload);
          queueMicrotask(() => {
            adapter.handleResponse({ id: payload.id, ok: true, data: 'harmony-secret' });
          });
        },
      },
      deviceType: 'phone',
    });

    expect(await adapter.secureGet('token')).toBe('harmony-secret');
    expect(sent[0]?.method).toBe('secure.get');
  });

  it('原生侧报错时 reject', async () => {
    const adapter = new HarmonyAdapter({
      bridge: {
        postMessage(message: string) {
          const payload = JSON.parse(message) as { id: string };
          queueMicrotask(() => {
            adapter.handleResponse({ id: payload.id, ok: false, error: '权限被拒绝' });
          });
        },
      },
      deviceType: 'phone',
    });

    await expect(adapter.secureGet('k')).rejects.toThrow('权限被拒绝');
  });

  it('超时后报错而不是永久挂起', async () => {
    const adapter = new HarmonyAdapter({
      bridge: { postMessage: () => {} },
      deviceType: 'phone',
      timeoutMs: 5,
    });
    await expect(adapter.secureGet('k')).rejects.toThrow(/超时/);
  });
});

describe('resolvePlatformAdapter', () => {
  it('无 window 时降级为 Web', () => {
    expect(resolvePlatformAdapter().kind).toBe('web');
  });

  it('force=web 优先', () => {
    expect(resolvePlatformAdapter({ force: 'web' }).kind).toBe('web');
  });

  it('force=tauri 但缺少桥接时报错', () => {
    expect(() => resolvePlatformAdapter({ force: 'tauri' })).toThrow(/Tauri/);
  });

  it('移动端基线在 Web 之上不可达成（缺少安全存储等）', () => {
    const baseline = assertMobileBaseline(new WebAdapter({ storage: null }));
    expect(baseline.ok).toBe(false);
    expect(baseline.missing).toContain('secure-storage');
  });

  it('鸿蒙设备类型探测有默认值', () => {
    expect(['phone', 'tablet', 'pc']).toContain(detectHarmonyDeviceType());
  });
});
