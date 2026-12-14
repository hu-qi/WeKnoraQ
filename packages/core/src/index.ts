/**
 * 共享业务核心：与 UI 框架无关的知识库 / 会话 / 流式对话状态机。
 *
 * mobile（TDesign Mobile）与 desktop（复用上游 Vue 前端）都消费这一层，
 * 保证两端行为一致，避免“两套前端各自实现一遍”。
 */

import {
  InstanceRegistry,
  WeKnoraHttpClient,
  ENDPOINTS,
  pageQuery,
  streamChat,
  toDelta,
  type ChatDelta,
  type ChatReference,
  type SseState,
  type WeKnoraInstance,
} from '@weknoraq/api-client';
import type { PickedFile, PlatformAdapter } from '@weknoraq/platform';

export interface KnowledgeBase {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly documentCount?: number;
  readonly updatedAt?: string;
}

export interface ChatMessage {
  readonly id: string;
  readonly role: 'user' | 'assistant';
  readonly content: string;
  readonly references: readonly ChatReference[];
  readonly status: 'pending' | 'streaming' | 'done' | 'error';
  readonly error?: string;
  readonly createdAt: number;
}

export interface SessionSummary {
  readonly id: string;
  readonly title: string;
  readonly updatedAt?: string;
  readonly knowledgeBaseIds?: readonly string[];
}

export interface KnowledgeBaseListResponse {
  readonly data?: readonly KnowledgeBase[];
  readonly items?: readonly KnowledgeBase[];
  readonly total?: number;
}

export function extractKnowledgeBases(payload: unknown): readonly KnowledgeBase[] {
  if (!payload || typeof payload !== 'object') return [];
  const record = payload as KnowledgeBaseListResponse;
  const list = record.data ?? record.items;
  if (!Array.isArray(list)) return [];
  return list
    .filter((item): item is KnowledgeBase => Boolean(item) && typeof (item as KnowledgeBase).id === 'string')
    .map((item) => ({
      id: item.id,
      name: typeof item.name === 'string' && item.name ? item.name : item.id,
      ...(item.description ? { description: item.description } : {}),
      ...(typeof item.documentCount === 'number' ? { documentCount: item.documentCount } : {}),
      ...(item.updatedAt ? { updatedAt: item.updatedAt } : {}),
    }));
}

/** 应用上下文：把平台适配器、实例注册表、HTTP 客户端串起来。 */
export interface AppContext {
  readonly platform: PlatformAdapter;
  readonly registry: InstanceRegistry;
  clientFor(instance: WeKnoraInstance, credential?: string | null): WeKnoraHttpClient;
}

export async function createAppContext(platform: PlatformAdapter): Promise<AppContext> {
  const registry = new InstanceRegistry({
    storage: platform.createInstanceStorage(),
    vault: platform.createSecretsVault(),
  });
  await registry.load();

  return {
    platform,
    registry,
    clientFor(instance: WeKnoraInstance, credential?: string | null) {
      return new WeKnoraHttpClient({
        baseUrl: instance.serverUrl,
        credential: credential ?? null,
        tenantId: instance.tenantId ?? null,
      });
    },
  };
}

export interface KnowledgeServiceOptions {
  readonly client: WeKnoraHttpClient;
}

/** 知识库读取 + URL 导入：移动端“对齐并超越小程序”的核心能力。 */
export class KnowledgeService {
  private readonly client: WeKnoraHttpClient;

  constructor(options: KnowledgeServiceOptions) {
    this.client = options.client;
  }

  async list(query: { page?: number; pageSize?: number } = {}): Promise<readonly KnowledgeBase[]> {
    const payload = await this.client.request<unknown>(ENDPOINTS.knowledgeBases, {
      query: pageQuery({ page: query.page ?? 1, page_size: query.pageSize ?? 50 }),
    });
    return extractKnowledgeBases(payload);
  }

  /** 手工录入一条知识（笔记），无需文件解析服务。 */
  async createManual(
    kbId: string,
    note: { title: string; content: string },
  ): Promise<{ ok: boolean; documentId?: string }> {
    const payload = await this.client.request<unknown>(ENDPOINTS.manualKnowledge(kbId), {
      method: 'POST',
      body: { title: note.title, content: note.content },
    });
    const documentId = extractResourceId(payload);
    return documentId ? { ok: true, documentId } : { ok: true };
  }

  async importUrl(kbId: string, url: string): Promise<{ ok: boolean; documentId?: string }> {
    const payload = await this.client.request<unknown>(ENDPOINTS.importUrl(kbId), {
      method: 'POST',
      body: { url },
    });
    const documentId = extractResourceId(payload);
    return documentId ? { ok: true, documentId } : { ok: true };
  }

  /** 上传文件：既接受浏览器 File/Blob，也接受原生层读回的字节。 */
  async uploadDocument(
    kbId: string,
    file: { name: string; blob: Blob } | UploadFilePayload,
  ): Promise<{ ok: boolean; documentId?: string }> {
    const form = new FormData();
    if ('blob' in file) {
      form.append('file', file.blob, file.name);
    } else {
      const view = new Uint8Array(file.bytes);
      const blob = new Blob([view as BlobPart], {
        type: file.mimeType ?? 'application/octet-stream',
      });
      form.append('file', blob, file.name);
    }
    const payload = await this.client.request<unknown>(ENDPOINTS.uploadDocument(kbId), {
      method: 'POST',
      body: form,
    });
    const documentId = extractResourceId(payload);
    return documentId ? { ok: true, documentId } : { ok: true };
  }
}

export interface UploadFilePayload {
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly mimeType?: string;
}

export interface UploadOutcome {
  readonly uploaded: readonly string[];
  readonly skipped: readonly string[];
  readonly failed: readonly { readonly name: string; readonly error: string }[];
}

/**
 * 选文件 → 读字节 → 上传的完整链路。
 *
 * 三个平台的差异在这里收敛：Web 的 selectFiles 已带字节；
 * Tauri / 鸿蒙 / Wails 只给 URI，必须再走一次 `readFile`。
 */
export async function uploadPickedFiles(options: {
  readonly platform: PlatformAdapter;
  readonly service: KnowledgeService;
  readonly knowledgeBaseId: string;
  readonly pick?: { multiple?: boolean; accept?: string[] };
}): Promise<UploadOutcome> {
  const picked = await options.platform.selectFiles(options.pick ?? { multiple: false });
  return uploadFileList({ ...options, files: picked });
}

/**
 * 上传一组已知文件（拖放、剪贴板、截图等来源）。
 * 与 uploadPickedFiles 共用同一套「有字节就用，没字节就按 URI 读」策略。
 */
export async function uploadFileList(options: {
  readonly platform: PlatformAdapter;
  readonly service: KnowledgeService;
  readonly knowledgeBaseId: string;
  readonly files: readonly PickedFile[];
}): Promise<UploadOutcome> {
  const { platform, service, knowledgeBaseId, files } = options;

  const uploaded: string[] = [];
  const skipped: string[] = [];
  const failed: { name: string; error: string }[] = [];

  for (const file of files) {
    try {
      let payload: UploadFilePayload | null = null;
      if (file.bytes && file.bytes.byteLength > 0) {
        payload = { name: file.name, bytes: file.bytes, mimeType: file.mimeType };
      } else if (file.uri && platform.supports('file-read')) {
        const read = await platform.readFile(file.uri);
        payload = {
          name: read.name || file.name,
          bytes: read.bytes as Uint8Array,
          mimeType: read.mimeType,
        };
      }

      if (!payload || !payload.bytes) {
        skipped.push(file.name);
        continue;
      }

      await service.uploadDocument(knowledgeBaseId, payload);
      uploaded.push(payload.name);
    } catch (cause) {
      failed.push({
        name: file.name,
        error: cause instanceof Error ? cause.message : String(cause),
      });
    }
  }

  return { uploaded, skipped, failed };
}

/**
 * 会话快照：跨进程重启后恢复历史。
 * 只保存可安全落盘的内容（消息、引用、sessionId），不保存凭据。
 */
/**
 * 从上游返回体里取资源 id。
 * 真实上游不统一：有 `{id}`、`{data:{id}}`、`{data:{knowledge:{id}}}` 几种包装。
 */
function extractResourceId(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const record = payload as Record<string, unknown>;
  if (typeof record.id === 'string' && record.id) return record.id;

  const data = record.data;
  if (!data || typeof data !== 'object') return null;
  const nested = data as Record<string, unknown>;
  if (typeof nested.id === 'string' && nested.id) return nested.id;

  for (const key of ['knowledge', 'document', 'item', 'result']) {
    const child = nested[key];
    if (!child || typeof child !== 'object') continue;
    const childId = (child as Record<string, unknown>).id;
    if (typeof childId === 'string' && childId) return childId;
  }
  return null;
}

export type IngestEventType = 'uploaded' | 'skipped' | 'failed';

export interface IngestEvent {
  readonly type: IngestEventType;
  readonly path: string;
  readonly reason?: string;
}

export interface FolderIngestOptions {
  readonly platform: PlatformAdapter;
  readonly service: KnowledgeService;
  readonly knowledgeBaseId: string;
  readonly watchPath: string;
  /** 监听登记 id，可与其它监听并存。 */
  readonly id?: string;
  /** 允许入库的扩展名（含点，小写）。 */
  readonly accept?: readonly string[];
  readonly onEvent?: (event: IngestEvent) => void;
}

const DEFAULT_ACCEPT: readonly string[] = [
  '.md',
  '.markdown',
  '.txt',
  '.pdf',
  '.docx',
  '.pptx',
  '.xlsx',
  '.csv',
  '.json',
  '.html',
  '.png',
  '.jpg',
  '.jpeg',
];

/** 编辑器临时文件与半成品下载不应触发入库。 */
const IGNORED_SUFFIX: readonly string[] = ['.tmp', '.swp', '.swx', '.part', '.crdownload', '~'];

/** 去重窗口：同一个路径在短时间内多次事件只处理一次。 */
const SEEN_LIMIT = 500;

/**
 * 文件夹监听 → 自动入库。
 *
 * 监听本身很吵（保存一次会产生多个事件），因此这里做三件事：
 * 1. 扩展名白名单 + 临时文件过滤；
 * 2. 路径去重（保留最近 500 条）；
 * 3. 串行队列——避免并发上传把服务端打满，也保证事件顺序可预期。
 */
export class FolderIngestService {
  private readonly options: FolderIngestOptions;
  private readonly seen = new Set<string>();
  private queue: Promise<void> = Promise.resolve();
  private stopWatch: (() => void | Promise<void>) | null = null;
  private running = false;
  private uploaded = 0;
  private skipped = 0;
  private failed = 0;

  constructor(options: FolderIngestOptions) {
    this.options = options;
  }

  get isRunning(): boolean {
    return this.running;
  }

  get stats(): { uploaded: number; skipped: number; failed: number } {
    return { uploaded: this.uploaded, skipped: this.skipped, failed: this.failed };
  }

  async start(): Promise<void> {
    if (this.running) return;
    const watch = this.options.platform.watchFolder;
    if (!watch) throw new Error('当前平台不支持文件夹监听');

    this.stopWatch = await watch.call(
      this.options.platform,
      this.options.id ?? 'ingest',
      this.options.watchPath,
      (event) => {
        for (const path of event.paths) this.enqueue(path);
      },
    );
    this.running = true;
  }

  async stop(): Promise<void> {
    await this.stopWatch?.();
    this.stopWatch = null;
    this.running = false;
  }

  private enqueue(path: string): void {
    this.queue = this.queue.then(() => this.ingest(path)).catch(() => undefined);
  }

  private async ingest(path: string): Promise<void> {
    if (!this.allowed(path)) {
      this.skipped += 1;
      this.emit({ type: 'skipped', path, reason: '不在白名单或为临时文件' });
      return;
    }
    if (this.seen.has(path)) return;
    this.remember(path);

    const platform = this.options.platform;
    if (!platform.readFile || !platform.supports('file-read')) {
      this.skipped += 1;
      this.emit({ type: 'skipped', path, reason: '平台不支持按路径读取' });
      return;
    }

    try {
      const file = await platform.readFile(path);
      if (!file.bytes || file.bytes.byteLength === 0) {
        this.skipped += 1;
        this.emit({ type: 'skipped', path, reason: '文件为空或读取失败' });
        return;
      }
      await this.options.service.uploadDocument(this.options.knowledgeBaseId, {
        name: file.name,
        bytes: file.bytes,
        mimeType: file.mimeType,
      });
      this.uploaded += 1;
      this.emit({ type: 'uploaded', path });
    } catch (cause) {
      this.failed += 1;
      const reason = cause instanceof Error ? cause.message : String(cause);
      this.emit({ type: 'failed', path, reason });
      // 失败不拉黑：用户可能只是暂时没权限，下次事件应重试。
      this.seen.delete(path);
    }
  }

  private allowed(path: string): boolean {
    const lower = path.toLowerCase();
    if (IGNORED_SUFFIX.some((suffix) => lower.endsWith(suffix))) return false;
    const accept = this.options.accept ?? DEFAULT_ACCEPT;
    return accept.some((extension) => lower.endsWith(extension));
  }

  private remember(path: string): void {
    this.seen.add(path);
    if (this.seen.size > SEEN_LIMIT) {
      const oldest = this.seen.values().next().value;
      if (oldest !== undefined) this.seen.delete(oldest);
    }
  }

  private emit(event: IngestEvent): void {
    this.options.onEvent?.(event);
  }
}

/**
 * 会话快照：跨进程重启后恢复历史。
 * 只保存可安全落盘的内容（消息、引用、sessionId），不保存凭据。
 */
export interface ConversationSnapshot {
  readonly version: 1;
  readonly sessionId: string | null;
  readonly messages: readonly ChatMessage[];
  readonly savedAt: number;
}

export interface SnapshotStorage {
  read(): Promise<unknown>;
  write(value: unknown): Promise<void>;
}

export interface ConversationOptions {
  readonly client: WeKnoraHttpClient;
  readonly idFactory?: () => string;
  readonly now?: () => number;
}

/**
 * 会话状态机：管理消息序列、流式增量、引用收集、以及失败后的可恢复状态。
 * 不依赖框架状态库，直接由 mobile 的 Pinia store 与 desktop 的 store 包装。
 */
export class Conversation {
  private readonly client: WeKnoraHttpClient;
  private readonly idFactory: () => string;
  private readonly now: () => number;
  private messages: ChatMessage[] = [];
  private sessionId: string | null = null;
  private abortController: AbortController | null = null;
  private lastState: SseState = 'idle';

  constructor(options: ConversationOptions) {
    this.client = options.client;
    this.idFactory =
      options.idFactory ?? (() => `msg_${Math.random().toString(36).slice(2, 10)}`);
    this.now = options.now ?? (() => Date.now());
  }

  get history(): readonly ChatMessage[] {
    return this.messages;
  }

  get currentSessionId(): string | null {
    return this.sessionId;
  }

  get state(): SseState {
    return this.lastState;
  }

  reset(): void {
    this.messages = [];
    this.sessionId = null;
    this.lastState = 'idle';
  }

  /**
   * 发送一条消息并流式接收回答。
   * 返回最终 assistant 消息；流中断时消息标记为 error，便于“异常恢复”。
   */
  async send(input: {
    query: string;
    knowledgeBaseIds?: readonly string[];
    agentId?: string;
    stream?: boolean;
    onUpdate?: (messages: readonly ChatMessage[]) => void;
  }): Promise<ChatMessage> {
    const userMessage: ChatMessage = {
      id: this.idFactory(),
      role: 'user',
      content: input.query,
      references: [],
      status: 'done',
      createdAt: this.now(),
    };
    const assistantMessage: ChatMessage = {
      id: this.idFactory(),
      role: 'assistant',
      content: '',
      references: [],
      status: 'pending',
      createdAt: this.now(),
    };
    this.messages = [...this.messages, userMessage, assistantMessage];
    const assistantId = assistantMessage.id;
    // 非流式（stream=false）不把中间态推给 UI，避免出现「半截回答」。
    if (input.stream !== false) input.onUpdate?.(this.messages);

    // 真实上游只有 SSE 端点：stream=false 表示「收完再给结果」，过程中不回调。
    const liveUpdate = input.stream !== false;
    const patch = (updater: (message: ChatMessage) => ChatMessage): void => {
      this.messages = this.messages.map((message) =>
        message.id === assistantId ? updater(message) : message,
      );
      if (liveUpdate) input.onUpdate?.(this.messages);
    };

    const applyDelta = (delta: ChatDelta): void => {
      if (delta.type === 'text' && delta.text) {
        patch((message) => ({
          ...message,
          status: 'streaming',
          content: message.content + delta.text,
        }));
        return;
      }
      if (delta.type === 'reference' && delta.reference) {
        const reference = delta.reference;
        patch((message) => ({
          ...message,
          references: message.references.some((item) => item.id === reference.id)
            ? message.references
            : [...message.references, reference],
        }));
        return;
      }
      if (delta.type === 'error') {
        patch((message) => ({
          ...message,
          status: 'error',
          error: delta.message ?? '未知错误',
        }));
      }
    };

    this.abortController = new AbortController();
    let streamError: unknown = null;
    try {
      this.lastState = await streamChat({
        client: this.client,
        request: {
          query: input.query,
          ...(this.sessionId ? { sessionId: this.sessionId } : {}),
          ...(input.knowledgeBaseIds ? { knowledgeBaseIds: input.knowledgeBaseIds } : {}),
          ...(input.agentId ? { agentId: input.agentId } : {}),
        },
        signal: this.abortController.signal,
        // 服务端会话 id 由 api-client 在首次提问时创建并回传，后续复用。
        onSession: (id) => {
          this.sessionId = id;
        },
        onDelta: applyDelta,
        onState: (state) => {
          this.lastState = state;
        },
        // SseClient 会用重试消化异常且不向外抛，因此这里记录最后一次失败原因，
        // 否则调用方只能看到一个停在 pending 的消息（无法提示用户）。
        onError: (error) => {
          streamError = error;
        },
      });
    } catch (error) {
      streamError = error;
    }

    const answer = this.messages.find((message) => message.id === assistantId) as ChatMessage;
    if (this.lastState === 'failed' && answer.status !== 'error') {
      patch((message) => ({
        ...message,
        status: 'error',
        error:
          streamError instanceof Error
            ? streamError.message
            : streamError
              ? String(streamError)
              : '流式连接失败，请重试',
      }));
    } else if (answer.status === 'streaming') {
      patch((message) => ({ ...message, status: 'done' }));
    }
    return this.messages.find((message) => message.id === assistantId) as ChatMessage;
  }

  /** 中断当前流；已收到的内容保留，便于用户重试最后一条。 */
  abort(): void {
    this.abortController?.abort();
    this.lastState = 'closed';
  }

  /** 异常恢复：返回最后一条可重试的用户输入。 */
  lastRetryableQuery(): string | null {
    for (let index = this.messages.length - 1; index >= 0; index -= 1) {
      const message = this.messages[index];
      if (message && message.role === 'user') return message.content;
    }
    return null;
  }

  /** 导出可落盘快照。 */
  snapshot(): ConversationSnapshot {
    return {
      version: 1,
      sessionId: this.sessionId,
      messages: this.messages,
      savedAt: this.now(),
    };
  }

  /**
   * 从快照恢复。
   *
   * 未完成的流式消息（pending / streaming）一律降级为 error：
   * 进程已被杀，继续显示“生成中”会让用户永远等不到结果。
   */
  restore(snapshot: unknown): void {
    const parsed = parseSnapshot(snapshot);
    if (!parsed) return;

    this.messages = parsed.messages.map((message) =>
      message.status === 'pending' || message.status === 'streaming'
        ? { ...message, status: 'error' as const, error: message.error ?? '上次会话已中断' }
        : message,
    );
    this.sessionId = parsed.sessionId;
    this.lastState = 'idle';
  }
}

/**
 * 会话缓存：把快照写进平台提供的键值存储（scope='conversation'）。
 * 与实例数据共用 storage 端口但不同 scope，互不覆盖。
 */
export class ConversationCache {
  private readonly storage: SnapshotStorage;

  constructor(storage: SnapshotStorage) {
    this.storage = storage;
  }

  async save(snapshot: ConversationSnapshot): Promise<void> {
    await this.storage.write(snapshot);
  }

  async load(): Promise<ConversationSnapshot | null> {
    return parseSnapshot(await this.storage.read());
  }

  async clear(): Promise<void> {
    await this.storage.write(null);
  }
}

const MESSAGE_ROLES = new Set(['user', 'assistant']);
const MESSAGE_STATUSES = new Set(['pending', 'streaming', 'done', 'error']);

function parseSnapshot(raw: unknown): ConversationSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<ConversationSnapshot>;
  if (candidate.version !== 1) return null;

  const messages = Array.isArray(candidate.messages)
    ? candidate.messages.filter(isChatMessage).map((message) => ({
        id: message.id,
        role: message.role,
        content: typeof message.content === 'string' ? message.content : '',
        references: Array.isArray(message.references) ? message.references : [],
        status: message.status,
        ...(message.error ? { error: message.error } : {}),
        createdAt: typeof message.createdAt === 'number' ? message.createdAt : Date.now(),
      }))
    : [];

  return {
    version: 1,
    sessionId: typeof candidate.sessionId === 'string' ? candidate.sessionId : null,
    messages,
    savedAt: typeof candidate.savedAt === 'number' ? candidate.savedAt : Date.now(),
  };
}

function isChatMessage(value: unknown): value is ChatMessage {
  if (!value || typeof value !== 'object') return false;
  const message = value as Partial<ChatMessage>;
  return (
    typeof message.id === 'string' &&
    typeof message.role === 'string' &&
    MESSAGE_ROLES.has(message.role) &&
    typeof message.content === 'string' &&
    typeof message.status === 'string' &&
    MESSAGE_STATUSES.has(message.status)
  );
}
