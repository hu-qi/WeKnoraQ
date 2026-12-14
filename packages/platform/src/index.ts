import { HarmonyAdapter, type HarmonyAdapterOptions } from './harmony';
import { TauriAdapter, type TauriAdapterOptions } from './tauri';
import {
  MOBILE_CAPABILITIES,
  type PlatformAdapter,
  type PlatformCapability,
  type PlatformKind,
} from './types';
import { WailsAdapter, type WailsAdapterOptions } from './wails';
import { WebAdapter, type WebAdapterOptions } from './web';

export { WebAdapter, type WebAdapterOptions } from './web';
export { TauriAdapter, type InvokeFn, type TauriAdapterOptions } from './tauri';
export { WailsAdapter, type WailsBridge, type WailsAdapterOptions } from './wails';
export {
  HarmonyAdapter,
  type HarmonyBridge,
  type HarmonyAdapterOptions,
  type HarmonyDeviceType,
} from './harmony';
export {
  ALL_CAPABILITIES,
  DESKTOP_CAPABILITIES,
  MOBILE_CAPABILITIES,
  type NotificationPayload,
  type PickedFile,
  type PlatformAdapter,
  type PlatformCapability,
  type PlatformKind,
  type ShareContent,
  type WindowState,
} from './types';

declare global {
  interface Window {
    __WEKNORA_TAURI__?: {
      invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
      listen?: (event: string, handler: (payload: unknown) => void) => Promise<() => void>;
    };
    __WEKNORA_WAILS__?: { call: (method: string, ...args: unknown[]) => Promise<unknown> };
    __WEKNORA_HARMONY__?: { postMessage: (message: string) => void };
  }
}

export interface ResolveAdapterOptions extends Partial<Omit<TauriAdapterOptions, 'invoke'>> {
  readonly web?: WebAdapterOptions;
  readonly wails?: Partial<Omit<WailsAdapterOptions, 'bridge'>>;
  readonly harmony?: Partial<Omit<HarmonyAdapterOptions, 'bridge'>>;
  /** 强制指定平台，用于测试或调试。 */
  readonly force?: PlatformKind;
}

/**
 * 运行时探测平台并返回对应适配器。
 * 顺序很重要：鸿蒙 → Tauri → Wails → Web，越具体越先判断。
 */
export function resolvePlatformAdapter(options: ResolveAdapterOptions = {}): PlatformAdapter {
  const globalWindow = typeof window === 'undefined' ? undefined : window;

  if (options.force === 'web' || (!options.force && !globalWindow)) {
    return new WebAdapter(options.web);
  }

  const harmony = globalWindow?.__WEKNORA_HARMONY__;
  if (options.force === 'harmony' || (!options.force && harmony && !globalWindow?.__WEKNORA_TAURI__)) {
    if (!harmony) {
      throw new Error('未注入鸿蒙桥接对象 __WEKNORA_HARMONY__');
    }
    return new HarmonyAdapter({
      ...options.harmony,
      bridge: harmony,
      // 显式配置的 deviceType 优先，缺省则按屏幕/UA 探测
      deviceType: options.harmony?.deviceType ?? detectHarmonyDeviceType(),
    });
  }

  const tauri = globalWindow?.__WEKNORA_TAURI__;
  if (options.force === 'tauri' || (!options.force && tauri)) {
    if (!tauri) throw new Error('未注入 Tauri invoke（__WEKNORA_TAURI__）');
    return new TauriAdapter({ ...options, invoke: tauri.invoke, ...(tauri.listen ? { listen: tauri.listen } : {}) });
  }

  const wails = globalWindow?.__WEKNORA_WAILS__;
  if (options.force === 'wails' || (!options.force && wails)) {
    if (!wails) throw new Error('未注入 Wails 桥接（__WEKNORA_WAILS__）');
    return new WailsAdapter({ bridge: wails, ...options.wails });
  }

  return new WebAdapter(options.web);
}

export function detectHarmonyDeviceType(): 'phone' | 'tablet' | 'pc' {
  const ua = globalThis.navigator?.userAgent ?? '';
  const screenWidth = globalThis.screen?.width ?? 0;
  if (/tablet|pad/i.test(ua) || (screenWidth >= 700 && screenWidth < 1100)) return 'tablet';
  if (screenWidth >= 1100) return 'pc';
  return 'phone';
}

/** 用于验收与文档：给定平台能力矩阵，判断移动端功能基线是否可达成。 */
export function assertMobileBaseline(adapter: PlatformAdapter): { ok: boolean; missing: PlatformCapability[] } {
  const missing = MOBILE_CAPABILITIES.filter((capability) => !adapter.supports(capability));
  return { ok: missing.length === 0, missing };
}
