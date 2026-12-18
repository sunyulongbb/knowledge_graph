import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
function section(from: string, to: string) {
  const start = html.indexOf(from);
  const end = html.indexOf(to, start);
  if (start < 0 || end < 0) throw new Error('Missing graph image code: ' + from);
  return html.slice(start, end);
}

// Exercise the real menu implementation with a different node open in the editor.
const bind = new Function('window', 'document', 'fetch', 'apiPost', 'apiPostForm', `
  const getCurrentGraphDbScope = () => window.db;
  const confirm = () => true;
  let currentContextNode;
  const nodeImageUploadInput = { addEventListener() {} };
  ${section('function ensureEntityIdPrefix(', '// View mode state')}
  ${section('function normalizeGraphImageUrl(', 'function normalizeGraphNodeData(')}
  ${section('const imageUpdates = new Set();', '(function initEntityHeaderImageDeleteBtn()')}
  return changeGraphImage;
`);

function fixture() {
  const profile = { id: 'B', can_edit: true, image: '/one.jpg', images: ['/one.jpg', '/two.jpg'] };
  const target = { ...profile };
  const node = {
    id: () => 'entity/B',
    data: (key: string | object) => typeof key === 'string' ? (target as any)[key] : Object.assign(target, key)
  };
  const record = { id: 'attr/B-photo', node_id: 'B', datatype: 'commonsMedia', property: 'P18', value: ['/one.jpg', '/two.jpg'] };
  const items: typeof record[] = [];
  const writes: any[] = [];
  const messages: string[] = [];
  const urls: URL[] = [];
  const win: any = {
    db: 'demo', location: new URL('http://localhost/'),
    kbTableNodes: [{ id: 'B', images: profile.images }], kbPendingEntityImages: ['/a.jpg'],
    kbAttrItems: [{ ...record, id: 'attr/A-photo', node_id: 'A' }],
    kbGraphUI: { error: (message: string) => messages.push(message) },
  };
  const form = { value: 'A' };
  const fetch = async (url: URL, options?: RequestInit) => {
    urls.push(url);
    if (options?.method === 'DELETE') writes.push(url.pathname);
    return Response.json(url.pathname.endsWith('/attributes') ? { items } : { node: profile });
  };
  const post = async (path: string, body: any) => {
    writes.push({ path, body });
    const images = body.images || body.value;
    Object.assign(profile, { images, image: images[0] || '' });
    return { node: profile };
  };
  const upload = async () => win.upload?.() ?? { url: '/new.jpg' };
  const change = bind(win, { getElementById: () => form }, fetch, post, upload);
  return { win, form, writes, messages, urls, items, record, target, change: (file?: File) => change(node, file) };
}

test('removing the context image keeps other pictures and leaves another editor untouched', async () => {
  const { change, writes, urls, win, target } = fixture();
  await change();
  expect(urls.every(url => url.searchParams.get('db') === 'demo' && url.searchParams.get('id') === 'entity/B')).toBe(true);
  expect(writes).toEqual([{ path: '/api/kb/nodes/update', body: { id: 'B', images: ['/two.jpg'] } }]);
  expect(target.image).toBe('/two.jpg');
  expect(win.kbTableNodes[0].images).toEqual(['/two.jpg']);
  expect(win.kbPendingEntityImages).toEqual(['/a.jpg']);
});

test('a multi-image attribute keeps its own property and the remaining value', async () => {
  const { change, form, writes, items, record, win } = fixture();
  form.value = 'entity/B';
  items.push(record);
  await change();
  expect(writes[1]).toEqual({ path: '/api/kb/attributes/save',
    body: { id: 'attr/B-photo', node_id: 'B', property: 'P18', datatype: 'commonsMedia', value: ['/two.jpg'] } });
  expect(win.kbPendingEntityImages).toEqual(['/two.jpg']);
});

test('upload preserves the previous images, even with an unsaved editor draft', async () => {
  const { change, form, writes, win, target } = fixture();
  form.value = 'B';
  win.kbEditorImagesDirty = true;
  win.kbPendingEntityImages = ['/draft.jpg'];
  await change(new File(['abc'], 'new.jpg', { type: 'image/jpeg' }));
  expect(writes[0].body.images).toEqual(['/new.jpg', '/one.jpg', '/two.jpg']);
  expect(target.image).toBe('/new.jpg');
  expect(win.kbPendingEntityImages).toEqual(['/draft.jpg']);
});

test('an unrelated attribute response or project switch cannot update an image', async () => {
  const { change, writes, items, record, win } = fixture();
  items.push({ ...record, node_id: 'A' });
  await change();
  expect(writes).toEqual([]);
  items.length = 0;
  win.upload = () => { win.db = 'other'; return { url: '/new.jpg' }; };
  await change(new File(['abc'], 'new.jpg', { type: 'image/jpeg' }));
  expect(writes).toEqual([]);
});

test('only the target image attribute is removed, with its complete encoded ID', async () => {
  const { change, writes, items, record, target } = fixture();
  items.push({ ...record, value: ['/one.jpg'] });
  await change();
  expect(writes).toEqual([
    { path: '/api/kb/nodes/update', body: { id: 'B', images: ['/two.jpg'] } },
    '/api/kb/attributes/attr%2FB-photo'
  ]);
  expect(target.image).toBe('/two.jpg');
});

test('an upload failure does not alter the node or leave the operation locked', async () => {
  const { change, writes, messages, win, target } = fixture();
  win.upload = () => { throw new Error('上传出错'); };
  await change(new File(['abc'], 'new.jpg', { type: 'image/jpeg' }));
  expect(writes).toEqual([]);
  expect(messages).toContain('上传出错');
  expect(target.image).toBe('/one.jpg');
  await change();
  expect(target.image).toBe('/two.jpg');
});

test('switching canvases in one project cancels a pending image update', async () => {
  const { win, change, writes, target } = fixture();
  win.kbGraphCanvases = { contextKey: 'demo:canvas:1' };
  win.upload = () => {
    win.kbGraphCanvases.contextKey = 'demo:canvas:2';
    return { url: '/new.jpg' };
  };
  await change(new File(['abc'], 'new.jpg', { type: 'image/jpeg' }));
  expect(writes).toEqual([]);
  expect(target.image).toBe('/one.jpg');
});
