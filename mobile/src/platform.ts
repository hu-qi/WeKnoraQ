import { resolvePlatformAdapter, type PlatformAdapter } from '@weknoraq/platform';

/**
 * 运行时补桥：Tauri v2 若开启 withGlobalTauri，暴露的是 window.__TAURI__.core.invoke；
 * 统一收敛成平台适配层约定的 __WEKNORA_TAURI__，业务代码不再关心容器差异。
 */
function installTauriBridge(): void {
  if (typeof window === 'undefined') return;
  const tauri = (window as unknown as { __TAURI__?: { core?: { invoke?: PlatformAdapter extends never ? never : unknown } } })
    .__TAURI__;
  const invoke = (tauri as { core?: { invoke?: (command: string, args?: Record<string, unknown>) => Promise<unknown> } })
    ?.core?.invoke;
  if (typeof invoke === 'function' && !window.__WEKNORA_TAURI__) {
    window.__WEKNORA_TAURI__ = { invoke };
  }
}

installTauriBridge();

export const platform: PlatformAdapter = resolvePlatformAdapter();
export const platformLabel = platform.getPlatform();
