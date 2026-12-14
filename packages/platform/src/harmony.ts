/**
 * HarmonyOS（ArkWeb）适配器。
 *
 * 两条路线共存：
 * 1. Tauri feat/open-harmony 分支：复用 TauriAdapter（kind: 'harmony'）；
 * 2. 保底方案：ArkTS 容器通过 JSBridge / @ohos.web.webview 注入原生能力。
 *
 * 这里实现的是第 2 条（JSBridge），鸿蒙手机与鸿蒙 PC 共用同一套调用约定，
 * 只通过 deviceType 区分布局能力（手机 → 底部导航，PC → 侧边栏）。
 */

import type { InstanceStorage, SecretsVault } from '@weknoraq/api-client';
import { assertFileSize, bytesToBase64, toBytes, toPickedFile } from './files';
import {
  MOBILE_CAPABILITIES,
  type NotificationPayload,
  type PickedFile,
  type PlatformAdapter,
  type PlatformCapability,
  type PlatformKind,
  type ShareContent,
  type WindowState,
} from './types';

export interface HarmonyBridge {
  postMessage(message: string): void;
}

export type HarmonyDeviceType = 'phone' | 'tablet' | 'pc';

export interface HarmonyAdapterOptions {
  readonly bridge: HarmonyBridge;
  readonly deviceType: HarmonyDeviceType;
  readonly version?: string;
  readonly requestIdFactory?: () => string;
  readonly timeoutMs?: number;
}

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const HARMONY_PC_CAPABILITIES: readonly PlatformCapability[] = [
  ...MOBILE_CAPABILITIES,
  'window-control',
  'clipboard-watch',
];

/**
 * 通过 request/response 消息协议调用 ArkTS 侧能力。
 * 鸿蒙 WebView 没有 Wails/Tauri 那样的命令注册表，因此自行维护 pending 表。
 */
export class HarmonyAdapter implements PlatformAdapter {
  readonly kind: PlatformKind = 'harmony';
  private readonly bridge: HarmonyBridge;
  private readonly deviceType: HarmonyDeviceType;
  private readonly version: string;
  private readonly requestIdFactory: () => string;
  private readonly timeoutMs: number;
  private readonly pending = new Map<string, PendingCall>();

  constructor(options: HarmonyAdapterOptions) {
    this.bridge = options.bridge;
    this.deviceType = options.deviceType;
    this.version = options.version ?? '0.0.0';
    this.requestIdFactory =
      options.requestIdFactory ??
      (() => `h_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`);
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  /** ArkTS 侧回包入口，由鸿蒙容器在原生回调中调用。 */
  handleResponse(payload: { id: string; ok: boolean; data?: unknown; error?: string }): void {
    const call = this.pending.get(payload.id);
    if (!call) return;
    this.pending.delete(payload.id);
    clearTimeout(call.timer);
    if (payload.ok) {
      call.resolve(payload.data);
    } else {
      call.reject(new Error(payload.error ?? '鸿蒙原生调用失败'));
    }
  }

  supports(capability: PlatformCapability): boolean {
    const set = this.deviceType === 'pc' ? HARMONY_PC_CAPABILITIES : MOBILE_CAPABILITIES;
    return set.includes(capability);
  }

  getPlatform(): string {
    return `harmony-${this.deviceType}`;
  }

  getArch(): string {
    return 'arm64';
  }

  async getVersion(): Promise<string> {
    return this.version;
  }

  async selectFiles(options: { multiple?: boolean; accept?: string[] } = {}): Promise<readonly PickedFile[]> {
    const result = await this.call('file.select', {
      multiple: options.multiple ?? false,
      accept: options.accept ?? [],
    });
    if (!Array.isArray(result)) return [];
    return result
      .map((item) => item as Partial<PickedFile>)
      .filter((item): item is PickedFile => typeof item?.name === 'string')
      .map((item) => ({
        name: item.name,
        size: item.size ?? 0,
        mimeType: item.mimeType ?? 'application/octet-stream',
        ...(item.uri ? { uri: item.uri } : {}),
      }));
  }

  /** 鸿蒙只能传文本，原生侧返回 base64。 */
  async readFile(uri: string): Promise<PickedFile> {
    const result = await this.call('file.read', { uri });
    const bytes = toBytes(result);
    assertFileSize(bytes);
    return toPickedFile(uri, bytes);
  }

  async saveFile(name: string, data: Blob | Uint8Array): Promise<string | null> {
    const base64 = bytesToBase64(data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data);
    const result = await this.call('file.save', { name, base64 });
    return typeof result === 'string' ? result : null;
  }

  async openExternal(url: string): Promise<void> {
    await this.call('browser.open', { url });
  }

  async secureGet(key: string): Promise<string | null> {
    const value = await this.call('secure.get', { key });
    return typeof value === 'string' ? value : null;
  }

  async secureSet(key: string, value: string): Promise<void> {
    await this.call('secure.set', { key, value });
  }

  async secureDelete(key: string): Promise<void> {
    await this.call('secure.delete', { key });
  }

  async notify(payload: NotificationPayload): Promise<void> {
    await this.call('notify.show', { title: payload.title, body: payload.body });
  }

  async share(content: ShareContent): Promise<boolean> {
    const result = await this.call('share.send', {
      title: content.title,
      text: content.text,
      url: content.url,
    });
    return result === true;
  }

  async setTheme(theme: 'light' | 'dark' | 'system'): Promise<void> {
    await this.call('theme.set', { theme });
  }

  async windowState(): Promise<WindowState> {
    if (this.deviceType !== 'pc') return { isMaximized: false, isFullscreen: false };
    const result = (await this.call('window.state')) as Partial<WindowState> | null;
    return {
      isMaximized: result?.isMaximized === true,
      isFullscreen: result?.isFullscreen === true,
    };
  }

  async minimize(): Promise<void> {
    if (this.deviceType === 'pc') await this.call('window.minimize');
  }

  async toggleMaximize(): Promise<void> {
    if (this.deviceType === 'pc') await this.call('window.toggle_maximize');
  }

  async close(): Promise<void> {
    if (this.deviceType === 'pc') await this.call('window.close');
  }

  async readClipboardText(): Promise<string | null> {
    const value = await this.call('clipboard.read');
    return typeof value === 'string' ? value : null;
  }

  async writeClipboardText(text: string): Promise<boolean> {
    const result = await this.call('clipboard.write', { text });
    return result === true;
  }

  /** 鸿蒙截图由原生侧完成并回传 base64。 */
  async captureScreenshot(): Promise<PickedFile | null> {
    const result = await this.call('screenshot.capture');
    if (typeof result !== 'string' || !result) return null;
    const bytes = toBytes(result);
    assertFileSize(bytes);
    return {
      name: `screenshot-${Date.now()}.png`,
      size: bytes.byteLength,
      mimeType: 'image/png',
      bytes,
    };
  }

  createStorage(scope: string): InstanceStorage {
    return {
      read: async () => {
        const raw = await this.call('store.get', { key: scope });
        if (typeof raw !== 'string' || !raw) return null;
        try {
          return JSON.parse(raw);
        } catch {
          return null;
        }
      },
      write: async (value: unknown) => {
        await this.call('store.set', { key: scope, value: JSON.stringify(value) });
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

  private call(method: string, args: Record<string, unknown> = {}): Promise<unknown> {
    const id = this.requestIdFactory();
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`鸿蒙原生调用超时: ${method}`));
      }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.bridge.postMessage(JSON.stringify({ id, method, args }));
    });
  }
}

