<script setup lang="ts">
import { computed } from 'vue';
import { parseMarkdown, type MarkdownBlock } from '@weknoraq/renderer';

/**
 * 轻量 Markdown 渲染：解析层复用 @weknoraq/renderer，
 * 移动端只负责把 block 映射为 Vue 模板，避免引入重型渲染依赖。
 */
const props = defineProps<{ source: string }>();

const blocks = computed<readonly MarkdownBlock[]>(() => parseMarkdown(props.source));
</script>

<template>
  <div class="md">
    <template v-for="(block, index) in blocks" :key="index">
      <h1 v-if="block.type === 'heading' && block.level === 1">{{ block.text }}</h1>
      <h2 v-else-if="block.type === 'heading' && block.level === 2">{{ block.text }}</h2>
      <h3 v-else-if="block.type === 'heading' && block.level === 3">{{ block.text }}</h3>
      <h4 v-else-if="block.type === 'heading'">{{ block.text }}</h4>

      <p v-else-if="block.type === 'paragraph'" class="md__p">
        <template v-for="(token, tokenIndex) in block.tokens" :key="tokenIndex">
          <code v-if="token.type === 'code'" class="md__code-inline">{{ token.value }}</code>
          <strong v-else-if="token.type === 'strong'">{{ token.value }}</strong>
          <em v-else-if="token.type === 'em'">{{ token.value }}</em>
          <span v-else-if="token.type === 'math'" class="md__math">{{ token.value }}</span>
          <a
            v-else-if="token.type === 'link'"
            :href="token.href"
            target="_blank"
            rel="noreferrer"
            >{{ token.value }}</a
          >
          <span v-else>{{ token.value }}</span>
        </template>
      </p>

      <pre v-else-if="block.type === 'code'" class="md__pre"><code>{{ block.code }}</code></pre>

      <div v-else-if="block.type === 'mermaid'" class="md__mermaid">
        <div class="md__mermaid-label">Mermaid</div>
        <pre><code>{{ block.code }}</code></pre>
      </div>

      <div v-else-if="block.type === 'table'" class="md__table-wrap">
        <table class="md__table">
          <thead>
            <tr>
              <th v-for="(cell, cellIndex) in block.header" :key="cellIndex">{{ cell }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, rowIndex) in block.rows" :key="rowIndex">
              <td v-for="(cell, cellIndex) in row" :key="cellIndex">{{ cell }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <ol v-else-if="block.type === 'list' && block.ordered" class="md__list">
        <li v-for="(item, itemIndex) in block.items" :key="itemIndex">{{ item }}</li>
      </ol>
      <ul v-else-if="block.type === 'list'" class="md__list">
        <li v-for="(item, itemIndex) in block.items" :key="itemIndex">{{ item }}</li>
      </ul>

      <blockquote v-else-if="block.type === 'quote'" class="md__quote">{{ block.text }}</blockquote>

      <hr v-else-if="block.type === 'divider'" class="md__divider" />
    </template>
  </div>
</template>

<style scoped>
.md {
  font-size: 15px;
  line-height: 1.65;
  word-break: break-word;
}

.md__p {
  margin: 0 0 10px;
  white-space: pre-wrap;
}

.md h1,
.md h2,
.md h3,
.md h4 {
  margin: 14px 0 8px;
  line-height: 1.3;
}

.md__code-inline {
  background: rgba(0, 82, 217, 0.08);
  border-radius: 4px;
  padding: 1px 5px;
  font-size: 13px;
}

.md__pre {
  background: #0f172a;
  color: #e2e8f0;
  border-radius: 10px;
  padding: 12px;
  overflow-x: auto;
  font-size: 12.5px;
  line-height: 1.5;
}

.md__mermaid {
  border: 1px dashed var(--wkq-border);
  border-radius: 10px;
  padding: 8px 12px;
  margin-bottom: 10px;
}

.md__mermaid-label {
  font-size: 11px;
  color: var(--wkq-text-secondary);
  margin-bottom: 4px;
}

.md__table-wrap {
  overflow-x: auto;
  margin-bottom: 10px;
}

.md__table {
  border-collapse: collapse;
  font-size: 13px;
  min-width: 100%;
}

.md__table th,
.md__table td {
  border: 1px solid var(--wkq-border);
  padding: 6px 8px;
  text-align: left;
}

.md__table th {
  background: rgba(0, 82, 217, 0.06);
}

.md__list {
  margin: 0 0 10px;
  padding-left: 20px;
}

.md__quote {
  margin: 0 0 10px;
  padding: 6px 12px;
  border-left: 3px solid var(--wkq-primary);
  color: var(--wkq-text-secondary);
}

.md__math {
  font-family: 'Times New Roman', serif;
  font-style: italic;
}

.md__divider {
  border: 0;
  border-top: 1px solid var(--wkq-border);
  margin: 12px 0;
}
</style>
