/**
 * 多实例（服务连接）管理。
 *
 * 移动端与桌面端都允许用户连接自建的 WeKnora Server，因此“服务地址 + 鉴权”
 * 必须是可持久化的多实例结构，而不是依赖 Web 端同源部署的 BASE_URL。
 */

export type AuthType = 'password' | 'api-key';

export interface WeKnoraInstance {
  readonly id: string;
  readonly name: string;
  /** 规范化后的服务地址，形如 https://weknora.example.com */
  readonly serverUrl: string;
  readonly authType: AuthType;
  readonly tenantId?: string;
  readonly isDefault?: boolean;
}

/** 带明文凭据的输入形态，仅在注册实例时出现，不进入持久化载荷。 */
export interface WeKnoraInstanceInput extends Omit<WeKnoraInstance, 'id' | 'name' | 'serverUrl'> {
  id?: string;
  name?: string;
  serverUrl: string;
  apiKey?: string;
  password?: string;
}

export class InstanceValidationError extends Error {
  override readonly name = 'InstanceValidationError';
  constructor(
    message: string,
    readonly field: string,
  ) {
    super(message);
  }
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '[::1]']);

export function normalizeServerUrl(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    throw new InstanceValidationError('服务地址不能为空', 'serverUrl');
  }

  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `${isLocalHost(trimmed) ? 'http' : 'https'}://${trimmed}`;

  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new InstanceValidationError(`无法解析服务地址: ${raw}`, 'serverUrl');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new InstanceValidationError(`仅支持 http/https，收到 ${url.protocol}`, 'serverUrl');
  }
  if (url.username || url.password) {
    throw new InstanceValidationError('服务地址中不要内嵌账号密码，请使用鉴权字段', 'serverUrl');
  }
  if (url.search || url.hash) {
    throw new InstanceValidationError('服务地址不能包含查询串或锚点', 'serverUrl');
  }

  const path = url.pathname.replace(/\/+$/, '');
  return `${url.protocol}//${url.host}${path}`;
}

function isLocalHost(input: string): boolean {
  const host = input.split(/[/:?#]/)[0] ?? '';
  return LOCAL_HOSTS.has(host.toLowerCase());
}

export function validateInstanceInput(input: WeKnoraInstanceInput): void {
  normalizeServerUrl(input.serverUrl);
  if (input.authType !== 'password' && input.authType !== 'api-key') {
    throw new InstanceValidationError(`未知鉴权类型: ${String(input.authType)}`, 'authType');
  }
  if (input.authType === 'api-key' && !input.apiKey && !input.id) {
    throw new InstanceValidationError('API Key 鉴权需要提供 apiKey', 'apiKey');
  }
}

/** 持久化端口：具体实现由各平台提供（Web → localStorage，Tauri → store 插件）。 */
export interface InstanceStorage {
  read(): Promise<unknown>;
  write(value: unknown): Promise<void>;
}

/** 凭据端口：明文凭据只落在平台安全存储中。 */
export interface SecretsVault {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export const INSTANCE_STORAGE_KEY = 'weknoraq.instances.v1';

export function createMemoryStorage(initial?: unknown): InstanceStorage {
  let current: unknown = initial ?? null;
  return {
    async read() {
      return current;
    },
    async write(value: unknown) {
      current = value;
    },
  };
}

export function createMemoryVault(initial?: Record<string, string>): SecretsVault {
  const store = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    async get(key) {
      return store.has(key) ? (store.get(key) as string) : null;
    },
    async set(key, value) {
      store.set(key, value);
    },
    async delete(key) {
      store.delete(key);
    },
  };
}

interface PersistedInstance extends WeKnoraInstance {
  readonly secretRef: string | null;
}

interface PersistedDocument {
  readonly version: 1;
  readonly activeId: string | null;
  readonly instances: readonly PersistedInstance[];
}

const SECRET_PREFIX = 'weknoraq.instance';

export function secretRefFor(id: string): string {
  return `${SECRET_PREFIX}.${id}.credential`;
}

export interface InstanceRegistryOptions {
  readonly storage?: InstanceStorage;
  readonly vault?: SecretsVault;
  readonly idFactory?: () => string;
}

/**
 * 实例注册表：负责规范化、去重、默认实例、以及凭据与元数据分离存储。
 * 不依赖任何框架，浏览器 / Tauri / 鸿蒙 WebView 均可直接复用。
 */
export class InstanceRegistry {
  private readonly storage: InstanceStorage;
  private readonly vault: SecretsVault;
  private readonly idFactory: () => string;
  private document: PersistedDocument = { version: 1, activeId: null, instances: [] };

  constructor(options: InstanceRegistryOptions = {}) {
    this.storage = options.storage ?? createMemoryStorage();
    this.vault = options.vault ?? createMemoryVault();
    this.idFactory =
      options.idFactory ??
      (() => `inst_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`);
  }

  async load(): Promise<readonly WeKnoraInstance[]> {
    const raw = await this.storage.read();
    this.document = parseDocument(raw);
    return this.list();
  }

  list(): readonly WeKnoraInstance[] {
    return this.document.instances.map(({ secretRef: _secretRef, ...instance }) => instance);
  }

  activeId(): string | null {
    return this.document.activeId;
  }

  async add(input: WeKnoraInstanceInput): Promise<WeKnoraInstance> {
    validateInstanceInput(input);
    const serverUrl = normalizeServerUrl(input.serverUrl);
    const duplicated = this.document.instances.find(
      (item) => item.serverUrl.toLowerCase() === serverUrl.toLowerCase(),
    );
    if (duplicated) {
      throw new InstanceValidationError(`该服务地址已存在：${duplicated.name}`, 'serverUrl');
    }

    const id = input.id ?? this.idFactory();
    const credential = input.apiKey ?? input.password ?? null;
    const secretRef = credential ? secretRefFor(id) : null;
    if (credential && secretRef) {
      await this.vault.set(secretRef, credential);
    }

    const persisted: PersistedInstance = {
      id,
      name: (input.name ?? defaultNameFor(serverUrl)).trim(),
      serverUrl,
      authType: input.authType,
      ...(input.tenantId ? { tenantId: input.tenantId } : {}),
      isDefault: input.isDefault ?? this.document.instances.length === 0,
      secretRef,
    };

    this.document = {
      version: 1,
      activeId: this.document.activeId ?? id,
      instances: [...this.document.instances, persisted],
    };
    await this.persist();
    return stripSecret(persisted);
  }

  async update(
    id: string,
    patch: Partial<WeKnoraInstanceInput>,
  ): Promise<WeKnoraInstance> {
    const index = this.document.instances.findIndex((item) => item.id === id);
    if (index < 0) {
      throw new InstanceValidationError(`实例不存在: ${id}`, 'id');
    }
    const current = this.document.instances[index] as PersistedInstance;
    const serverUrl = patch.serverUrl ? normalizeServerUrl(patch.serverUrl) : current.serverUrl;
    const credential = patch.apiKey ?? patch.password;
    let secretRef = current.secretRef;
    if (typeof credential === 'string') {
      if (!credential) {
        if (secretRef) {
          await this.vault.delete(secretRef);
        }
        secretRef = null;
      } else {
        secretRef = secretRef ?? secretRefFor(id);
        await this.vault.set(secretRef, credential);
      }
    }

    const next: PersistedInstance = {
      ...current,
      name: patch.name?.trim() || current.name,
      serverUrl,
      authType: patch.authType ?? current.authType,
      tenantId: patch.tenantId ?? current.tenantId,
      isDefault: patch.isDefault ?? current.isDefault,
      secretRef,
    };
    const instances = [...this.document.instances];
    instances[index] = next;
    this.document = { ...this.document, instances };
    await this.persist();
    return stripSecret(next);
  }

  async remove(id: string): Promise<void> {
    const target = this.document.instances.find((item) => item.id === id);
    if (!target) return;
    if (target.secretRef) {
      await this.vault.delete(target.secretRef);
    }
    const instances = this.document.instances.filter((item) => item.id !== id);
    const activeId =
      this.document.activeId === id ? (instances[0]?.id ?? null) : this.document.activeId;
    this.document = { version: 1, activeId, instances };
    await this.persist();
  }

  async activate(id: string): Promise<WeKnoraInstance> {
    const target = this.document.instances.find((item) => item.id === id);
    if (!target) {
      throw new InstanceValidationError(`实例不存在: ${id}`, 'id');
    }
    this.document = { ...this.document, activeId: id };
    await this.persist();
    return stripSecret(target);
  }

  async active(): Promise<WeKnoraInstance | null> {
    const activeId = this.document.activeId;
    if (!activeId) return null;
    const found = this.document.instances.find((item) => item.id === activeId);
    return found ? stripSecret(found) : null;
  }

  async credentialOf(id: string): Promise<string | null> {
    const target = this.document.instances.find((item) => item.id === id);
    if (!target?.secretRef) return null;
    return this.vault.get(target.secretRef);
  }

  private async persist(): Promise<void> {
    await this.storage.write(this.document);
  }
}

function stripSecret(instance: PersistedInstance): WeKnoraInstance {
  const { secretRef: _secretRef, ...rest } = instance;
  return rest;
}

function defaultNameFor(serverUrl: string): string {
  try {
    return new URL(serverUrl).host;
  } catch {
    return serverUrl;
  }
}

function parseDocument(raw: unknown): PersistedDocument {
  if (!raw || typeof raw !== 'object') {
    return { version: 1, activeId: null, instances: [] };
  }
  const candidate = raw as Partial<PersistedDocument>;
  const instances = Array.isArray(candidate.instances) ? candidate.instances : [];
  const normalized = instances.filter(isPersistedInstance);
  const activeId =
    typeof candidate.activeId === 'string' &&
    normalized.some((item) => item.id === candidate.activeId)
      ? candidate.activeId
      : (normalized[0]?.id ?? null);
  return { version: 1, activeId, instances: normalized };
}

function isPersistedInstance(value: unknown): value is PersistedInstance {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<PersistedInstance>;
  return typeof item.id === 'string' && typeof item.serverUrl === 'string';
}
