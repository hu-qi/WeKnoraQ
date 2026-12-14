/**
 * Wails 适配器：保留官方桌面端（cmd/desktop）的能力，供现有前端渐进使用。
 *
 * 上游通过 frontend/wailsjs 里的 Go 绑定调用，这里同样用注入的 bridge 端口，
 * 避免共享包硬依赖 wailsjs 生成物。
 */

import type { InstanceStorage, SecretsVault } from '@weknoraq/api-client';
import { assertFileSize, toBytes, toPickedFile } from './files';
import {
  DESKTOP_CAPABILITIES,
  type NotificationPayload,
  type PickedFile,
  type PlatformAdapter,
  type PlatformCapability,
  type PlatformKind,
  type ShareContent,
  type WindowState,
} from './types';

export interface WailsBridge {
  call(method: string, ...args: unknown[]): Promise<unknown>;
}

export interface WailsAdapterOptions {
  readonly bridge: WailsBridge;
  readonly platform?: string;
  readonly version?: string;
}

export class WailsAdapter implements PlatformAdapter {
  readonly kind: PlatformKind = 'wails';
  private readonly bridge: WailsBridge;
  private readonly platform: string;
  private readonly version: string;

  constructor(options: WailsAdapterOptions) {
    this.bridge = options.bridge;
    this.platform = options.platform ?? 'desktop';
    this.version = options.version ?? '0.0.0';
  }

  supports(capability: PlatformCapability): boolean {
    return DESKTOP_CAPABILITIES.includes(capability);
  }

  getPlatform(): string {
    return this.platform;
  }

  getArch(): string {
    return 'unknown';
  }

  async getVersion(): Promise<string> {
    return this.version;
  }

  async selectFiles(options: { multiple?: boolean; accept?: string[] } = {}): Promise<readonly PickedFile[]> {
    const result = await this.bridge.call('SelectFiles', options.multiple ?? false, options.accept ?? []);
    if (!Array.isArray(result)) return [];
    return result
      .filter((item): item is string => typeof item === 'string')
      .map((path) => ({
        name: path.split(/[\\/]/).pop() ?? path,
        size: 0,
        mimeType: 'application/octet-stream',
        uri: path,
      }));
  }

  /** 官方桌面端通过 Go 绑定读取文件内容（ReadFile 返回 []byte）。 */
  async readFile(uri: string): Promise<PickedFile> {
    const raw = await this.bridge.call('ReadFile', uri);
    const bytes = toBytes(raw);
    assertFileSize(bytes);
    return toPickedFile(uri, bytes);
  }

  async saveFile(name: string, data: Blob | Uint8Array): Promise<string | null> {
    const bytes = data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data;
    const target = await this.bridge.call('SaveFile', name, [...bytes]);
    return typeof target === 'string' ? target : null;
  }

  async openExternal(url: string): Promise<void> {
    await this.bridge.call('OpenExternal', url);
  }

  async secureGet(key: string): Promise<string | null> {
    const value = await this.bridge.call('SecureGet', key);
    return typeof value === 'string' ? value : null;
  }

  async secureSet(key: string, value: string): Promise<void> {
    await this.bridge.call('SecureSet', key, value);
  }

  async secureDelete(key: string): Promise<void> {
    await this.bridge.call('SecureDelete', key);
  }

  async notify(payload: NotificationPayload): Promise<void> {
    await this.bridge.call('Notify', payload.title, payload.body);
  }

  async share(content: ShareContent): Promise<boolean> {
    const result = await this.bridge.call('Share', content.text ?? '', content.url ?? '');
    return result === true;
  }

  async setTheme(theme: 'light' | 'dark' | 'system'): Promise<void> {
    await this.bridge.call('SetTheme', theme);
  }

  async windowState(): Promise<WindowState> {
    const result = (await this.bridge.call('WindowState')) as Partial<WindowState> | null;
    return {
      isMaximized: result?.isMaximized === true,
      isFullscreen: result?.isFullscreen === true,
    };
  }

  async minimize(): Promise<void> {
    await this.bridge.call('WindowMinimize');
  }

  async toggleMaximize(): Promise<void> {
    await this.bridge.call('WindowToggleMaximize');
  }

  async close(): Promise<void> {
    await this.bridge.call('WindowClose');
  }

  createStorage(scope: string): InstanceStorage {
    return {
      read: async () => {
        const raw = await this.bridge.call('StoreGet', scope);
        if (typeof raw !== 'string' || !raw) return null;
        try {
          return JSON.parse(raw);
        } catch {
          return null;
        }
      },
      write: async (value: unknown) => {
        await this.bridge.call('StoreSet', scope, JSON.stringify(value));
      },
    };
  }

  createInstanceStorage(): InstanceStorage {
    return this.createStorage('instances');
  }

  createSecretsVault(): SecretsVault {
    return {
      get: (key) => this.secureGet(key),
      set: (key, value) => this.secureSet(key, value),
      delete: (key) => this.secureDelete(key),
    };
  }
}
