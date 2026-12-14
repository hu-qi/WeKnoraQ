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

  /** 用于注入 api-client 的持久化与凭据端口。 */
  createInstanceStorage(): InstanceStorage;
  createSecretsVault(): SecretsVault;
}

export type PlatformCapability =
  | 'file-select'
  | 'file-save'
  | 'secure-storage'
  | 'notification'
  | 'share'
  | 'window-control'
  | 'tray'
  | 'global-shortcut'
  | 'clipboard-watch'
  | 'folder-watch'
  | 'screenshot';

export const ALL_CAPABILITIES: readonly PlatformCapability[] = [
  'file-select',
  'file-save',
  'secure-storage',
  'notification',
  'share',
  'window-control',
  'tray',
  'global-shortcut',
  'clipboard-watch',
  'folder-watch',
  'screenshot',
];

/** 桌面端能力集合：桌面端的目标是“Web 全功能 + 原生增强”。 */
export const DESKTOP_CAPABILITIES: readonly PlatformCapability[] = [
  'file-select',
  'file-save',
  'secure-storage',
  'notification',
  'window-control',
  'tray',
  'global-shortcut',
  'clipboard-watch',
  'folder-watch',
  'screenshot',
];

/** 移动端能力集合：轻量、高频，先满足知识消费与采集。 */
export const MOBILE_CAPABILITIES: readonly PlatformCapability[] = [
  'file-select',
  'file-save',
  'secure-storage',
  'notification',
  'share',
];
