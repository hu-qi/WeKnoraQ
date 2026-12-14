/**
 * Tauri 适配器。
 *
 * 与 Wails 的关键差异：Tauri 通过 @tauri-apps/api 的 invoke 调 Rust command，
 * 因此所有原生能力都收敛到 commands.rs 中同一组命令名（见 src-tauri/src/commands.rs）。
 * 这里刻意不引入 @tauri-apps/api 依赖，只用注入的 invoke 端口，
 * 让共享包可以脱离 Tauri 运行时被单元测试。
 */

import type { InstanceStorage, SecretsVault } from '@weknoraq/api-client';
import { assertFileSize, baseName, guessMime, toBytes, toPickedFile } from './files';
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

export interface InvokeFn {
  (command: string, args?: Record<string, unknown>): Promise<unknown>;
}

/** 事件订阅端口：Tauri v2 为 `@tauri-apps/api` 的 event.listen。 */
export interface ListenFn {
  (event: string, handler: (payload: unknown) => void): Promise<() => void | Promise<void>>;
}

export interface TauriAdapterOptions {
  readonly invoke: InvokeFn;
  readonly listen?: ListenFn;
  /** harmony 复用同一套命令，仅平台标签不同。 */
  readonly kind?: Extract<PlatformKind, 'tauri' | 'harmony'>;
  readonly version?: string;
  readonly platform?: string;
  readonly arch?: string;
  readonly capabilities?: readonly PlatformCapability[];
}

export class TauriAdapter implements PlatformAdapter {
  readonly kind: PlatformKind;
  private readonly invoke: InvokeFn;
  private readonly listen: ListenFn | undefined;
  private readonly version: string;
  private readonly platform: string;
  private readonly arch: string;
  private readonly capabilities: readonly PlatformCapability[];

  constructor(options: TauriAdapterOptions) {
    this.invoke = options.invoke;
    this.listen = options.listen;
    this.kind = options.kind ?? 'tauri';
    this.version = options.version ?? '0.0.0';
    this.platform = options.platform ?? this.kind;
    this.arch = options.arch ?? 'unknown';
    this.capabilities = options.capabilities ?? DESKTOP_CAPABILITIES;
  }

  supports(capability: PlatformCapability): boolean {
    return this.capabilities.includes(capability);
  }

  getPlatform(): string {
    return this.platform;
  }

  getArch(): string {
    return this.arch;
  }

  async getVersion(): Promise<string> {
    return this.version;
  }

  async selectFiles(options: { multiple?: boolean; accept?: string[] } = {}): Promise<readonly PickedFile[]> {
    const result = await this.invoke('plugin:dialog|open', {
      options: {
        multiple: options.multiple ?? false,
        directory: false,
        filters: options.accept?.length
          ? [{ name: 'files', extensions: options.accept }]
          : undefined,
      },
    });
    if (!result) return [];
    const paths = Array.isArray(result) ? result : [result];
    return paths
      .filter((item): item is string => typeof item === 'string')
      .map((path) => ({
        name: path.split(/[\\/]/).pop() ?? path,
        size: 0,
        mimeType: guessMime(path),
        uri: path,
      }));
  }

  /**
   * 读取用户选中的文件字节。
   * Tauri 的对话框只返回路径，上传前必须再走一次 `read_file`。
   */
  async readFile(uri: string): Promise<PickedFile> {
    const raw = await this.invoke('read_file', { path: uri });
    const bytes = toBytes(raw);
    assertFileSize(bytes);
    return toPickedFile(uri, bytes);
  }

  async saveFile(name: string, data: Blob | Uint8Array): Promise<string | null> {
    const bytes = data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data;
    const target = await this.invoke('save_file', { name, bytes: [...bytes] });
    return typeof target === 'string' ? target : null;
  }

  async openExternal(url: string): Promise<void> {
    await this.invoke('open_external', { url });
  }

  async secureGet(key: string): Promise<string | null> {
    const value = await this.invoke('secure_get', { key });
    return typeof value === 'string' ? value : null;
  }

  async secureSet(key: string, value: string): Promise<void> {
    await this.invoke('secure_set', { key, value });
  }

  async secureDelete(key: string): Promise<void> {
    await this.invoke('secure_delete', { key });
  }

  async notify(payload: NotificationPayload): Promise<void> {
    await this.invoke('notify', {
      title: payload.title,
      body: payload.body,
      silent: payload.silent ?? false,
    });
  }

  async share(content: ShareContent): Promise<boolean> {
    const result = await this.invoke('share', {
      title: content.title,
      text: content.text,
      url: content.url,
      files: content.files,
    });
    return result === true;
  }

  async setTheme(theme: 'light' | 'dark' | 'system'): Promise<void> {
    await this.invoke('set_theme', { theme });
  }

  async windowState(): Promise<WindowState> {
    const result = await this.invoke('window_state');
    const record = (result ?? {}) as Partial<WindowState>;
    return {
      isMaximized: record.isMaximized === true,
      isFullscreen: record.isFullscreen === true,
    };
  }

  async minimize(): Promise<void> {
    await this.invoke('window_minimize');
  }

  async toggleMaximize(): Promise<void> {
    await this.invoke('window_toggle_maximize');
  }

  async close(): Promise<void> {
    await this.invoke('window_close');
  }

  async registerGlobalShortcut(accelerator: string): Promise<boolean> {
    const result = await this.invoke('register_shortcut', { accelerator });
    return result === true;
  }

  async unregisterGlobalShortcut(accelerator: string): Promise<boolean> {
    const result = await this.invoke('unregister_shortcut', { accelerator });
    return result === true;
  }

  async onShortcut(handler: (event: { accelerator: string }) => void): Promise<() => Promise<void>> {
    if (!this.listen) return async () => {};
    const off = await this.listen('weknoraq://shortcut', (payload) => {
      handler({ accelerator: typeof payload === 'string' ? payload : '' });
    });
    return async () => {
      await off();
    };
  }

  async watchFolder(
    id: string,
    path: string,
    handler: (event: { kind: string; paths: readonly string[] }) => void,
  ): Promise<() => Promise<void>> {
    await this.invoke('watch_folder_start', { id, path });
    const off = this.listen
      ? await this.listen('weknoraq://folder-changed', (payload) => {
          const record = (payload ?? {}) as { kind?: unknown; paths?: unknown };
          handler({
            kind: typeof record.kind === 'string' ? record.kind : 'unknown',
            paths: Array.isArray(record.paths)
              ? record.paths.filter((item): item is string => typeof item === 'string')
              : [],
          });
        })
      : async () => {};

    return async () => {
      await off();
      await this.invoke('watch_folder_stop', { id });
    };
  }

  async openWindow(request: {
    label: string;
    title: string;
    route: string;
    width?: number;
    height?: number;
  }): Promise<boolean> {
    const label = await this.invoke('open_window', {
      label: request.label,
      title: request.title,
      route: request.route,
      width: request.width ?? null,
      height: request.height ?? null,
    });
    return typeof label === 'string';
  }

  async toggleQuickAsk(): Promise<boolean> {
    const visible = await this.invoke('toggle_quick_ask');
    return visible === true;
  }

  async readClipboardText(): Promise<string | null> {
    const text = await this.invoke('clipboard_read');
    return typeof text === 'string' ? text : null;
  }

  async writeClipboardText(text: string): Promise<boolean> {
    await this.invoke('clipboard_write', { text });
    return true;
  }

  async captureScreenshot(): Promise<PickedFile | null> {
    const raw = await this.invoke('capture_screenshot');
    const bytes = toBytes(raw);
    assertFileSize(bytes);
    return {
      name: `screenshot-${Date.now()}.png`,
      size: bytes.byteLength,
      mimeType: 'image/png',
      bytes,
    };
  }

  /** Tauri 的拖放事件只给路径，调用方需再用 readFile 取字节。 */
  async onFileDrop(handler: (files: readonly PickedFile[]) => void): Promise<() => Promise<void>> {
    if (!this.listen) return async () => {};
    const off = await this.listen('tauri://drag-drop', (payload) => {
      const record = (payload ?? {}) as { paths?: unknown };
      const paths = Array.isArray(record.paths)
        ? record.paths.filter((item): item is string => typeof item === 'string')
        : [];
      if (!paths.length) return;
      handler(
        paths.map((path) => ({
          name: baseName(path),
          size: 0,
          mimeType: guessMime(path),
          uri: path,
        })),
      );
    });
    return async () => {
      await off();
    };
  }

  createStorage(scope: string): InstanceStorage {
    return {
      read: async () => {
        const raw = await this.invoke('store_get', { key: scope });
        if (typeof raw !== 'string' || !raw) return null;
        try {
          return JSON.parse(raw);
        } catch {
          return null;
        }
      },
      write: async (value: unknown) => {
        await this.invoke('store_set', { key: scope, value: JSON.stringify(value) });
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

