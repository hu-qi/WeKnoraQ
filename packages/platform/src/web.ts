/**
 * Web 适配器：浏览器（含 PWA）内的降级实现。
 *
 * 作用有两个：一是 Web 端直接可用，二是让共享业务代码在 Node/Vitest 中可测。
 * 不可用能力一律“安全降级”而不是抛错。
 */

import type { InstanceStorage, SecretsVault } from '@weknoraq/api-client';
import { guessMime } from './files';
import {
  type NotificationPayload,
  type PickedFile,
  type PlatformAdapter,
  type PlatformCapability,
  type PlatformKind,
  type ShareContent,
  type WindowState,
} from './types';

const CAPABILITIES: readonly PlatformCapability[] = ['file-select', 'file-save'];

export interface WebAdapterOptions {
  readonly storage?: Storage | null;
  readonly namespace?: string;
}

export class WebAdapter implements PlatformAdapter {
  readonly kind: PlatformKind = 'web';
  private readonly namespace: string;
  private readonly storage: Storage | null;

  constructor(options: WebAdapterOptions = {}) {
    this.namespace = options.namespace ?? 'weknoraq';
    this.storage =
      options.storage ??
      (typeof globalThis.localStorage === 'object' ? globalThis.localStorage : null);
  }

  supports(capability: PlatformCapability): boolean {
    return CAPABILITIES.includes(capability);
  }
  getPlatform(): string {
    return detectBrowserPlatform();
  }

  getArch(): string {
    return 'unknown';
  }

  async getVersion(): Promise<string> {
    return 'web';
  }

  async selectFiles(options: { multiple?: boolean; accept?: string[] } = {}): Promise<readonly PickedFile[]> {
    if (typeof document === 'undefined') return [];
    return new Promise<readonly PickedFile[]>((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = options.multiple ?? false;
      if (options.accept?.length) input.accept = options.accept.join(',');
      input.onchange = async () => {
        // 浏览器已经拿到 File 句柄，这里直接读出字节，
        // 让上层不需要区分「有没有本地路径」。
        const picked = await Promise.all(
          [...(input.files ?? [])].map(async (file) => ({
            name: file.name,
            size: file.size,
            mimeType: file.type || guessMime(file.name),
            bytes: new Uint8Array(await file.arrayBuffer()),
          })),
        );
        resolve(picked);
      };
      input.click();
    });
  }

  /** 浏览器无法按任意路径读取文件：字节已在 selectFiles 阶段取得。 */
  async readFile(uri: string): Promise<PickedFile> {
    throw new Error(`Web 平台不支持按路径读取文件（${uri}），请使用 selectFiles 返回的字节`);
  }

  async saveFile(name: string, data: Blob | Uint8Array): Promise<string | null> {
    if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
      return null;
    }
    const blob = data instanceof Blob ? data : new Blob([data as BlobPart]);
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    URL.revokeObjectURL(url);
    return name;
  }

  async openExternal(url: string): Promise<void> {
    if (typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  }

  async secureGet(key: string): Promise<string | null> {
    return this.storage?.getItem(this.key(key)) ?? null;
  }

  async secureSet(key: string, value: string): Promise<void> {
    this.storage?.setItem(this.key(key), value);
  }

  async secureDelete(key: string): Promise<void> {
    this.storage?.removeItem(this.key(key));
  }

  async notify(payload: NotificationPayload): Promise<void> {
    const NotificationCtor = (globalThis as { Notification?: typeof Notification }).Notification;
    if (!NotificationCtor) return;
    if (NotificationCtor.permission === 'granted') {
      new NotificationCtor(payload.title, { body: payload.body, silent: payload.silent });
    }
  }

  async share(content: ShareContent): Promise<boolean> {
    const nav = globalThis.navigator as Navigator | undefined;
    if (nav && typeof nav.share === 'function') {
      await nav.share({ title: content.title, text: content.text, url: content.url });
      return true;
    }
    return false;
  }

  async setTheme(theme: 'light' | 'dark' | 'system'): Promise<void> {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.theme = theme;
  }

  async windowState(): Promise<WindowState> {
    return { isMaximized: false, isFullscreen: false };
  }

  async minimize(): Promise<void> {}

  async toggleMaximize(): Promise<void> {}

  async close(): Promise<void> {}

  /** 鸿蒙/Web 只有单窗口：用新标签页降级，路由保持一致。 */
  async openWindow(request: { label: string; title: string; route: string }): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    const target = `#${request.route.replace(/^#/, '')}`;
    window.open(`.${target}`, request.label, 'noopener,noreferrer');
    return true;
  }

  async readClipboardText(): Promise<string | null> {
    const nav = globalThis.navigator as Navigator | undefined;
    if (!nav?.clipboard?.readText) return null;
    try {
      return await nav.clipboard.readText();
    } catch {
      // 无用户手势或未授权时浏览器会拒绝，交给调用方提示。
      return null;
    }
  }

  async writeClipboardText(text: string): Promise<boolean> {
    const nav = globalThis.navigator as Navigator | undefined;
    if (!nav?.clipboard?.writeText) return false;
    try {
      await nav.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  /** 浏览器原生的 HTML5 拖放：直接拿 File 对象，因此带字节。 */
  async onFileDrop(handler: (files: readonly PickedFile[]) => void): Promise<() => void> {
    if (typeof document === 'undefined') return () => {};

    const onDragOver = (event: DragEvent) => {
      event.preventDefault();
    };
    const onDrop = async (event: DragEvent) => {
      event.preventDefault();
      const dropped = [...(event.dataTransfer?.files ?? [])];
      if (!dropped.length) return;
      const files = await Promise.all(
        dropped.map(async (file) => ({
          name: file.name,
          size: file.size,
          mimeType: file.type || guessMime(file.name),
          bytes: new Uint8Array(await file.arrayBuffer()),
        })),
      );
      handler(files);
    };

    document.addEventListener('dragover', onDragOver);
    document.addEventListener('drop', onDrop);
    return () => {
      document.removeEventListener('dragover', onDragOver);
      document.removeEventListener('drop', onDrop);
    };
  }

  createStorage(scope: string): InstanceStorage {
    const key = `${this.namespace}.${scope}`;
    return {
      read: async () => {
        const raw = this.storage?.getItem(key);
        if (!raw) return null;
        try {
          return JSON.parse(raw);
        } catch {
          return null;
        }
      },
      write: async (value: unknown) => {
        this.storage?.setItem(key, JSON.stringify(value));
      },
    };
  }

  createInstanceStorage(): InstanceStorage {
    return this.createStorage('instances');
  }

  createSecretsVault(): SecretsVault {
    const prefix = `${this.namespace}.secret.`;
    return {
      get: async (key) => this.storage?.getItem(prefix + key) ?? null,
      set: async (key, value) => {
        this.storage?.setItem(prefix + key, value);
      },
      delete: async (key) => {
        this.storage?.removeItem(prefix + key);
      },
    };
  }

  private key(key: string): string {
    return `${this.namespace}.${key}`;
  }
}

function detectBrowserPlatform(): string {
  const ua = globalThis.navigator?.userAgent ?? '';
  if (/android/i.test(ua)) return 'android-web';
  if (/iphone|ipad|ipod/i.test(ua)) return 'ios-web';
  if (/harmonyos|openharmony/i.test(ua)) return 'harmony-web';
  if (/mac os x/i.test(ua)) return 'macos-web';
  if (/windows/i.test(ua)) return 'windows-web';
  if (/linux/i.test(ua)) return 'linux-web';
  return 'web';
}
