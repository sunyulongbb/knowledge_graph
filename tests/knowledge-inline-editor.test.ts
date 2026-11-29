import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../public/assets/scripts/knowledge-inline-editor.js', import.meta.url), 'utf8');
function setup(fetcher: any = async () => Response.json({ ok: true })) {
  const nodes: Record<string, any> = {};
  for (const id of ['wikiView', 'knowledgeBodySaveTools', 'knowledgeBodySaveStatus', 'btnKnowledgeBodyRetry', 'btnKnowledgeBodyRestore']) {
    nodes[id] = { innerHTML: '<p>原文</p>', dataset: {}, hidden: false, events: {}, addEventListener(type: string, handler: any) { this.events[type] = handler; }, setAttribute(name: string, value: string) { this[name] = value; }, removeAttribute(name: string) { delete this[name]; }, querySelector() { return null; }, replaceChildren() { this.innerHTML = ''; } };
    Object.defineProperty(nodes[id], 'textContent', { get() { return this.innerHTML.replace(/<[^>]*>/g, ''); }, set(value) { this.innerHTML = value; } });
  }
  const stored = new Map(); const timers = new Map(); let timer = 0;
  const localStorage = { getItem: (key: string) => stored.get(key) || null, setItem: (key: string, value: string) => stored.set(key, value), removeItem: (key: string) => stored.delete(key) };
  const window: any = { getCurrentDbParam: () => 'app', DOMPurify: { sanitize: (html: string) => html }, addEventListener() {} };
  const document = { readyState: 'complete', getElementById: (id: string) => nodes[id] };
  new Function('window', 'document', 'localStorage', 'location', 'fetch', 'setTimeout', 'clearTimeout', source)(window, document, localStorage, { origin: 'http://test' }, fetcher, (fn: any) => { timers.set(++timer, fn); return timer; }, (id: number) => timers.delete(id));
  const api = window.kbKnowledgeInlineEditor;
  const mount = (can_edit = true, id = 'Q1') => { api.prepare({ id, can_edit }); api.mount(`entity/${id}`, '原文'); };
  const input = (html: string) => { nodes.wikiView.innerHTML = html; nodes.wikiView.events.input(); };
  return { api, nodes, stored, timers, mount, input, window };
}
test('knowledge body is editable immediately for editors and saves without opening a form', async () => {
  const requests: any[] = [];
  const { api, nodes, mount, input, stored } = setup(async (url: URL, init: any) => { requests.push([url, JSON.parse(init.body)]); return Response.json({ ok: true }); });
  mount();
  expect(nodes.wikiView.contentEditable).toBe('true');
  expect(nodes.wikiView.role).toBe('textbox');
  expect(requests).toHaveLength(0);
  input('<p>直接修改<strong>正文</strong></p>');
  expect(stored.size).toBe(1);
  await api.save();
  expect(requests[0][0].searchParams.get('db')).toBe('app');
  expect(requests[0][1]).toEqual({ entityId: 'entity/Q1', md: '<p>直接修改<strong>正文</strong></p>' });
  expect(nodes.knowledgeBodySaveStatus.textContent).toBe('已保存');
  expect(stored.size).toBe(0);
});
test('read-only visitors cannot edit or trigger a save', async () => {
  let calls = 0;
  const { api, nodes, mount } = setup(async () => { calls++; return Response.json({ ok: true }); });
  api.reset(); mount(false);
  expect(nodes.wikiView.contentEditable).toBe('false');
  expect(nodes.knowledgeBodySaveTools.hidden).toBe(true);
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
  expect(stored.size).toBe(0);
});
test('Chinese composition waits until completion before autosaving', async () => {
  const { api, nodes, mount, input, timers } = setup();
  mount(); nodes.wikiView.events.compositionstart(); input('<p>输入中</p>');
  expect(timers.size).toBe(0); await api.save();
  nodes.wikiView.events.compositionend(); expect(timers.size).toBe(1);
});
