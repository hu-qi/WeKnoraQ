/**
 * 跨平台文件字节工具。
 *
 * 三个原生容器回传字节的方式不同（Tauri/Wails → number[]，鸿蒙 → base64），
 * 统一在这里收口，避免每个适配器各写一份解码逻辑。
 */

const MIME_BY_EXT: Readonly<Record<string, string>> = {
  pdf: 'application/pdf',
  md: 'text/markdown',
  txt: 'text/plain',
  csv: 'text/csv',
  json: 'application/json',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip',
};

/** 单文件读取上限：超过后走分块/临时 URI 方案，避免 IPC 传超大 JSON 数组。 */
export const MAX_INLINE_FILE_BYTES = 32 * 1024 * 1024;

export function baseName(path: string): string {
  const segments = path.split(/[\\/]/);
  return segments[segments.length - 1] || path;
}

export function guessMime(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function base64ToBytes(text: string): Uint8Array {
  const normalized = text.includes(',') ? text.slice(text.indexOf(',') + 1) : text;
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(normalized, 'base64'));
  }
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

/**
 * 把原生层返回值归一化为字节：
 * - `ArrayBuffer` / `Uint8Array`：直接使用
 * - `number[]`：Tauri / Wails 的 JSON 序列化结果
 * - `string`：base64（鸿蒙 ArkWeb 只能传文本）
 */
export function toBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (Array.isArray(value)) {
    return Uint8Array.from(value as number[]);
  }
  if (typeof value === 'string') {
    return base64ToBytes(value);
  }
  throw new Error('原生层返回的文件内容无法解析为字节');
}

/** 组装 PickedFile，size 统一按实际字节长度修正（原生层常给 0）。 */
export function toPickedFile(uri: string, bytes: Uint8Array, fallbackName?: string): {
  name: string;
  size: number;
  mimeType: string;
  uri: string;
  bytes: Uint8Array;
} {
  const name = fallbackName ?? baseName(uri);
  return {
    name,
    size: bytes.byteLength,
    mimeType: guessMime(name),
    uri,
    bytes,
  };
}

export function assertFileSize(bytes: Uint8Array, limit = MAX_INLINE_FILE_BYTES): void {
  if (bytes.byteLength > limit) {
    throw new Error(
      `文件超过 ${Math.round(limit / (1024 * 1024))}MB 内联上限，请改用临时 URI 分块上传`,
    );
  }
}
