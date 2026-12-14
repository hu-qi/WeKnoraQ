/**
 * Markdown / 公式 / 表格 / Mermaid 渲染的框架无关解析层。
 *
 * 为什么不用现成 Markdown 组件：移动端（TDesign Mobile）没有 Markdown 渲染器，
 * 桌面端上游用的是完整 Web 组件。抽出一层 block 模型后，
 * 移动端用轻量 Vue 组件逐 block 渲染，桌面端可直接复用上游组件。
 */

export type InlineToken =
  | { readonly type: 'text'; readonly value: string }
  | { readonly type: 'code'; readonly value: string }
  | { readonly type: 'strong'; readonly value: string }
  | { readonly type: 'em'; readonly value: string }
  | { readonly type: 'link'; readonly value: string; readonly href: string }
  | { readonly type: 'math'; readonly value: string; readonly display: boolean };

export type MarkdownBlock =
  | { readonly type: 'heading'; readonly level: 1 | 2 | 3 | 4 | 5 | 6; readonly text: string; readonly tokens: readonly InlineToken[] }
  | { readonly type: 'paragraph'; readonly text: string; readonly tokens: readonly InlineToken[] }
  | { readonly type: 'code'; readonly lang: string; readonly code: string }
  | { readonly type: 'mermaid'; readonly code: string }
  | { readonly type: 'table'; readonly header: readonly string[]; readonly rows: readonly (readonly string[])[] }
  | { readonly type: 'list'; readonly ordered: boolean; readonly items: readonly string[] }
  | { readonly type: 'quote'; readonly text: string }
  | { readonly type: 'divider' };

const MERMAID_LANGS = new Set(['mermaid', 'mmd']);

/** 逐行解析为结构化 block，避免移动端引入重型 Markdown 依赖。 */
export function parseMarkdown(source: string): readonly MarkdownBlock[] {
  const lines = (source ?? '').replace(/\r\n?/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? '';

    if (!line.trim()) {
      index += 1;
      continue;
    }

    const fence = /^```([\w+-]*)\s*$/.exec(line.trim());
    if (fence) {
      const lang = (fence[1] ?? '').toLowerCase();
      const collected: string[] = [];
      index += 1;
      while (index < lines.length && !/^```\s*$/.test((lines[index] ?? '').trim())) {
        collected.push(lines[index] ?? '');
        index += 1;
      }
      index += 1;
      const code = collected.join('\n');
      blocks.push(
        MERMAID_LANGS.has(lang)
          ? { type: 'mermaid', code }
          : { type: 'code', lang: lang || 'text', code },
      );
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = (heading[1] ?? '#').length as 1 | 2 | 3 | 4 | 5 | 6;
      const text = heading[2] ?? '';
      blocks.push({ type: 'heading', level, text, tokens: parseInline(text) });
      index += 1;
      continue;
    }

    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      blocks.push({ type: 'divider' });
      index += 1;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const collected: string[] = [];
      while (index < lines.length && /^>\s?/.test(lines[index] ?? '')) {
        collected.push((lines[index] ?? '').replace(/^>\s?/, ''));
        index += 1;
      }
      blocks.push({ type: 'quote', text: collected.join('\n') });
      continue;
    }

    const table = tryParseTable(lines, index);
    if (table) {
      blocks.push(table.block);
      index = table.next;
      continue;
    }

    const listMatch = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (listMatch) {
      const ordered = /^\d/.test(listMatch[2] ?? '');
      const items: string[] = [];
      while (index < lines.length) {
        const current = lines[index] ?? '';
        const match = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(current);
        if (!match || /^\d/.test(match[2] ?? '') !== ordered) break;
        items.push(match[3] ?? '');
        index += 1;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }

    const paragraph: string[] = [];
    while (index < lines.length) {
      const current = lines[index] ?? '';
      if (!current.trim()) break;
      if (/^```/.test(current.trim())) break;
      if (/^#{1,6}\s+/.test(current)) break;
      if (/^>\s?/.test(current)) break;
      if (/^(\s*)([-*+]|\d+[.)])\s+/.test(current)) break;
      paragraph.push(current);
      index += 1;
    }
    const text = paragraph.join('\n').trim();
    if (text) {
      blocks.push({ type: 'paragraph', text, tokens: parseInline(text) });
    }
  }

  return blocks;
}

function tryParseTable(
  lines: readonly string[],
  start: number,
): { block: Extract<MarkdownBlock, { type: 'table' }>; next: number } | null {
  const headerLine = lines[start] ?? '';
  if (!headerLine.includes('|')) return null;
  const separator = lines[start + 1] ?? '';
  if (!/^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(separator) && !/^\s*\|?[\s:-]+\|[\s:|-]*$/.test(separator)) {
    return null;
  }

  const header = splitRow(headerLine);
  const rows: string[][] = [];
  let index = start + 2;
  while (index < lines.length) {
    const current = lines[index] ?? '';
    if (!current.includes('|') || !current.trim()) break;
    rows.push(splitRow(current));
    index += 1;
  }
  return { block: { type: 'table', header, rows }, next: index };
}

function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

/** 行内解析：代码 / 粗体 / 斜体 / 链接 / 行内公式。 */
export function parseInline(text: string): readonly InlineToken[] {
  const tokens: InlineToken[] = [];
  const pattern =
    /(`[^`]+`)|(\*\*[^*]+\*\*)|(__[^_]+__)|(\*[^*]+\*)|(_[^_]+_)|(\[[^\]]+\]\([^)]+\))|(\$[^$]+\$)/g;
  let cursor = 0;

  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > cursor) {
      tokens.push({ type: 'text', value: text.slice(cursor, start) });
    }
    const raw = match[0];
    if (raw.startsWith('`')) {
      tokens.push({ type: 'code', value: raw.slice(1, -1) });
    } else if (raw.startsWith('**') || raw.startsWith('__')) {
      tokens.push({ type: 'strong', value: raw.slice(2, -2) });
    } else if (raw.startsWith('*') || raw.startsWith('_')) {
      tokens.push({ type: 'em', value: raw.slice(1, -1) });
    } else if (raw.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(raw);
      if (linkMatch) {
        tokens.push({ type: 'link', value: linkMatch[1] ?? '', href: linkMatch[2] ?? '' });
      } else {
        tokens.push({ type: 'text', value: raw });
      }
    } else if (raw.startsWith('$')) {
      tokens.push({ type: 'math', value: raw.slice(1, -1), display: false });
    }
    cursor = start + raw.length;
  }

  if (cursor < text.length) {
    tokens.push({ type: 'text', value: text.slice(cursor) });
  }
  return tokens;
}

/** 引用溯源渲染：把 [1] / [citation:xxx] 形式映射到引用条目。 */
export interface CitationLink {
  readonly index: number;
  readonly id: string;
  readonly title: string;
}

export function annotateCitations(
  text: string,
  references: readonly { id: string; title: string }[],
): { text: string; links: readonly CitationLink[] } {
  const links: CitationLink[] = [];
  const annotated = text.replace(/\[(?:citation:)?([\w-]+)\]/g, (match, key: string) => {
    const found = references.find((item) => item.id === key || item.title === key);
    if (!found) return match;
    const existing = links.findIndex((item) => item.id === found.id);
    const index = existing >= 0 ? existing + 1 : links.length + 1;
    if (existing < 0) links.push({ index, id: found.id, title: found.title });
    return `[${index}](${found.id})`;
  });
  return { text: annotated, links };
}

export function isMermaidLang(lang: string): boolean {
  return MERMAID_LANGS.has(lang.toLowerCase());
}
