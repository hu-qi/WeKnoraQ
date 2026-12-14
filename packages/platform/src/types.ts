/**
 * 原生能力抽象。
 *
 * 上游前端把窗口控制、文件、主题等能力直接绑在 Wails 上（frontend/wailsjs），
 * 直接扩展 Tauri / 鸿蒙会污染业务代码。这里定义唯一的平台端口，
 * 由 Web / Wails / Tauri / Harmony 四种实现分别落地。
 */

import type { InstanceStorage, SecretsVault } from '@weknoraq/api-client';

export type PlatformKind = 'web' | 'wails' | 'tauri' | 'harmony';

export interface PickedFile {
  readonly name: string;
  readonly size: number;
  readonly mimeType: string;
  readonly uri?: string;
  readonly bytes?: Uint8Array;
}

export interface ShareContent {
  readonly title?: string;
  readonly text?: string;
  readonly url?: string;
  readonly files?: readonly string[];
}

export interface NotificationPayload {
  readonly title: string;
  readonly body: string;
  readonly silent?: boolean;
}

export interface WindowState {
  readonly isMaximized: boolean;
  readonly isFullscreen: boolean;
}

export interface ShortcutEvent {
  readonly accelerator: string;
}

export interface FolderChangeEvent {
  readonly kind: string;
  readonly paths: readonly string[];
}

/** 独立窗口请求：route 为前端 hash 路由（如 `#/chat`）。 */
export interface WindowRequest {
  readonly label: string;
  readonly title: string;
  readonly route: string;
  readonly width?: number;
  readonly height?: number;
}

/** 取消订阅。 */
export type Unsubscribe = () => void | Promise<void>;

/**
 * 平台适配端口。所有方法都必须可被 Web 实现降级，
 * 保证同一份业务代码在浏览器里也能跑（便于 Vitest 与 Web 端调试）。
 */
export interface PlatformAdapter {
  readonly kind: PlatformKind;
  /** 平台能力探测：某些能力在特定平台不可用时应返回 false，而不是抛错。 */
  supports(capability: PlatformCapability): boolean;

  getPlatform(): string;
  getArch(): string;
  getVersion(): Promise<string>;

  selectFiles(options?: { multiple?: boolean; accept?: string[] }): Promise<readonly PickedFile[]>;
  /**
   * 按 URI 读取文件字节。
   * 移动端/桌面端的文件选择器只给路径，上传前必须把字节读进来；
   * Web 端由 selectFiles 直接返回 bytes，此方法降级为不支持。
   */
  readFile(uri: string): Promise<PickedFile>;
  saveFile(name: string, data: Blob | Uint8Array): Promise<string | null>;
  openExternal(url: string): Promise<void>;

  secureGet(key: string): Promise<string | null>;
  secureSet(key: string, value: string): Promise<void>;
  secureDelete(key: string): Promise<void>;

  notify(payload: NotificationPayload): Promise<void>;
  share(content: ShareContent): Promise<boolean>;

  setTheme(theme: 'light' | 'dark' | 'system'): Promise<void>;
  windowState(): Promise<WindowState>;
  minimize(): Promise<void>;
  toggleMaximize(): Promise<void>;
  close(): Promise<void>;

  /**
   * 事件型增强能力（桌面端）。以可选方法声明：
   * Web / 鸿蒙手机没有这些能力，调用方用 `supports()` 或可选链降级。
   */
  registerGlobalShortcut?(accelerator: string): Promise<boolean>;
  unregisterGlobalShortcut?(accelerator: string): Promise<boolean>;
  onShortcut?(handler: (event: ShortcutEvent) => void): Promise<Unsubscribe>;
  /** id 由调用方提供，用于多目录并存与精确停止。 */
  watchFolder?(
    id: string,
    path: string,
    handler: (event: FolderChangeEvent) => void,
  ): Promise<Unsubscribe>;
  /** 独立原生窗口（桌面端）；Web 降级为 window.open。 */
  openWindow?(request: WindowRequest): Promise<boolean>;
  /** 快捷问答浮窗开关（桌面端，置顶小窗）。 */
  toggleQuickAsk?(): Promise<boolean>;
  /** 系统剪贴板文本。 */
  readClipboardText?(): Promise<string | null>;
  writeClipboardText?(text: string): Promise<boolean>;
  /** 区域截图并返回字节（桌面端，依赖系统截图工具）。 */
  captureScreenshot?(): Promise<PickedFile | null>;
  /**
   * 系统级文件拖放。Tauri 只给路径（需再 readFile），Web 直接给字节。
   */
  onFileDrop?(handler: (files: readonly PickedFile[]) => void): Promise<Unsubscribe>;

  /** 用于注入 api-client 的持久化与凭据端口。 */
  createInstanceStorage(): InstanceStorage;
  /** 具名键值存储：实例列表、会话缓存等非敏感数据各占一个 scope。 */
  createStorage(scope: string): InstanceStorage;
  createSecretsVault(): SecretsVault;
}

export type PlatformCapability =
  | 'file-select'
  | 'file-read'
  | 'file-save'
  | 'file-drop'
  | 'secure-storage'
  | 'notification'
  | 'share'
  | 'clipboard'
  | 'window-control'
  | 'multi-window'
  | 'tray'
  | 'global-shortcut'
  | 'clipboard-watch'
  | 'folder-watch'
  | 'screenshot';

export const ALL_CAPABILITIES: readonly PlatformCapability[] = [
  'file-select',
  'file-read',
  'file-save',
  'file-drop',
  'secure-storage',
  'notification',
  'share',
  'clipboard',
  'window-control',
  'multi-window',
  'tray',
  'global-shortcut',
  'clipboard-watch',
  'folder-watch',
  'screenshot',
];

/** 桌面端能力集合：桌面端的目标是“Web 全功能 + 原生增强”。 */
export const DESKTOP_CAPABILITIES: readonly PlatformCapability[] = [
  'file-select',
  'file-read',
  'file-save',
  'file-drop',
  'secure-storage',
  'notification',
  'clipboard',
  'window-control',
  'multi-window',
  'tray',
  'global-shortcut',
  'clipboard-watch',
  'folder-watch',
  'screenshot',
];

/** 移动端能力集合：轻量、高频，先满足知识消费与采集。 */
export const MOBILE_CAPABILITIES: readonly PlatformCapability[] = [
  'file-select',
  'file-read',
  'file-save',
  'file-drop',
  'secure-storage',
  'notification',
  'share',
  'clipboard',
];
