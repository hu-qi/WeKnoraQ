import { resolvePlatformAdapter, type PlatformAdapter } from '@weknoraq/platform';

/**
 * 运行时补桥：Tauri v2 若开启 withGlobalTauri，暴露的是 `window.__TAURI__`；
 * 统一收敛成平台适配层约定的 `__WEKNORA_TAURI__`，业务代码不再关心容器差异。
 *
 * 同时补上 event.listen：托盘/快捷键/文件夹监听都靠事件回传，
 * 没有 listen 就只能降级为「不支持」。
 */
function installTauriBridge(): void {
  if (typeof window === 'undefined') return;

  const tauri = (window as unknown as {
    __TAURI__?: {
      core?: { invoke?: (command: string, args?: Record<string, unknown>) => Promise<unknown> };
      event?: {
        listen?: (
          event: string,
          handler: (payload: { payload?: unknown }) => void,
        ) => Promise<() => void>;
      };
    };
  }).__TAURI__;

  const invoke = tauri?.core?.invoke;
  if (typeof invoke !== 'function' || window.__WEKNORA_TAURI__) return;

  const rawListen = tauri?.event?.listen;
  const listen =
    typeof rawListen === 'function'
      ? (event: string, handler: (payload: unknown) => void) =>
          rawListen(event, (message) => handler(message?.payload))
      : undefined;

  window.__WEKNORA_TAURI__ = listen ? { invoke, listen } : { invoke };
}

installTauriBridge();

export const platform: PlatformAdapter = resolvePlatformAdapter();
export const platformLabel = platform.getPlatform();
