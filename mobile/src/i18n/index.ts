import { computed, ref } from 'vue';

/**
 * 国际化：复用 Web 端的词条组织方式（zh-CN / en-US）。
 * 小程序只做了中英切换，这里保持同样的覆盖范围，但支持运行时切换与持久化。
 */

export type Locale = 'zh-CN' | 'en-US';

const DICTIONARY: Record<Locale, Record<string, string>> = {
  'zh-CN': {
    'app.title': 'WeKnoraQ',
    'nav.chat': '对话',
    'nav.knowledge': '知识库',
    'nav.agents': '智能体',
    'nav.profile': '我的',
    'connect.title': '连接知识服务',
    'connect.subtitle': '填写 WeKnora 服务地址与凭据，移动端与桌面端共用同一套实例配置。',
    'connect.serverUrl': '服务地址',
    'connect.serverPlaceholder': '例如 https://weknora.example.com',
    'connect.name': '实例名称',
    'connect.authType': '鉴权方式',
    'connect.apiKey': 'API Key',
    'connect.apiKeyPlaceholder': '粘贴租户 API Key',
    'connect.password': '账号密码',
    'connect.passwordPlaceholder': '登录密码',
    'connect.submit': '保存并连接',
    'connect.test': '测试连接',
    'connect.success': '已连接',
    'connect.failed': '连接失败',
    'chat.placeholder': '向知识库提问…',
    'chat.send': '发送',
    'chat.stop': '停止',
    'chat.empty': '选择一个知识库，开始你的第一个问题',
    'chat.selectKb': '选择知识库',
    'chat.retry': '重试',
    'chat.references': '引用来源',
    'chat.streaming': '正在生成…',
    'knowledge.title': '知识库',
    'knowledge.empty': '暂无知识库',
    'knowledge.import': 'URL 导入',
    'knowledge.importTitle': '导入网页',
    'knowledge.importPlaceholder': '粘贴网页链接',
    'knowledge.importSubmit': '导入',
    'knowledge.upload': '上传文件',
    'knowledge.documents': '文档',
    'agents.title': '智能体',
    'agents.empty': '暂未发现可用的智能体',
    'agents.start': '与其对话',
    'profile.title': '我的',
    'profile.instance': '服务连接',
    'profile.locale': '语言',
    'profile.theme': '主题',
    'profile.platform': '运行平台',
    'profile.version': '版本',
    'profile.clear': '清空当前会话',
    'common.cancel': '取消',
    'common.confirm': '确定',
    'common.loading': '加载中…',
    'common.error': '出错了',
    'common.retry': '重试',
  },
  'en-US': {
    'app.title': 'WeKnoraQ',
    'nav.chat': 'Chat',
    'nav.knowledge': 'Knowledge',
    'nav.agents': 'Agents',
    'nav.profile': 'Me',
    'connect.title': 'Connect to WeKnora',
    'connect.subtitle': 'Configure your WeKnora server once; desktop and mobile share the same instances.',
    'connect.serverUrl': 'Server URL',
    'connect.serverPlaceholder': 'e.g. https://weknora.example.com',
    'connect.name': 'Instance name',
    'connect.authType': 'Auth type',
    'connect.apiKey': 'API Key',
    'connect.apiKeyPlaceholder': 'Tenant API key',
    'connect.password': 'Password',
    'connect.passwordPlaceholder': 'Account password',
    'connect.submit': 'Save and connect',
    'connect.test': 'Test connection',
    'connect.success': 'Connected',
    'connect.failed': 'Connection failed',
    'chat.placeholder': 'Ask your knowledge base…',
    'chat.send': 'Send',
    'chat.stop': 'Stop',
    'chat.empty': 'Pick a knowledge base and ask your first question',
    'chat.selectKb': 'Knowledge bases',
    'chat.retry': 'Retry',
    'chat.references': 'Sources',
    'chat.streaming': 'Generating…',
    'knowledge.title': 'Knowledge',
    'knowledge.empty': 'No knowledge bases yet',
    'knowledge.import': 'Import URL',
    'knowledge.importTitle': 'Import a web page',
    'knowledge.importPlaceholder': 'Paste a link',
    'knowledge.importSubmit': 'Import',
    'knowledge.upload': 'Upload file',
    'knowledge.documents': 'documents',
    'agents.title': 'Agents',
    'agents.empty': 'No agent available yet',
    'agents.start': 'Chat',
    'profile.title': 'Me',
    'profile.instance': 'Server connections',
    'profile.locale': 'Language',
    'profile.theme': 'Theme',
    'profile.platform': 'Platform',
    'profile.version': 'Version',
    'profile.clear': 'Clear conversation',
    'common.cancel': 'Cancel',
    'common.confirm': 'OK',
    'common.loading': 'Loading…',
    'common.error': 'Something went wrong',
    'common.retry': 'Retry',
  },
};

const STORAGE_KEY = 'weknoraq.locale';
const locale = ref<Locale>(readLocale());

function readLocale(): Locale {
  if (typeof localStorage === 'undefined') return 'zh-CN';
  const stored = localStorage.getItem(STORAGE_KEY);
  return stored === 'en-US' ? 'en-US' : 'zh-CN';
}

export function useI18n() {
  const current = computed(() => locale.value);
  function t(key: string, fallback?: string): string {
    return DICTIONARY[locale.value][key] ?? DICTIONARY['zh-CN'][key] ?? fallback ?? key;
  }
  function setLocale(next: Locale): void {
    locale.value = next;
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, next);
    }
    if (typeof document !== 'undefined') {
      document.documentElement.lang = next;
    }
  }
  function toggle(): void {
    setLocale(locale.value === 'zh-CN' ? 'en-US' : 'zh-CN');
  }
  return { locale: current, t, setLocale, toggle };
}

export { locale as activeLocale };
