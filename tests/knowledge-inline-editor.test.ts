import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../public/assets/scripts/knowledge-inline-editor.js', import.meta.url), 'utf8');
function setup(fetcher: any = async () => Response.json({ ok: true })) {
  const nodes: Record<string, any> = {};
  for (const id of ['wikiView', 'knowledgeBodySaveTools', 'knowledgeBodySaveStatus', 'btnKnowledgeBodyRetry', 'btnKnowledgeBodyRestore', 'btnKnowledgeBodyDone', 'knowledgeBodyParallelHint', 'btnKnowledgeBodyEdit', 'knowledgeBodyEditLanguage']) {
    nodes[id] = { innerHTML: '<p>原文</p>', dataset: {}, hidden: false, events: {}, focus() {}, addEventListener(type: string, handler: any) { this.events[type] = handler; }, setAttribute(name: string, value: string) { this[name] = value; }, removeAttribute(name: string) { delete this[name]; }, querySelector() { return null; }, replaceChildren() { this.innerHTML = ''; } };
    Object.defineProperty(nodes[id], 'textContent', { get() { return this.innerHTML.replace(/<[^>]*>/g, ''); }, set(value) { this.innerHTML = value; } });
  }
  const stored = new Map(); const timers = new Map(); let timer = 0;
  const localStorage = { getItem: (key: string) => stored.get(key) || null, setItem: (key: string, value: string) => stored.set(key, value), removeItem: (key: string) => stored.delete(key) };
  const window: any = { getCurrentDbParam: () => 'app', DOMPurify: { sanitize: (html: string) => html }, addEventListener() {} };
  const document = { readyState: 'complete', getElementById: (id: string) => nodes[id], querySelectorAll: () => [] };
  new Function('window', 'document', 'localStorage', 'location', 'fetch', 'setTimeout', 'clearTimeout', source)(window, document, localStorage, { origin: 'http://test' }, fetcher, (fn: any) => { timers.set(++timer, fn); return timer; }, (id: number) => timers.delete(id));
  const api = window.kbKnowledgeInlineEditor;
  const mount = (can_edit = true, id = 'Q1') => { api.prepare({ id, can_edit }); api.mount(`entity/${id}`, '原文'); };
  const input = (html: string) => { api.activate(); nodes.wikiView.innerHTML = html; nodes.wikiView.events.input(); };
  return { api, nodes, stored, timers, mount, input, window };
}
test('knowledge body stays in reading mode until its edit button is clicked', async () => {
  const requests: any[] = [];
  const { api, nodes, mount, input, stored } = setup(async (url: URL, init: any) => { requests.push([url, JSON.parse(init.body)]); return Response.json({ ok: true }); });
  mount();
  expect(nodes.wikiView.contentEditable).toBe('false');
  nodes.wikiView.events.click?.({ target: { closest: () => null } });
  nodes.wikiView.events.keydown({ key: 'Enter', preventDefault() {} });
  expect(nodes.wikiView.contentEditable).toBe('false');
  expect(nodes.btnKnowledgeBodyEdit.hidden).toBe(false);
  nodes.btnKnowledgeBodyEdit.events.click();
  expect(nodes.wikiView.contentEditable).toBe('true');
  expect(nodes.wikiView.role).toBe('textbox');
  expect(requests).toHaveLength(0);
  input('<p>直接修改<strong>正文</strong></p>');
  expect(stored.size).toBe(1);
  await api.save();
  expect(requests[0][0].searchParams.get('db')).toBe('app');
  expect(requests[0][1]).toEqual({ entityId: 'entity/Q1', lang: 'zh', md: '<p>直接修改<strong>正文</strong></p>', baseMd: '原文' });
  expect(nodes.knowledgeBodySaveStatus.textContent).toBe('已保存');
  expect(stored.size).toBe(0);
});
test('read-only visitors cannot edit or trigger a save', async () => {
  let calls = 0;
  const { api, nodes, mount } = setup(async () => { calls++; return Response.json({ ok: true }); });
  api.reset(); mount(false);
  expect(nodes.wikiView.contentEditable).toBe('false');
  expect(nodes.knowledgeBodySaveTools.hidden).toBe(true);
  expect(nodes.btnKnowledgeBodyEdit.hidden).toBe(true);
  await api.save(); expect(calls).toBe(0);
});
test('a failed save preserves the draft and a retry saves an intentionally empty body', async () => {
  let calls = 0;
  const { api, nodes, mount, input, stored } = setup(async () => new Response('', { status: ++calls === 1 ? 503 : 200 }));
  mount(); input(''); await api.save();
  expect(nodes.btnKnowledgeBodyRetry.hidden).toBe(false);
  expect(stored.size).toBe(1);
  await api.save(); expect(stored.size).toBe(0);
  expect(nodes.knowledgeBodySaveStatus.textContent).toBe('已保存');
});
test('new changes made during a pending save are saved afterwards', async () => {
  let finish: any; const requests: any[] = [];
  const { api, mount, input, stored } = setup(async (_url: URL, init: any) => {
    requests.push(JSON.parse(init.body));
    if (requests.length === 1) await new Promise(resolve => { finish = resolve; });
    return Response.json({ ok: true });
  });
  mount(); input('<p>First</p>'); const pending = api.save();
  input('<p>Second</p>'); finish(); await pending; await api.save();
  expect(requests.map(request => request.md)).toEqual(['<p>First</p>', '<p>Second</p>']);
  expect(requests.map(request => request.baseMd)).toEqual(['原文', '<p>First</p>']);
  expect(stored.size).toBe(0);
});
test('Chinese composition waits until completion before autosaving', async () => {
  const { api, nodes, mount, input, timers } = setup();
  mount(); api.activate(); nodes.wikiView.events.compositionstart(); input('<p>输入中</p>');
  expect(timers.size).toBe(0); await api.save();
  nodes.wikiView.events.compositionend(); expect(timers.size).toBe(1);
});
test('English edits save to English only and completion returns to reading mode', async () => {
  const writes: any[] = [];
  const { api, mount, input, nodes } = setup(async (_url: any, init: any) => { writes.push(JSON.parse(init.body)); return Response.json({ ok: true }); });
  mount(); await api.changeMode('en'); input('<p>English paragraph.</p>');
  await nodes.btnKnowledgeBodyDone.events.click();
  expect(writes[0].lang).toBe('en');
  expect(nodes.wikiView.contentEditable).toBe('false');
  await api.changeMode('zh');
  expect(nodes.wikiView.innerHTML).toBe('<p>原文</p>');
});
test('parallel paragraphs retain order, English first, and missing translations remain explicit', () => {
  const { api } = setup();
  expect(api.pairParagraphs(['English 1', 'English 2'], ['中文一'])).toEqual([
    { en: 'English 1', zh: '中文一' }, { en: 'English 2', zh: null },
  ]);
});
test('late body refresh cannot replace the English draft with Chinese DOM content', async () => {
  const { api, nodes, mount, input } = setup();
  mount(); await api.changeMode('en'); input('<p>English draft</p>');
  nodes.wikiView.innerHTML = '<p>迟到的中文内容</p>';
  api.mount('entity/Q1', '原文', { texts: { zh: '原文', en: 'Old English' }, html_by_language: { zh: '<p>原文</p>', en: '<p>Old English</p>' } });
  expect(nodes.wikiView.innerHTML).toBe('<p>English draft</p>');
  expect(nodes.wikiView.contentEditable).toBe('true');
});
test('opening the editor does not automatically substitute a saved local draft', () => {
  const { api, nodes, mount, stored } = setup();
  stored.set('kb:knowledge-body-draft:app:entity%2FQ1:zh', JSON.stringify({ base: '原文', html: '<p>旧草稿</p>' }));
  mount(); api.activate();
  expect(nodes.wikiView.innerHTML).toBe('<p>原文</p>');
  expect(nodes.btnKnowledgeBodyRestore.hidden).toBe(false);
});
test('Chinese and English save requests carry separate content versions', async () => {
  const requests: any[] = [];
  const { api, mount, input } = setup(async (_url: any, init: any) => { requests.push(JSON.parse(init.body)); return Response.json({ ok: true }); });
  mount(); input('<p>中文新版</p>'); await api.save();
  await api.changeMode('en'); input('<p>New English</p>'); await api.save();
  expect(requests.map(item => [item.lang, item.baseMd, item.md])).toEqual([
    ['zh', '原文', '<p>中文新版</p>'], ['en', '', '<p>New English</p>'],
  ]);
});

test('parallel alignment keeps a missing heading from shifting subsequent paragraphs', () => {
  const {api}=setup();
  const heading={tagName:'H2'}, en={tagName:'P'}, zh={tagName:'P'};
  expect(api.pairParagraphs([heading,en],[zh])).toEqual([{en:heading,zh:null},{en,zh}]);
  expect(api.pairParagraphs([en],[heading,zh])).toEqual([{en:null,zh:heading},{en,zh}]);
});

test('body edge cleanup removes blank HTML blocks but preserves internal spacing and media',()=>{
  const {api}=setup();
  expect(api.trimBodyEdges(' \n<p><br></p><div>&nbsp;</div><p>正文</p><p><br /></p> ')).toBe('<p>正文</p>');
  expect(api.trimBodyEdges('<p>开头</p><p><br></p><p>结尾</p>')).toBe('<p>开头</p><p><br></p><p>结尾</p>');
  expect(api.trimBodyEdges('<p><img src="/image.png"></p><p><br></p>')).toBe('<p><img src="/image.png"></p>');
  expect(api.trimBodyEdges(' \n正文\n\n')).toBe('正文');
});
