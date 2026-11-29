import { expect, test } from 'bun:test';
import { knowledgeText } from '../src/shared/knowledge-text.ts';
import { ArangoClient } from '../src/server/arangodb.ts';
import { EnterpriseKnowledgeStore } from '../src/server/enterprise-knowledge.ts';
import { createEnterpriseKnowledgeHandler } from '../src/server/routes/enterprise-knowledge.ts';
const owner = { id: 42, username: 'owner' };
test('legacy body becomes Chinese and language maps retain independent values', () => {
  expect(knowledgeText({ wiki_md: '旧正文' })).toBe('旧正文');
  expect(knowledgeText({ wiki_md: '旧正文' }, 'en')).toBe('');
  expect(knowledgeText({ wiki_md: '旧字段', wiki_md_by_language: { zh: '已保存中文', en: 'English' } })).toBe('已保存中文');
  expect(knowledgeText({ wiki_md: '旧字段', wiki_md_by_language: { zh: '', en: 'English' } })).toBe('');
  expect(knowledgeText({ data: JSON.stringify({ wiki_md_by_language: { en: 'English' } }) }, 'en')).toBe('English');
});
test('stale saves are rejected per language without replacing the other language', () => {
  const store = new EnterpriseKnowledgeStore(new ArangoClient({ url: 'http://arango', username: 'u', password: 'p' }));
  const first = store.patch(null, { id: 'Q1', wiki_md_by_language: { zh: '中文', en: 'English' } }, 7, owner);
  const updated = store.patch(first, { wiki_md_by_language: { en: 'New English' }, wiki_base: { lang: 'en', md: 'English' } }, 7, owner);
  expect(() => store.patch(updated, { wiki_md_by_language: { en: 'Stale English' }, wiki_base: { lang: 'en', md: 'English' } }, 7, owner)).toThrow('其他窗口修改');
  const chinese = store.patch(updated, { wiki_md_by_language: { zh: '新中文' }, wiki_base: { lang: 'zh', md: '中文' } }, 7, owner);
  expect(chinese.wiki_md_by_language).toEqual({ zh: '新中文', en: 'New English' });
});
test('language updates preserve the other body, including explicitly cleared paragraphs', () => {
  const store = new EnterpriseKnowledgeStore(new ArangoClient({ url: 'http://arango', username: 'u', password: 'p' }));
  const first = store.patch(null, { id: 'Q1', wiki_md: '# 中文' }, 7, owner);
  const second = store.patch(first, { wiki_md_by_language: { en: '# English' } }, 7, owner);
  expect(knowledgeText(second)).toBe('# 中文');
  expect(knowledgeText(second, 'en')).toBe('# English');
  const cleared = store.patch(second, { wiki_md_by_language: { en: '' } }, 7, owner);
  expect(knowledgeText(cleared, 'en')).toBe('');
  expect(knowledgeText(cleared)).toBe('# 中文');
  expect(() => store.patch(first, { wiki_md_by_language: { fr: 'Unsupported' } }, 7, owner)).toThrow();
  expect(() => store.patch(first, { wiki_md: 12 }, 7, owner)).toThrow();
});
test('wiki endpoints return both languages and save only the selected language', async () => {
  const previousMode = process.env.KNOWLEDGE_STORAGE_BACKEND;
  process.env.KNOWLEDGE_STORAGE_BACKEND = 'arangodb';
  try {
    let node: any = { id: 'Q1', sqlite_id: 'Q1', wiki_md: '# 中文', owner_user_id: 42 };
    const store: any = {
      ensure: async () => {},
      require: async () => node,
      importSchema: async () => ({ classes: [], properties: [], ontologies: [] }),
      update: async (_db: any, _id: any, patch: any) => { node = { ...node, wiki_md_by_language: { zh: node.wiki_md, ...node.wiki_md_by_language, ...patch.wiki_md_by_language } }; return node; },
    };
    const handler = createEnterpriseKnowledgeHandler({ store, getProject: () => ({ id: 7, name: 'app' }), getUser: () => owner, canCreate: () => true });
    async function call(path: string, body?: any) {
      const url = new URL(`http://localhost${path}`);
      const request = new Request(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
      return handler(request, url, request.method);
    }
    expect((await (await call('/api/wiki/page?db=app&entityId=Q1&lang=en'))!.json()).page.md).toBe('');
    expect((await call('/api/wiki/page/save?db=app', { entityId: 'Q1', lang: 'en', md: '# English' }))!.status).toBe(200);
    const english = await (await call('/api/wiki/page?db=app&entityId=Q1&lang=en'))!.json();
    expect(english.page.md).toBe('# English');
    expect(english.page.html).toContain('English');
    expect((await (await call('/api/wiki/page?db=app&entityId=Q1&lang=zh'))!.json()).page.md).toBe('# 中文');
    expect((await call('/api/wiki/page?db=app&entityId=Q1&lang=invalid!'))!.status).toBe(400);
    expect(english.page.texts).toEqual({ zh: '# 中文', en: '# English' });
  } finally { if (previousMode === undefined) delete process.env.KNOWLEDGE_STORAGE_BACKEND; else process.env.KNOWLEDGE_STORAGE_BACKEND = previousMode; }
});
