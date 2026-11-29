import { expect, test } from 'bun:test';
import { knowledgeText } from '../src/shared/knowledge-text.ts';
import { ArangoClient } from '../src/server/arangodb.ts';
import { EnterpriseKnowledgeStore } from '../src/server/enterprise-knowledge.ts';
import { createEnterpriseKnowledgeHandler } from '../src/server/routes/enterprise-knowledge.ts';
const owner = { id: 42, username: 'owner' };
test('single knowledge body takes precedence and legacy maps are read-only fallbacks', () => {
  expect(knowledgeText({ wiki_md: '正文', wiki_md_by_language: { en: 'Old English' } })).toBe('正文');
  expect(knowledgeText({ wiki_md: '', wiki_md_by_language: { zh: '旧正文' } })).toBe('');
  expect(knowledgeText({ wiki_md_by_language: { zh: '旧中文', en: 'Old English' } })).toBe('旧中文');
  expect(knowledgeText({ data: JSON.stringify({ wiki_md_by_language: { en: 'Old English' } }) })).toBe('Old English');
});
test('knowledge writes use one scalar body and reject language-map updates', () => {
  const store = new EnterpriseKnowledgeStore(new ArangoClient({ url: 'http://arango', username: 'u', password: 'p' }));
  const first = store.patch(null, { id: 'Q1', wiki_md: '# 正文' }, 7, owner);
  expect(first.wiki_md).toBe('# 正文');
  expect(first.wiki_md_by_language).toBeUndefined();
  const second = store.patch(first, { wiki_md: '# Updated body' }, 7, owner);
  expect(knowledgeText(second)).toBe('# Updated body');
  expect(knowledgeText(store.patch(second, { wiki_md: '' }, 7, owner))).toBe('');
  expect(() => store.patch(first, { wiki_md_by_language: { en: 'Old client' } }, 7, owner)).toThrow('单一文本');
  expect(() => store.patch(first, { wiki_md: 12 }, 7, owner)).toThrow();
});
test('wiki endpoints read and save one body regardless of obsolete language parameters', async () => {
  const previousMode = process.env.KNOWLEDGE_STORAGE_BACKEND;
  process.env.KNOWLEDGE_STORAGE_BACKEND = 'arangodb';
  try {
    let node: any = { id: 'Q1', sqlite_id: 'Q1', wiki_md: '# 中文', owner_user_id: 42 };
    const store: any = {
      ensure: async () => {},
      require: async () => node,
      importSchema: async () => ({ classes: [], properties: [], ontologies: [] }),
      update: async (_db: any, _id: any, patch: any) => { node = { ...node, ...patch }; return node; },
    };
    const handler = createEnterpriseKnowledgeHandler({ store, getProject: () => ({ id: 7, name: 'app' }), getUser: () => owner, canCreate: () => true });
    async function call(path: string, body?: any) {
      const url = new URL(`http://localhost${path}`);
      const request = new Request(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
      return handler(request, url, request.method);
    }
    expect((await (await call('/api/wiki/page?db=app&entityId=Q1&lang=en'))!.json()).page.md).toBe('# 中文');
    expect((await call('/api/wiki/page/save?db=app', { entityId: 'Q1', lang: 'en', md: '# English' }))!.status).toBe(200);
    const english = await (await call('/api/wiki/page?db=app&entityId=Q1&lang=en'))!.json();
    expect(english.page.md).toBe('# English');
    expect(english.page.html).toContain('English');
    expect((await (await call('/api/wiki/page?db=app&entityId=Q1&lang=zh'))!.json()).page.md).toBe('# English');
    expect((await call('/api/wiki/page?db=app&entityId=Q1&lang=invalid!'))!.status).toBe(200);
    expect(node.wiki_md_by_language).toBeUndefined();
  } finally { if (previousMode === undefined) delete process.env.KNOWLEDGE_STORAGE_BACKEND; else process.env.KNOWLEDGE_STORAGE_BACKEND = previousMode; }
});
