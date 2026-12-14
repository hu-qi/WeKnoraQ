import { describe, expect, it } from 'vitest';
import { toDelta } from '@weknoraq/api-client';

describe('toDelta', () => {
  it('纯文本事件原样透传', () => {
    expect(toDelta('message', '你好')).toEqual({ type: 'text', text: '你好' });
  });

  it('JSON 中的 content / delta / text 都识别', () => {
    expect(toDelta('message', JSON.stringify({ content: 'A' }))).toEqual({ type: 'text', text: 'A' });
    expect(toDelta('message', JSON.stringify({ data: { delta: 'B' } }))).toEqual({
      type: 'text',
      text: 'B',
    });
    expect(toDelta('message', JSON.stringify({ text: 'C' }))).toEqual({ type: 'text', text: 'C' });
  });

  it('识别引用并归一化字段', () => {
    const delta = toDelta(
      'message',
      JSON.stringify({
        references: [
          {
            id: 'chunk_1',
            title: '产品手册.pdf',
            knowledge_base_id: 'kb_1',
            document_id: 'doc_1',
            score: 0.87,
            snippet: '……',
            url: 'https://example.com/doc',
          },
        ],
      }),
    );
    expect(delta).toEqual({
      type: 'reference',
      reference: {
        id: 'chunk_1',
        title: '产品手册.pdf',
        knowledgeBaseId: 'kb_1',
        documentId: 'doc_1',
        score: 0.87,
        snippet: '……',
        url: 'https://example.com/doc',
      },
    });
  });

  it('结束标记兼容多种写法', () => {
    expect(toDelta('done', '')).toEqual({ type: 'done' });
    expect(toDelta('message', '[DONE]')).toEqual({ type: 'done' });
    expect(toDelta('message', JSON.stringify({ done: true }))).toEqual({ type: 'done' });
  });

  it('错误事件带出消息', () => {
    expect(toDelta('error', 'quota exceeded')).toEqual({
      type: 'error',
      message: 'quota exceeded',
    });
    expect(toDelta('message', JSON.stringify({ error: 'boom', message: 'boom' }))).toEqual({
      type: 'error',
      message: 'boom',
    });
  });

  it('无法识别的事件返回 null，避免渲染垃圾', () => {
    expect(toDelta('ping', '')).toBeNull();
    expect(toDelta('message', JSON.stringify({ heartbeat: 1 }))).toBeNull();
  });
});
