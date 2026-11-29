import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../public/assets/scripts/detail-editor.js', import.meta.url), 'utf8');
function setup() {
  const window: any = {};
  const button: any = { hidden: false };
  const document = { readyState: 'loading', addEventListener() {}, getElementById: () => button };
  class FormData { constructor(private values: any) {} get(key: string) { return this.values[key] ?? null; } }
  new Function('window', 'document', 'FormData', source)(window, document, FormData);
  return { api: window.kbDetailEditor, button, window };
}
test('detail editor builds a multilingual patch without changing unedited knowledge fields', () => {
  const { api } = setup();
  const doc = { id: 'Q1', labels: { ja: { value: '地球' } }, images: ['image.png'], type: 'planet' };
  const result = api.payload({ name_zh: ' 地球 ', name_en: 'Earth', description_en: 'Planet', aliases_en: 'Terra\nTerra\nWorld', tags: '天文\n天文', link: 'https://example.org' }, { doc, multilingual: true });
  expect(result).toEqual({ id: 'Q1', labels: { zh: '地球', en: 'Earth' }, descriptions: { zh: '', en: 'Planet' }, aliases_by_language: { zh: [], en: ['Terra', 'World'] }, tags: ['天文'], link: 'https://example.org' });
  expect(result.images).toBeUndefined();
  expect(result.type).toBeUndefined();
  expect(doc.labels.ja.value).toBe('地球');
});
test('legacy detail editor saves scalar fields and validates names and URLs', () => {
  const { api } = setup();
  const snapshot = { doc: { _id: 'entity/1' }, multilingual: false };
  const result = api.payload({ name_zh: '知识', description_zh: '描述', aliases_zh: '别名\n旧称' }, snapshot);
  expect(result.name).toBe('知识');
  expect(result.aliases).toEqual(['别名', '旧称']);
  expect(result.labels).toBeUndefined();
  expect(() => api.payload({}, snapshot)).toThrow('请填写知识名称');
  expect(() => api.payload({ name_zh: '知识', link: 'javascript:alert(1)' }, snapshot)).toThrow('链接须以');
  expect(() => api.payload({}, { doc: { id: 'Q1' }, multilingual: true })).toThrow('至少填写');
});
test('detail edit entry follows server edit permissions and clears during navigation', () => {
  const { api, button, window } = setup();
  window.getCurrentDbParam = () => 'app';
  api.show({ id: 'Q1', can_edit: false }, () => {});
  expect(button.hidden).toBe(true);
  api.show({ id: 'Q2', can_edit: true }, () => {});
  expect(button.hidden).toBe(false);
  api.reset();
  expect(button.hidden).toBe(true);
});
