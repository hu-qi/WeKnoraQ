import { describe, expect, it } from 'vitest';
import {
  annotateCitations,
  isMermaidLang,
  parseInline,
  parseMarkdown,
} from '@weknoraq/renderer';

describe('parseMarkdown', () => {
  it('识别标题、段落与代码块', () => {
    const blocks = parseMarkdown('# 标题\n\n正文一段\n\n```ts\nconst a = 1;\n```');
    expect(blocks.map((block) => block.type)).toEqual(['heading', 'paragraph', 'code']);
    const code = blocks[2];
    expect(code).toMatchObject({ type: 'code', lang: 'ts', code: 'const a = 1;' });
  });

  it('mermaid 代码块单独归类', () => {
    const blocks = parseMarkdown('```mermaid\ngraph TD; A-->B;\n```');
    expect(blocks[0]).toEqual({ type: 'mermaid', code: 'graph TD; A-->B;' });
    expect(isMermaidLang('Mermaid')).toBe(true);
    expect(isMermaidLang('ts')).toBe(false);
  });

  it('解析表格', () => {
    const blocks = parseMarkdown('| 平台 | 状态 |\n| --- | --- |\n| 鸿蒙 | P0 |\n| Windows | P0 |');
    expect(blocks[0]).toEqual({
      type: 'table',
      header: ['平台', '状态'],
      rows: [
        ['鸿蒙', 'P0'],
        ['Windows', 'P0'],
      ],
    });
  });

  it('区分有序与无序列表', () => {
    const unordered = parseMarkdown('- a\n- b');
    expect(unordered[0]).toEqual({ type: 'list', ordered: false, items: ['a', 'b'] });

    const ordered = parseMarkdown('1. 第一步\n2. 第二步');
    expect(ordered[0]).toEqual({ type: 'list', ordered: true, items: ['第一步', '第二步'] });
  });

  it('引用与分隔线', () => {
    const blocks = parseMarkdown('> 引用内容\n\n---');
    expect(blocks[0]).toEqual({ type: 'quote', text: '引用内容' });
    expect(blocks[1]).toEqual({ type: 'divider' });
  });

  it('未闭合代码块不会丢内容', () => {
    const blocks = parseMarkdown('```js\nconsole.log(1)');
    expect(blocks[0]).toMatchObject({ type: 'code', lang: 'js', code: 'console.log(1)' });
  });
});

describe('parseInline', () => {
  it('拆分粗体、斜体、行内代码、链接与公式', () => {
    const tokens = parseInline('**粗** *斜* `code` [链接](https://a.example.com) $x^2$');
    expect(tokens.map((token) => token.type)).toEqual([
      'strong',
      'text',
      'em',
      'text',
      'code',
      'text',
      'link',
      'text',
      'math',
    ]);
    const link = tokens.find((token) => token.type === 'link');
    expect(link).toEqual({ type: 'link', value: '链接', href: 'https://a.example.com' });
  });

  it('纯文本返回单个 token', () => {
    expect(parseInline('普通文本')).toEqual([{ type: 'text', value: '普通文本' }]);
  });
});

describe('annotateCitations', () => {
  it('把 [id] 映射为序号并返回引用表', () => {
    const result = annotateCitations('结论见 [chunk_1]，补充见 [chunk_2] 与 [chunk_1]。', [
      { id: 'chunk_1', title: '手册' },
      { id: 'chunk_2', title: 'FAQ' },
    ]);
    expect(result.text).toContain('[1](chunk_1)');
    expect(result.text).toContain('[2](chunk_2)');
    expect(result.links).toEqual([
      { index: 1, id: 'chunk_1', title: '手册' },
      { index: 2, id: 'chunk_2', title: 'FAQ' },
    ]);
  });

  it('未匹配的引用保持原样', () => {
    const result = annotateCitations('[unknown] 与 [chunk_1]', [{ id: 'chunk_1', title: '手册' }]);
    expect(result.text).toContain('[unknown]');
    expect(result.links).toHaveLength(1);
  });
});
