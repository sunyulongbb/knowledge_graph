import { handleImageAssets } from './image-assets.ts';
import { db } from '../db.ts';
import { exportKnowledge, importKnowledge } from '../knowledge-archive.ts';
import { knowledgeText, knowledgeTexts, knowledgeTextLanguage } from '../../shared/knowledge-text.ts';
import { fetchWikipediaMarkdown } from '../wikipedia-import.ts';
import { wikidataImportStream } from '../wikidata-import-stream.ts';
import { fetchWikidataEntity, directWikidataTargets } from '../wikidata-import.ts';
import { importEnterpriseClasses } from '../enterprise-class-import.ts';
import { ClassImportError } from '../class-import.ts';
import type { EnterpriseKnowledgeSearch } from '../enterprise-search.ts';
import { sortTags } from '../tag-order.ts';
import type { EnterpriseSqliteBackup } from '../enterprise-sqlite-backup.ts';
import { prepareEntityImageValues } from '../entity-media-images.ts';
import { marked } from 'marked';
import { enterpriseKnowledgeEnabled } from '../knowledge-mode.ts';
import {
  EnterpriseKnowledgeStore, ArangoElasticsearchSync, KnowledgeStoreError,
  arangoNodeResponse, arangoAttributeResponse, canUseArangoKnowledge, cleanKnowledgeId, localizedText,
} from '../enterprise-knowledge.ts';
import type { KnowledgeUser } from '../knowledge-access.ts';
import { relationAttributeResponse } from '../relation-order.ts';
import { importEnterpriseEntities } from '../enterprise-entity-import.ts';
import { importEnterpriseOntologies } from '../enterprise-ontology-import.ts';
import { OntologyImportError } from '../ontology-import.ts';
import { hiddenKnowledgeTypes } from '../ontology-filter.ts';
import { buildRelationInsights } from '../relation-insights.ts';
import { handleEnterpriseReports } from '../enterprise-reports.ts';
import { ArangoKnowledgeSearch } from '../arango-knowledge-search.ts';
import { GeographicKnowledgeSearch } from '../geographic-search.ts';
import { deriveSchemaFromKnowledge, maintainPropertySchema } from '../schema-from-knowledge.ts';
import { EntityImportError, parseEntityImports, localizeEntityImportMedia, cleanupLocalizedEntityImport } from '../entity-import.ts';

type Doc = Record<string, any>;
type Dependencies = {
  store: EnterpriseKnowledgeStore;
  sync?: ArangoElasticsearchSync;
  backup?: EnterpriseSqliteBackup;
  search?: EnterpriseKnowledgeSearch;
  getUser: (req: Request) => KnowledgeUser | null;
  getProject: (identifier: string) => Doc | null;
  canCreate: (user: KnowledgeUser, project: Doc) => boolean;
  listProjects?: () => Doc[];
  serveMedia?: (req: Request, path: string) => Promise<Response | null>;
  getSchema?: (project: Doc) => { classes: Doc[]; ontologies: Doc[]; properties: Doc[]; ontology_properties?: Doc[] };
};
const integer = (value: string | null, fallback: number, max: number) => {
  const number = Number(value ?? fallback);
  return Number.isSafeInteger(number) && number >= 0 ? Math.min(number, max) : fallback;
};
const schemaReadPaths = new Set(['/api/kb/ontologies', '/api/kb/ontology/tree', '/api/kb/properties', '/api/kb/property_search', '/api/kb/ontology/property']);
const propertyWritePaths = new Set(['/api/kb/property_create', '/api/kb/property_update', '/api/kb/property_delete', '/api/kb/ontology/property']);
export const enterpriseMediaPath = (path: string) => /^\/static\/uploads\/(?:.*\/)?(node-images|node-videos|node-pdfs)\//i.test(path.replace(/\/{2,}/g, '/'));
export function enterpriseKnowledgePath(path: string) {
  if (path.startsWith('/api/kb/knowledge-archive/')) return true;
  if (path.startsWith('/api/kb/classes/')) return true;
  if (path === '/api/kb/tags' || path === '/api/kb/upload-image' || path.startsWith('/api/kb/image-assets')) return true;
  return enterpriseMediaPath(path) || /^\/api\/kb\/(?:discover\/|geography\/|reports(?:\/|$)|node(?:s)?(?:\/|$)|node-types$|entity(?:_|\/)|attributes(?:\/|$)|relations(?:\/|$)|graph$|edge$|stats$|classes$|gallery_|knowledge-|entry(?:\/|$)|shorts_|fetch$|clean\/)/.test(path)
    || path.startsWith('/api/wiki/') || path.startsWith('/api/knowledge/') || path.startsWith('/api/comments/') || path.startsWith('/api/sparql/import');
}
export function createEnterpriseKnowledgeHandler(deps: Dependencies) {
  const arangoSearch = new ArangoKnowledgeSearch(deps.store);
  const geographicSearch = new GeographicKnowledgeSearch(deps.store);
  return async (req: Request, url: URL, method: string): Promise<Response | null> => {
    if (!enterpriseKnowledgeEnabled() || (!enterpriseKnowledgePath(url.pathname) && !(method === 'GET' && schemaReadPaths.has(url.pathname))
      && !(method === 'POST' && ['/api/kb/ontologies', '/api/kb/classes/import', '/api/kb/ontologies/import', '/api/kb/properties/from-knowledge'].includes(url.pathname))
      && !(method === 'DELETE' && ['/api/kb/ontologies/clear', '/api/kb/ontologies', '/api/kb/classes/clear'].includes(url.pathname))
      && !(['POST', 'DELETE'].includes(method) && propertyWritePaths.has(url.pathname)))) return null;
    try {
      if (enterpriseMediaPath(url.pathname)) {
        const projects = url.searchParams.has('db') ? [deps.getProject(url.searchParams.get('db')!)].filter(Boolean) : deps.listProjects?.() || [deps.getProject('default')].filter(Boolean);
        const user = deps.getUser(req);
        let backendError: unknown;
        for (const project of projects) {
          let readable = false;
          try { readable = await deps.store.mediaReadable(project!.name, url.pathname, user); }
          catch (error: any) {
            // SQLite may still list applications not migrated to ArangoDB.
            // A missing database must not block media belonging to another app.
            if (error?.status !== 404 || error?.body?.errorNum !== 1228) backendError = error;
            continue;
          }
          if (!readable && user && /\/[a-f0-9]{64}\./.test(url.pathname)) {
            try {
              const owned = await deps.store.query(project!.name, 'FOR a IN image_assets FILTER a.owner == @owner AND @path IN [a.originalUrl, a.previewUrl, a.thumbnailUrl] LIMIT 1 RETURN 1', { owner: user.id, path: url.pathname });
              readable = owned.length > 0;
            } catch (error: any) { if (error.status !== 404) throw error; }
          }
          if (!readable && /\/[a-f0-9]{64}\.[a-z]+$/.test(url.pathname)) {
            const preview = url.pathname.replace(/\.[a-z]+$/, '.preview.webp');
            readable = await deps.store.mediaReadable(project!.name, preview, user);
          }
          if (!readable && /\.(preview|thumb)\.webp$/.test(url.pathname)) {
            const base = url.pathname.replace(/\.(preview|thumb)\.webp$/, '');
            for (const ext of ['jpg','jpeg','png','gif','webp','heic','heif','avif','bmp','ico','svg']) {
              if (await deps.store.mediaReadable(project!.name, base + '.' + ext, user)) { readable = true; break; }
            }
          }
          if (readable) return await deps.serveMedia?.(req, url.pathname) || new Response('Not Found', { status: 404 });
        }
        if (backendError) throw backendError;
        return new Response('Not Found', { status: 404 });
      }
      const project = deps.getProject(url.searchParams.get('db') || 'default');
      if (!project) throw new KnowledgeStoreError('应用不存在', 404);
      const database = project.name;
      const user = deps.getUser(req);
      const path = url.pathname;
      const store = deps.store;
      if (path === '/api/kb/knowledge-pins') {
        if (method === 'GET') {
          const rows = await store.query(database,'FOR doc IN entity FILTER doc.is_pinned == true SORT doc.pinned_at DESC RETURN doc');
          return Response.json({items:rows.filter(doc=>canUseArangoKnowledge(doc,user)).map(doc=>arangoNodeResponse(doc,user))});
        }
        if (method === 'POST') {
          if (!user) throw new KnowledgeStoreError('请先登录',401);
          const input = await req.json() as Doc;
          if (typeof input.pinned !== 'boolean' || typeof input.id !== 'string') throw new KnowledgeStoreError('置顶参数无效');
          await store.transaction(database,async trx=>{
            const node=await store.require(database,input.id,user,'manage',trx);
            await store.client.database(database,`/_api/document/entity/${node._key}`,{method:'PATCH',headers:{'x-arango-trx-id':trx},body:JSON.stringify({is_pinned:input.pinned,pinned_at:input.pinned?new Date().toISOString():null})});
          });
          return Response.json({ok:true});
        }
        return Response.json({error:'不支持的操作'},{status:405});
      }
      if (path.startsWith('/api/kb/knowledge-archive/')) {
        if (!user || (user.role !== 'admin' && Number(project.owner_user_id) !== user.id)) throw new KnowledgeStoreError('需要应用所有者或管理员权限',403);
        if (path.endsWith('/export') && method === 'GET') {
          const bytes = await exportKnowledge(store,database,Number(project.id));
          return new Response(bytes,{headers:{'Content-Type':'application/gzip','Content-Disposition':`attachment; filename="knowledge-${encodeURIComponent(database)}-${Date.now()}.json.gz"`,'Cache-Control':'no-store'}});
        }
        if (path.endsWith('/import') && method === 'POST') {
          const result = await importKnowledge(store,database,new Uint8Array(await req.arrayBuffer()));
          return Response.json({ok:true,...result});
        }
        return Response.json({error:'不支持的备份操作'},{status:405});
      }
      if (path === '/api/kb/upload-image' || path.startsWith('/api/kb/image-assets')) {
        const response = await handleImageAssets(req, url, store, project, user, Boolean(user && deps.canCreate(user, project)));
        if (path.endsWith('/associate') && response.ok && deps.sync) {
          try { await deps.sync.afterWrite(database); }
          catch (error) { console.error('Image association saved; search synchronization will retry', error); }
        }
        return response;
      }
      if (path === '/api/kb/reports' || path.startsWith('/api/kb/reports/')) {
        return await handleEnterpriseReports(req, url, method, {
          store, project, user,
          canCreate: Boolean(user && deps.canCreate(user, project)), legacySchema: () => deps.getSchema?.(project)
        });
      }
      const loggedIn = () => {
        if (!user || user.id <= 0) throw new KnowledgeStoreError('请先登录', 401);
        return user;
      };
      const synchronizeWrite = async () => {
        if (!deps.sync) return 'disabled';
        try { await deps.sync.afterWrite(database); return 'synced'; }
        catch (error) { console.error('Knowledge saved to ArangoDB; Elasticsearch synchronization will retry:', error); return 'pending'; }
      };
      if (path === '/api/kb/knowledge-sync/backup' && ['GET','POST'].includes(method)) {
        if(loggedIn().role !== 'admin') throw new KnowledgeStoreError('\u9700\u8981\u7ba1\u7406\u5458\u6743\u9650',403);
        if(!deps.backup)throw new KnowledgeStoreError('\u672a\u914d\u7f6e\u5907\u4efd',503);
        if(method==='POST') void deps.backup.flush(database).catch(error=>console.error('Manual knowledge backup failed:',error));
        return Response.json(deps.backup.progress(database),{status:method==='POST'?202:200});
      }
      if (path === '/api/kb/classes/import' && method === 'POST') {
        const current = loggedIn();
        if (!deps.canCreate(current, project)) throw new KnowledgeStoreError('需要应用成员权限才能导入分类',403);
        const raw = await req.text();
        if (new TextEncoder().encode(raw).length > 2*1024*1024) throw new ClassImportError('JSON 文件不能超过 2 MB');
        let input; try { input = JSON.parse(raw.replace(/^\uFEFF/,'')); } catch { throw new ClassImportError('JSON 格式错误'); }
        return Response.json({ok:true,...await importEnterpriseClasses(store,database,Number(project.id),input,() => deps.getSchema?.(project))});
      }
      if (['/api/kb/classes/update', '/api/kb/classes/reorder'].includes(path) && method === 'POST') {
        const current = loggedIn();
        if (!deps.canCreate(current, project)) throw new KnowledgeStoreError('需要应用成员权限才能编辑分类', 403);
        const input = await req.json() as Doc;
        await store.ensureImportSchema(database);
        const result = await store.transaction(database, async trx => {
          const seed = await store.importSchema(database, trx) || deps.getSchema?.(project);
          const schema = structuredClone({ classes: seed?.classes || [], ontologies: seed?.ontologies || [], properties: seed?.properties || [], ontology_properties: seed?.ontology_properties || [] });
          const byId = new Map(schema.classes.map(row => [row.id, row]));
          const reorder = path.endsWith('/reorder');
          const changes = reorder ? input.updates : [input];
          if (!Array.isArray(changes) || !changes.length) throw new KnowledgeStoreError('请选择要修改的分类');
          const seen = new Set();
          for (const change of changes) {
            const row = byId.get(change.id);
            if (!row || seen.has(change.id)) throw new KnowledgeStoreError('分类不存在、重复或不属于当前应用');
            seen.add(change.id);
            if (change.parent_id !== undefined) {
              const parent = change.parent_id || null;
              if (parent && !byId.has(parent)) throw new KnowledgeStoreError('目标父分类不属于当前应用');
              row.parent_id = parent;
            }
            if (change.sort_order !== undefined) {
              const order = Number(change.sort_order);
              if (!Number.isFinite(order) || order < 0) throw new KnowledgeStoreError('分类顺序无效');
              row.sort_order = order;
            }
            if (!reorder) {
              for (const field of ['name','description','color','image']) if (change[field] !== undefined) {
                if (typeof change[field] !== 'string') throw new KnowledgeStoreError('分类字段必须是文本');
                row[field] = change[field].trim();
              }
              for (const field of ['tags','analyses']) if (change[field] !== undefined) {
                if (!Array.isArray(change[field])) throw new KnowledgeStoreError('分类条目格式错误');
                row[field] = change[field];
              }
              for (const field of ['labels','descriptions']) if (change[field] !== undefined) {
                const map = change[field];
                if (!map || typeof map !== 'object' || Array.isArray(map) || Object.values(map).some(value => typeof value !== 'string')) throw new KnowledgeStoreError('多语言内容格式错误');
                row[field] = map;
                row[field === 'labels' ? 'name' : 'description'] = map.zh?.trim() || map.en?.trim() || Object.values(map).find((value: any) => value.trim()) || '';
              }
              if (!row.name) throw new KnowledgeStoreError('分类名称不能为空');
            }
          }
          for (const id of seen) {
            const ancestors = new Set();
            let cursor: any = id;
            while (cursor) {
              if (ancestors.has(cursor)) throw new KnowledgeStoreError('不能将分类移动到自身或其后代下面');
              ancestors.add(cursor); cursor = byId.get(cursor)?.parent_id;
            }
          }
          const { body } = await store.client.database(database, '/_api/document/knowledge_schema?overwriteMode=replace', {
            method: 'POST', headers: { 'x-arango-trx-id': trx }, body: JSON.stringify([{ _key: 'definitions', ...schema }]),
          });
          if (!Array.isArray(body) || body.some(row => row.error)) throw new Error('分类保存失败');
          return reorder ? { updated: changes.length } : byId.get(input.id)!;
        }, ['knowledge_schema']);
        const sync = await synchronizeWrite();
        return Response.json({ ...result, ok: true, sync });
      }
      if (path === '/api/kb/classes' && method === 'POST') {
        const current = loggedIn();
        if (!deps.canCreate(current, project)) throw new KnowledgeStoreError('需要应用成员权限才能创建分类', 403);
        const input = await req.json() as Doc;
        const name = typeof input.name === 'string' ? input.name.trim() : '';
        if (!name || name.length > 100) throw new KnowledgeStoreError('分类名称不能为空且最多 100 字');
        const parent = input.parent_id || null;
        await store.ensureImportSchema(database);
        const result = await store.transaction(database, async trx => {
          const seed = await store.importSchema(database, trx) || deps.getSchema?.(project);
          const schema = structuredClone({ classes: seed?.classes || [], ontologies: seed?.ontologies || [], properties: seed?.properties || [], ontology_properties: seed?.ontology_properties || [] });
          if (parent && !schema.classes.some(row => row.id === parent)) throw new KnowledgeStoreError('父分类不存在');
          const existing = schema.classes.find(row => (row.parent_id || null) === parent && row.name === name);
          if (existing) return existing;
          const row = { id: `class/${crypto.randomUUID()}`, name, parent_id: parent, project_id: Number(project.id), description: '', sort_order: schema.classes.length + 1 };
          schema.classes.push(row);
          const { body } = await store.client.database(database, '/_api/document/knowledge_schema?overwriteMode=replace', {
            method: 'POST', headers: { 'x-arango-trx-id': trx }, body: JSON.stringify([{ _key: 'definitions', ...schema }]),
          });
          if (!Array.isArray(body) || body.some(item => item.error)) throw new Error('分类保存失败');
          return row;
        }, ['knowledge_schema']);
        return Response.json({ ...result, parent: result.parent_id, label: result.name });
      }
      if (path === '/api/kb/ontologies' && method === 'POST') {
        const current = loggedIn();
        if (!deps.canCreate(current, project)) throw new KnowledgeStoreError('需要应用成员权限才能创建分类', 403);
        const input = await req.json() as Doc;
        const name = typeof input.name === 'string' ? input.name.trim() : '';
        if (!name || name.length > 100) throw new KnowledgeStoreError('分类名称不能为空且最多 100 字');
        const parent = input.parent_id || null;
        await store.ensureImportSchema(database);
        const result = await store.transaction(database, async trx => {
          const seed = await store.importSchema(database, trx) || deps.getSchema?.(project);
          const schema = structuredClone({ classes: seed?.classes || [], ontologies: seed?.ontologies || [], properties: seed?.properties || [], ontology_properties: seed?.ontology_properties || [] });
          if (parent && !schema.ontologies.some(row => row.id === parent)) throw new KnowledgeStoreError('父分类不存在');
          const existing = schema.ontologies.find(row => (row.parent_id || null) === parent && row.name === name);
          if (existing) return existing;
          const row = { id: `ontology/${crypto.randomUUID()}`, name, parent_id: parent, project_id: Number(project.id), description: String(input.description || '').trim(), alias: [name], color: input.color || null, display_shape: ['rectangle', 'rounded', 'circle', 'diamond', 'hexagon'].includes(input.display_shape) ? input.display_shape : 'rectangle', status: 'active', sort_order: Math.max(0, ...schema.ontologies.filter(item => (item.parent_id || null) === parent).map(item => Number(item.sort_order) || 0)) + 1 };
          schema.ontologies.push(row);
          const { body } = await store.client.database(database, '/_api/document/knowledge_schema?overwriteMode=replace', {
            method: 'POST', headers: { 'x-arango-trx-id': trx }, body: JSON.stringify([{ _key: 'definitions', ...schema }]),
          });
          if (!Array.isArray(body) || body.some(item => item.error)) throw new Error('分类保存失败');
          return row;
        }, ['knowledge_schema']);
        return Response.json({ ...result, parent: result.parent_id, label: result.name });
      }
      if (path === '/api/kb/classes/clear' && method === 'DELETE') {
        const current = loggedIn();
        if (!deps.canCreate(current, project)) throw new KnowledgeStoreError('需要应用成员权限才能清空分类', 403);
        await store.ensureImportSchema(database);
        const deleted = await store.transaction(database, async trx => {
          const seed = await store.importSchema(database, trx) || deps.getSchema?.(project);
          const schema = structuredClone({ classes: seed?.classes || [], ontologies: seed?.ontologies || [], properties: seed?.properties || [], ontology_properties: seed?.ontology_properties || [] });
          const count = schema.classes.length;
          schema.classes = [];
          await store.query(database, `FOR doc IN entity FILTER LENGTH(NOT_NULL(doc.class_ids, [])) > 0 UPDATE doc WITH { class_ids: [], updated_at: @now, updated_at_sort: @now, updated_by_user_id: @uid } IN entity`, { now: new Date().toISOString(), uid: current.id }, trx);
          const { body } = await store.client.database(database, '/_api/document/knowledge_schema?overwriteMode=replace', {
            method: 'POST', headers: { 'x-arango-trx-id': trx }, body: JSON.stringify([{ _key: 'definitions', ...schema }]),
          });
          if (!Array.isArray(body) || body.some(row => row.error)) throw new Error('Category clearing failed');
          return count;
        }, ['knowledge_schema']);
        const sync = await synchronizeWrite();
        return Response.json({ ok: true, deleted, sync });
      }
      if (path === '/api/kb/classes' && method === 'DELETE') {
        const current = loggedIn();
        if (!deps.canCreate(current, project)) throw new KnowledgeStoreError('\u9700\u8981\u5e94\u7528\u6210\u5458\u6743\u9650\u624d\u80fd\u5220\u9664\u7c7b\u578b', 403);
        const id = (url.searchParams.get('id') || '').trim();
        if (!id) throw new KnowledgeStoreError('Missing type ID');
        await store.ensureImportSchema(database);
        await store.transaction(database, async trx => {
          const seed = await store.importSchema(database, trx) || deps.getSchema?.(project);
          const schema = structuredClone({ classes: seed?.classes || [], ontologies: seed?.ontologies || [], properties: seed?.properties || [], ontology_properties: seed?.ontology_properties || [] });
          if (!schema.classes.some(row => row.id === id)) throw new KnowledgeStoreError('\u7c7b\u578b\u4e0d\u5b58\u5728', 404);
          if (schema.classes.some(row => (row.parent_id || row.parent) === id)) throw new KnowledgeStoreError('\u8bf7\u5148\u5220\u9664\u4e0b\u7ea7\u7c7b\u578b', 409);
          schema.classes = schema.classes.filter(row => row.id !== id);
          await store.query(database, `FOR doc IN entity FILTER @id IN NOT_NULL(doc.class_ids, []) UPDATE doc WITH { class_ids: REMOVE_VALUE(doc.class_ids, @id), updated_at: @now, updated_at_sort: @now, updated_by_user_id: @uid } IN entity`, { id, now:new Date().toISOString(), uid:current.id }, trx);
          const { body } = await store.client.database(database, '/_api/document/knowledge_schema?overwriteMode=replace', {
            method:'POST', headers:{ 'x-arango-trx-id':trx }, body:JSON.stringify([{ _key:'definitions', ...schema }]),
          });
          if (!Array.isArray(body) || body.some(row => row.error)) throw new Error('Type deletion failed');
        }, ['knowledge_schema']);
        const sync = await synchronizeWrite();
        return Response.json({ ok:true, sync });
      }
      if (path === '/api/kb/ontologies' && method === 'DELETE') {
        const current = loggedIn();
        if (!deps.canCreate(current, project)) throw new KnowledgeStoreError('需要应用成员权限才能删除本体', 403);
        const id = (url.searchParams.get('id') || '').trim();
        if (!id) throw new KnowledgeStoreError('缺少本体 ID');
        await store.ensureImportSchema(database);
        const deprecated = await store.transaction(database, async trx => {
          const seed = await store.importSchema(database, trx) || deps.getSchema?.(project);
          const schema = structuredClone({ classes: seed?.classes || [], ontologies: seed?.ontologies || [],
            properties: seed?.properties || [], ontology_properties: seed?.ontology_properties || [] });
          if (!schema.ontologies.some(row => row.id === id)) throw new KnowledgeStoreError('本体不存在', 404);
          const ids = new Set([id]);
          let added = true;
          while (added) {
            added = false;
            for (const row of schema.ontologies) {
              if (ids.has(row.parent_id) && !ids.has(row.id)) { ids.add(row.id); added = true; }
            }
          }
          for (const row of schema.ontologies) if (ids.has(row.id)) row.status = 'deprecated';
          const { body } = await store.client.database(database, '/_api/document/knowledge_schema?overwriteMode=replace', {
            method: 'POST', headers: { 'x-arango-trx-id': trx },
            body: JSON.stringify([{ _key: 'definitions', ...schema }]),
          });
          if (!Array.isArray(body) || body.some(row => row.error)) throw new Error('ArangoDB 本体删除失败');
          return ids.size;
        }, ['knowledge_schema']);
        return Response.json({ ok: true, deprecated });
      }
      if (path === '/api/kb/ontologies/clear' && method === 'DELETE') {
        const current = loggedIn();
        if (!deps.canCreate(current, project)) throw new KnowledgeStoreError('需要应用成员权限才能清空本体', 403);
        await store.ensureImportSchema(database);
        await store.transaction(database, async trx => {
          const saved = await store.importSchema(database, trx);
          const seed = saved || deps.getSchema?.(project);
          const { body } = await store.client.database(database, '/_api/document/knowledge_schema?overwriteMode=replace', {
            method: 'POST', headers: { 'x-arango-trx-id': trx },
            body: JSON.stringify([{ _key: 'definitions', classes: seed?.classes || [], ontologies: [], properties: [], ontology_properties: [] }]),
          });
          if (!Array.isArray(body) || body.some(row => row.error)) throw new Error('ArangoDB 本体清空失败');
        }, ['knowledge_schema']);
        return Response.json({ ok: true });
      }
      if (['POST', 'DELETE'].includes(method) && propertyWritePaths.has(path)) {
        const current = loggedIn();
        if (!deps.canCreate(current, project)) throw new KnowledgeStoreError('需要应用成员权限才能管理属性', 403);
        let input: Doc;
        if (method === 'DELETE') input = Object.fromEntries(url.searchParams);
        else { try { input = await req.json(); } catch { throw new KnowledgeStoreError('请求内容无效'); } }
        if (!input || typeof input !== 'object' || Array.isArray(input)) throw new KnowledgeStoreError('请求必须是 JSON 对象');
        const operation = path.endsWith('property_create') ? 'create' : path.endsWith('property_update') ? 'update' : path.endsWith('property_delete') ? 'delete' : method === 'DELETE' ? 'unlink' : 'link';
        return Response.json(await maintainPropertySchema(store, database, Number(project.id), operation, input, () => deps.getSchema?.(project)));
      }
      if (path === '/api/kb/properties/from-knowledge' && method === 'POST') {
        const current = loggedIn();
        if (!deps.canCreate(current, project)) throw new KnowledgeStoreError('需要应用成员权限才能反向生成属性', 403);
        let input: Doc;
        try { input = await req.json(); } catch { throw new KnowledgeStoreError('请求内容无效'); }
        if (!input || typeof input !== 'object' || Array.isArray(input) || (input.ontology_id != null && typeof input.ontology_id !== 'string')) throw new KnowledgeStoreError('本体标识无效');
        const result = await deriveSchemaFromKnowledge(store, database, Number(project.id), current, String(input.ontology_id || '').trim(), () => deps.getSchema?.(project));
        return Response.json({ ok: true, ...result });
      }
      if (path === '/api/kb/ontologies/import' && method === 'POST') {
        const current = loggedIn();
        if (!deps.canCreate(current, project)) throw new KnowledgeStoreError('仅应用成员可以导入本体', 403);
        const raw = await req.text();
        if (new TextEncoder().encode(raw).length > 5 * 1024 * 1024) return Response.json({ error: 'JSON 文件不能超过 5 MB' }, { status: 413 });
        let input: unknown;
        try { input = JSON.parse(raw.replace(/^\uFEFF/, '')); }
        catch { throw new KnowledgeStoreError('JSON 格式错误，请检查文件'); }
        const result = await importEnterpriseOntologies(store, database, Number(project.id), input, () => deps.getSchema?.(project));
        return Response.json({ ok: true, ...result });
      }
      if (['/api/kb/entity/import', '/api/kb/entity/import-wikidata'].includes(path) && method === 'POST') {
        const current = loggedIn();
        if (!deps.canCreate(current, project)) throw new KnowledgeStoreError('仅应用成员可以导入实体', 403);
        if (!deps.sync) throw new KnowledgeStoreError('未配置 Elasticsearch 同步，无法导入实体', 503);
        let input: unknown;
        try { input = await req.json(); }
        catch { throw new KnowledgeStoreError('无效的 JSON 请求'); }
        if (path === '/api/kb/entity/import-wikidata') {
          const id = (input as any)?.id;
          const downloadMedia = (input as any)?.downloadMedia !== false;
          return wikidataImportStream(async log => {
            log(5, '正在查询知识实体');
            const knowledge = await fetchWikidataEntity(id);
            // Omitted media preserves existing attachments on reimport.
            delete (knowledge.entity as any).images;
            delete (knowledge.entity as any).videos;
            log(30, '查询完成，正在写入 ArangoDB');
            const result = await importEnterpriseEntities(store, database, Number(project.id), knowledge, current, () => deps.getSchema?.(project), { referenceTrees: false });
            log(31, '正在导入维基百科知识页面');
            try {
              const existing = await store.get(database, result.entityId);
              if (existing?.wiki_md?.trim()) log(31, '已有知识页面，保留原内容');
              else {
                const markdown = await fetchWikipediaMarkdown(knowledge.entity.id);
                if (markdown) { await store.update(database, result.entityId, { wiki_md: markdown }, current); log(31, '维基百科 Markdown 已保存'); }
                else log(31, '没有中文或英文维基百科页面');
              }
            } catch (error) { log(31, `百科导入失败，继续处理：${error instanceof Error ? error.message : error}`); }
            const targets = directWikidataTargets(knowledge);
            log(32, `开始导入一层关系实体，共 ${targets.length} 个`, { entityId: result.entityId });
            // Fetch in small groups, then write sequentially to avoid schema transaction conflicts.
            for (let offset = 0; offset < targets.length; offset += 1) {
              const group = targets.slice(offset, offset + 1);
              const fetched = await Promise.allSettled(group.map(target => fetchWikidataEntity(target)));
              for (let index = 0; index < fetched.length; index++) {
                const item = fetched[index]!;
                const target = group[index];
                const progress = 32 + Math.floor((offset + index + 1) / targets.length * 17);
                if (item.status === 'rejected') {
                  log(progress, `关系实体 ${target} 查询失败：${item.reason instanceof Error ? item.reason.message : item.reason}`);
                  continue;
                }
                try {
                  await importEnterpriseEntities(store, database, Number(project.id), item.value, current, undefined, { updateCategories: false, referenceTrees: false });
                  log(progress, `已导入关系实体 ${target}：${item.value.entity.name}`);
                } catch (error) { log(progress, `关系实体 ${target} 入库失败：${error instanceof Error ? error.message : error}`); }
              }
            }
            if (downloadMedia) {
            log(50, '知识已入库，正在查询媒体文件', { entityId: result.entityId });
            try {
              const media = await fetchWikidataEntity(id, true);
              log(52, `媒体查询完成：图片 ${media.entity.images.length} 个，视频 ${media.entity.videos.length} 个`);
              const resources = [...media.entity.images.map(url => ({ kind: 'images', url })), ...media.entity.videos.map(url => ({ kind: 'videos', url }))];
              const images: string[] = [], videos: string[] = [];
              for (let index = 0; index < resources.length; index++) {
                const resource = resources[index]!;
                log(55 + Math.floor(index / resources.length * 35), `正在下载媒体 ${index + 1}/${resources.length}：${resource.url}`);
                try {
                  const localized = await localizeEntityImportMedia({ version: 1, entity: { ...knowledge.entity, images: [], videos: [], [resource.kind]: [resource.url] } }, Number(project.id), message => log(55 + Math.floor(index / resources.length * 35), message));
                  try {
                    const entity = (localized.input as any).entity;
                    images.push(...entity.images); videos.push(...entity.videos);
                    await importEnterpriseEntities(store, database, Number(project.id), { ...knowledge, entity: { ...knowledge.entity, images, videos } }, current, undefined, { referenceTrees: false });
                  } catch (error) { cleanupLocalizedEntityImport(localized.files); throw error; }
                  log(55 + Math.floor((index + 1) / resources.length * 35), '媒体已下载并关联');
                } catch (error) { log(90, `媒体下载失败：${error instanceof Error ? error.message : error}`); }
              }
              if (!resources.length) log(90, '没有可下载的图片或视频');
            } catch (error) { log(90, `媒体处理失败，知识已保留：${error instanceof Error ? error.message : error}`); }
            } else log(90, '已跳过媒体查询和下载');
            log(95, '正在同步搜索索引');
            const sync = await synchronizeWrite();
            log(100, sync === 'pending' ? '知识已入库，搜索索引等待后台同步' : '导入完成', { done: true, entityId: result.entityId });
          });
        }
        parseEntityImports(input);
        const localized = await localizeEntityImportMedia(input, Number(project.id));
        let result: Doc;
        try { result = await importEnterpriseEntities(store, database, Number(project.id), localized.input, current, () => deps.getSchema?.(project)); }
        catch (error) { cleanupLocalizedEntityImport(localized.files); throw error; }
        const sync = await synchronizeWrite();
        return Response.json({
          ok: true, ...result, filesLocalized: localized.files.length, sync,
          ...(sync === 'pending' ? { warning: '实体已保存到 ArangoDB，Elasticsearch 同步暂未完成，后台将自动重试' } : {})
        }, { status: sync === 'pending' ? 202 : 200 });
      }
      const importedSchema = await store.importSchema?.(database);
      const schema = importedSchema || deps.getSchema?.(project);
      if (method === 'GET' && schemaReadPaths.has(path)) {
        const parse = (value: any) => { try { return typeof value === 'string' ? JSON.parse(value) : value || []; } catch { return []; } };
        const status = url.searchParams.get('status') || 'active';
        const q = (url.searchParams.get('q') || '').trim().toLocaleLowerCase();
        const filter = (rows: Doc[]) => rows.filter(row => (status === 'all' || (row.status || 'active') === status)
          && (!q || [row.name, ...parse(row.alias)].some(value => String(value || '').toLocaleLowerCase().includes(q))));
        if (path === '/api/kb/properties') return Response.json(filter(schema?.properties || []).map(row => ({ ...row, alias: parse(row.alias), label: row.name })));
        if (path === '/api/kb/property_search') {
          const ontology = url.searchParams.get('ontology_id') || '';
          const typeName = (url.searchParams.get('type_name') || schema?.classes.find(row => row.id === url.searchParams.get('class_id'))?.name || '').trim().toLowerCase();
          const links = schema?.ontology_properties || [];
          const rows = filter(schema?.properties || []).map(row => {
            const ids = [...new Set(links.filter(link => link.property_id === row.id).map(link => link.ontology_id))];
            return {
              ...row, label: row.name, alias: parse(row.alias), types: parse(row.types), ontology_ids: ids,
              ontology_names: ids.map(id => schema?.ontologies.find(item => item.id === id)?.name || id), linked_to_ontology: ids.includes(ontology)
            };
          }).filter(row => (!ontology || url.searchParams.get('association_mode') !== 'linked' || row.linked_to_ontology)
            && (!typeName || parse(row.types).some((type: unknown) => String(type).trim().toLowerCase() === typeName)));
          const offset = integer(url.searchParams.get('offset'), 0, 1_000_000), limit = integer(url.searchParams.get('limit'), 20, 500);
          return Response.json({ items: rows.slice(offset, offset + limit), total: rows.length });
        }
        if (path === '/api/kb/ontology/property') {
          const ontologyId = url.searchParams.get('ontology_id');
          if (!ontologyId) throw new KnowledgeStoreError('缺少 ontology_id');
          const ontologyIds = new Set([ontologyId]);
          if (url.searchParams.get('include_inherited') === '1') {
            let current = schema?.ontologies.find(row => row.id === ontologyId);
            while (current?.parent_id && !ontologyIds.has(current.parent_id)) {
              ontologyIds.add(current.parent_id);
              current = schema?.ontologies.find(row => row.id === current!.parent_id);
            }
          }
          const links = (schema?.ontology_properties || []).filter(row => ontologyIds.has(row.ontology_id));
          return Response.json({
            items: (schema?.properties || []).filter(row => links.some(link => link.property_id === row.id)).map(row => {
              const isLocal = links.some(link => link.property_id === row.id && link.ontology_id === ontologyId);
              return { ...row, label: row.name, is_local: isLocal, inherited: !isLocal, types: parse(row.types) };
            })
          });
        }
        const rows: Doc[] = filter(schema?.ontologies || []).map(row => ({ ...row, alias: parse(row.alias) }));
        if (path === '/api/kb/ontologies') return Response.json(rows);
        const flat = rows.filter(row => row.name !== '实体条目' && !row.alias.includes('Wikibase Item'));
        const tree = (parent: string | null, ancestors = new Set<string>()): Doc[] => flat.filter(row => (row.parent_id || null) === parent && !ancestors.has(row.id))
          .map(row => ({ ...row, label: row.name, children: tree(row.id, new Set([...ancestors, row.id])) }));
        return Response.json({ items: tree(null), flat });
      }
      const resultNode = (node: Doc) => {
        const result = arangoNodeResponse(node, user);
        const publisherId = Number(node.publisher_user_id || node.owner_user_id || project.owner_user_id);
        const publisher = publisherId > 0 ? db.query('SELECT id,username,display_name,avatar FROM users WHERE id=?').get(publisherId) as Doc | null : null;
        result.publisher_user_id = publisherId || null;
        if (publisher) result.publisher = { id: publisher.id, username: publisher.username,
          displayName: publisher.display_name || publisher.username, avatar: publisher.avatar || '' };
        if (!schema) return result;
        const classes = schema.classes.filter(cls => result.categoryIds.includes(cls.id));
        const ancestors = new Set<string>();
        const classById = new Map(schema.classes.map(cls => [cls.id, cls]));
        for (const cls of classes) {
          const visited = new Set<string>([cls.id]);
          let parent = cls.parent_id;
          while (parent && !visited.has(parent)) {
            visited.add(parent); ancestors.add(parent);
            parent = classById.get(parent)?.parent_id;
          }
        }
        const displayClasses = classes.filter(cls => !ancestors.has(cls.id));
        const ontology = schema.ontologies.find(type => type.id === node.type || type.name === node.type);
        return {
          ...result, classes, categoryLabels: displayClasses.map(cls => cls.name),
          classLabel: displayClasses.map(cls => cls.name).join('、') || null, color: ontology?.color || classes[0]?.color || null,
          ontology: ontology || null, typeLabel: ontology?.name || result.typeLabel
        };
      };
      const graphNode = (node: Doc) => {
        // Cytoscape clients interpret a top-level `data` field as an element
        // wrapper. Business JSON has already been flattened by resultNode.
        const { data, ...fields } = resultNode(node);
        return fields;
      };
      await store.ensure(database);
      let body: Doc = {};
      if (['POST', 'PUT', 'PATCH'].includes(method)) {
        try { body = req.body === null && /^\/api\/knowledge\/[^/]+\/(like|share)$/.test(path) ? {} : await req.json(); }
        catch { throw new KnowledgeStoreError('无效的 JSON 请求'); }
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new KnowledgeStoreError('请求必须是 JSON 对象');
      }
      const id = cleanKnowledgeId(url.searchParams.get('id') || url.searchParams.get('entityId') || url.searchParams.get('entity_id') || body.id || body.entityId || body.entity_id);
      if (path === '/api/kb/entity/sync-attributes' && method === 'POST') {
        const current = loggedIn();
        const node = await store.get(database, id);
        if (!node || !canUseArangoKnowledge(node, current, 'edit')) throw new KnowledgeStoreError('知识不存在或无编辑权限', 403);
        if (!deps.canCreate(current, project)) throw new KnowledgeStoreError('仅应用成员可以同步关联实体', 403);
        const wikidataId = /^Q[1-9][0-9]*$/.test(id) ? id : String(node.link || '').match(/^https:\/\/www\.wikidata\.org\/wiki\/(Q[1-9][0-9]*)$/)?.[1];
        if (!wikidataId) return Response.json({ error: '请先通过同步百科添加 Wikidata ID', code: 'WIKIDATA_ID_REQUIRED' }, { status: 400 });
        return wikidataImportStream(async log => {
          log(10, '正在获取 Wikidata 属性（过滤外部标识符）');
          const data = await fetchWikidataEntity(wikidataId);
          const aligned = new Map<string, string>([[wikidataId, id]]);
          const targetLabels = new Map<string, string>([[wikidataId, localizedText(node.labels) || data.entity.name]]);
          for (const attribute of data.entity.attributes) for (const value of attribute.value) {
            if (value && typeof value === 'object' && value.label_zh) targetLabels.set(value.id, value.label_zh);
          }
          const targets = directWikidataTargets(data).filter(target => target !== id);
          for (const [index, target] of targets.entries()) {
            const progress = 10 + Math.floor((index + 1) / targets.length * 40);
            const existingTarget = await store.get(database, target);
            if (existingTarget) {
              if (!canUseArangoKnowledge(existingTarget, current, 'read')) throw new KnowledgeStoreError('关联实体不存在或无访问权限', 403);
              aligned.set(target, cleanKnowledgeId(existingTarget.sqlite_id || existingTarget.id || target));
              if (!targetLabels.has(target)) targetLabels.set(target, localizedText(existingTarget.labels));
              log(progress, `关联实体 ${target} 已在库中`);
              continue;
            }
            log(progress, `正在导入关联实体 ${target}`);
            const related = await fetchWikidataEntity(target);
            if (!targetLabels.has(target)) targetLabels.set(target, related.entity.name);
            const names = [related.entity.name, ...data.entity.attributes.flatMap(attribute => attribute.value)
              .filter(value => value && typeof value === 'object' && value.id === target)
              .map(value => value.label_zh)].filter(name => name && name !== target).map(name => String(name).trim().toLocaleLowerCase());
            const candidates = (await store.query(database, `FOR doc IN entity
              LET names = APPEND(VALUES(NOT_NULL(doc.labels, {}))[*].value, FLATTEN(VALUES(NOT_NULL(doc.aliases, {})))[*].value)
              FILTER doc.link == @link OR LENGTH(INTERSECTION(@names, (FOR name IN names RETURN LOWER(TRIM(name))))) > 0
              RETURN doc`, { link: related.entity.link, names })).filter(candidate => canUseArangoKnowledge(candidate, current, 'read'));
            const linked = candidates.filter(candidate => candidate.link === related.entity.link);
            const matches = linked.length ? linked : candidates;
            if (matches.length > 1) throw new KnowledgeStoreError(`关联实体 ${target}（${related.entity.name}）匹配到多个已有实体，请先确认对应关系后重试`, 409);
            if (matches.length === 1) {
              const matched = matches[0];
              aligned.set(target, cleanKnowledgeId(matched.sqlite_id || matched.id));
              log(progress, `已对齐已有实体 ${related.entity.name}，复用知识库关联`);
              continue;
            }
            // Import this direct target without expanding its own relationships.
            // Its statement values remain references until explicitly synchronized.
            const entity = { ...related.entity, visibility: node.visibility || 'private',
              attributes: related.entity.attributes.filter(attribute => attribute.datatype !== 'wikibase-item') };
            delete (entity as any).images;
            delete (entity as any).videos;
            await importEnterpriseEntities(store, database, Number(project.id), { version: 1, entity }, current,
              () => deps.getSchema?.(project), { updateTrees: false, updateCategories: false, referenceTrees: false });
            log(progress, `已导入关联实体 ${target}：${entity.name}`);
            aligned.set(target, target);
          }
          const existing = await store.attributes(database, id);
          const attributes = data.entity.attributes.filter(attribute => attribute.datatype !== 'external-id');
          for (const [index, attribute] of attributes.entries()) {
            const previous = existing.find(item => item.key === attribute.id);
            await store.saveAttribute(database, { ...(previous ? { id: previous.id } : {}), node_id: id, property: attribute.id,
              property_name_snapshot: attribute.name, datatype: attribute.datatype,
              value: attribute.datatype === 'wikibase-item' ? [...new Map(attribute.value.map(value => {
                const label = targetLabels.get(value.id) || value.label_zh || '未命名实体';
                const resolved = { ...value, id: aligned.get(value.id) || value.id, label_zh: label, entity_label_zh: label };
                return [resolved.id, resolved] as const;
              })).values()] : attribute.value }, current);
            log(50 + Math.floor((index + 1) / attributes.length * 40), `已同步 ${attribute.name}`);
          }
          const sync = await synchronizeWrite();
          log(100, `已同步 ${attributes.length} 项属性${sync === 'pending' ? '，索引等待同步' : ''}`, { done: true, entityId: id });
        });
      }
      if (path === '/api/kb/entity/sync-wikipedia' && method === 'POST') {
        const current = loggedIn();
        const node = await store.get(database, id);
        if (!node || !canUseArangoKnowledge(node, current, 'edit')) throw new KnowledgeStoreError('知识不存在或无编辑权限', 403);
        const wikidataId = /^Q[1-9][0-9]*$/.test(id) ? id : String(node.link || '').match(/^https:\/\/www\.wikidata\.org\/wiki\/(Q[1-9][0-9]*)$/)?.[1];
        if (!wikidataId) return Response.json({ error: '请先为此知识添加 Wikidata ID，再同步 Wiki 百科', code: 'WIKIDATA_ID_REQUIRED' }, { status: 400 });
        if (String(node.wiki_md || '').trim() && body.overwrite !== true) {
          return Response.json({ error: '知识页面已有内容，请确认是否覆盖', code: 'WIKI_OVERWRITE_REQUIRED' }, { status: 409 });
        }
        return wikidataImportStream(async log => {
          log(10, '正在获取 Wikipedia 百科页面（优先中文）');
          const markdown = await fetchWikipediaMarkdown(wikidataId);
          if (!markdown) throw new KnowledgeStoreError('此实体没有中文或英文 Wikipedia 页面');
          log(70, '已转换为 Markdown，正在保存知识页面');
          const latest = await store.get(database, id);
          if (String(latest?.wiki_md || '') !== String(node.wiki_md || '')) throw new KnowledgeStoreError('知识页面在同步期间已修改，请重新同步');
          await store.update(database, id, { wiki_md: markdown }, current);
          log(90, '百科已保存，正在同步索引');
          const sync = await synchronizeWrite();
          log(100, sync === 'pending' ? '百科已保存，索引等待同步' : 'Wikipedia 百科同步完成', { done: true, entityId: id });
        });
      }
      if (path === '/api/kb/entity/sync-media' && method === 'POST') {
        const current = loggedIn();
        const node = await store.get(database, id);
        if (!node || !canUseArangoKnowledge(node, current, 'edit')) throw new KnowledgeStoreError('知识不存在或无编辑权限', 403);
        const wikidataId = /^Q[1-9][0-9]*$/.test(id) ? id : String(node.link || '').match(/^https:\/\/www\.wikidata\.org\/wiki\/(Q[1-9][0-9]*)$/)?.[1];
        if (!wikidataId) throw new KnowledgeStoreError('此知识没有 Wikidata 实体 ID');
        return wikidataImportStream(async log => {
          log(5, '正在查询图片和视频');
          const media = await fetchWikidataEntity(wikidataId, true);
          const resources = [...media.entity.images.map(url => ({ kind: 'images', url })), ...media.entity.videos.map(url => ({ kind: 'videos', url }))];
          log(10, `找到图片 ${media.entity.images.length} 个，视频 ${media.entity.videos.length} 个`);
          for (let index = 0; index < resources.length; index++) {
            const resource = resources[index]!;
            const progress = 10 + Math.floor(index / resources.length * 80);
            log(progress, `正在同步 ${index + 1}/${resources.length}：${resource.url}`);
            let files: string[] = [];
            try {
              const localized = await localizeEntityImportMedia({ version: 1, entity: { [resource.kind]: [resource.url] } }, Number(project.id), message => log(progress, message));
              files = localized.files;
              const latest = await store.get(database, id);
              const rawMedia = latest?.[resource.kind];
              const existing = typeof rawMedia === 'string' ? JSON.parse(rawMedia || '[]') : rawMedia;
              const downloaded = (localized.input as any).entity[resource.kind];
              await store.update(database, id, { [resource.kind]: [...new Set([...(Array.isArray(existing) ? existing : []), ...downloaded])] }, current);
              log(progress, '已保存到本地知识库');
            } catch (error) { cleanupLocalizedEntityImport(files); log(progress, `同步失败：${error instanceof Error ? error.message : error}`); }
          }
          const sync = await synchronizeWrite();
          log(100, sync === 'pending' ? '媒体处理结束，索引等待同步' : '媒体处理结束', { done: true, entityId: id });
        });
      }
      if (path === '/api/kb/geography/viewport' && method === 'GET') {
        const selected = url.searchParams.get('class_id');
        const classes = selected ? new Set([selected]) : null;
        if (classes && schema) {
          let added = true;
          while (added) { added = false; for (const row of schema.classes) if (classes.has(row.parent_id) && !classes.has(row.id)) { classes.add(row.id); added = true; } }
        }
        const result = await geographicSearch.search(database, url.searchParams, user, classes ? [...classes] : null,
          url.searchParams.get('hide_entity') === '1' ? hiddenKnowledgeTypes(schema?.ontologies) : []);
        return Response.json({ ...result, items: result.items.map(item => ({ ...item, node: resultNode(item.node) })), source: 'arangodb-geo' });
      }
      if (path === '/api/kb/entity/relationships' && method === 'POST') {
        if (!Array.isArray(body.ids) || body.ids.length > 100 || body.ids.some((id: unknown) => typeof id !== 'string' || !id.trim() || id.length > 512)) {
          throw new KnowledgeStoreError('请提供不超过 100 个有效实体 ID');
        }
        if (!body.ids.length) return Response.json({ items: [] });
        const rows = await store.relationshipCards(database, body.ids, user);
        return Response.json({
          items: rows.map(row => ({
            node: resultNode(row.node), truncated: row.truncated,
            relations: row.relations.map((relation: Doc) => ({
              node: resultNode(relation.node),
              propertyId: relation.edge.property_id, propertyName: relation.edge.property_name || relation.edge.property_id || '关联',
              direction: relation.edge._from === row.node._id ? 'outgoing' : 'incoming'
            }))
          }))
        });
      }
        const interaction = path.match(/^\/api\/knowledge\/([^/]+)(?:\/(interaction|comments|like|share))?$/);
        const commentDelete = path.match(/^\/api\/comments\/([^/]+)$/);
        if (interaction || (commentDelete && method === 'DELETE')) {
          let nodeId = interaction ? cleanKnowledgeId(decodeURIComponent(interaction[1])) : '';
          const action = interaction?.[2] || (commentDelete ? 'comments' : 'interaction');
          if (!((method === 'GET' && ['interaction', 'comments'].includes(action))
            || (method === 'POST' && ['comments', 'like', 'share'].includes(action))
            || (method === 'DELETE' && (action === 'like' || commentDelete)))) {
            return Response.json({ error: '不支持的请求方法' }, { status: 405 });
          }
          if (method !== 'GET') loggedIn();
          if (commentDelete) {
            const rows = await store.query(database, `FOR doc IN entity
            FILTER @commentId IN NOT_NULL(doc.interactions.comments, [])[*].id
            LIMIT 1 RETURN { id: doc.sqlite_id || doc.id }`, { commentId: decodeURIComponent(commentDelete[1]) });
            if (!rows.length) throw new KnowledgeStoreError('评论不存在', 404);
            nodeId = rows[0].id;
          }
          const result = await store.interact(database, nodeId, user, action, method,
            { ...body, commentId: commentDelete ? decodeURIComponent(commentDelete[1]) : undefined });
          const shareUrl = new URL('/kb/detail', url.origin);
          shareUrl.searchParams.set('id', nodeId);
          shareUrl.searchParams.set('db', database);
          return Response.json({
            ...result, ...(method !== 'GET' ? { success: true, sync: await synchronizeWrite() } : {}),
            ...(action === 'share' ? { shareUrl: shareUrl.toString() } : {})
          }, { status: action === 'comments' && method === 'POST' ? 201 : 200 });
        }
        if (['/api/kb/entity_search', '/api/kb/discover/search'].includes(path) && method === 'GET') {
          await deps.store.query(database, `FOR doc IN entity
            FILTER doc.publisher_user_id == null OR doc.publisher_user_id == 0
            LET publisher = doc.owner_user_id != null AND doc.owner_user_id > 0 ? doc.owner_user_id : @owner
            FILTER publisher != null AND publisher > 0
            UPDATE doc WITH {publisher_user_id:publisher} IN entity`, {owner: project.owner_user_id || null});
          const discovery = path === '/api/kb/discover/search';
          const backend = discovery ? 'elasticsearch' : 'arangosearch';
          if (discovery && !deps.search) throw new KnowledgeStoreError('未配置 Elasticsearch 首页与检索服务', 503);
          const classId = url.searchParams.get('class_id');
          let classIds: string[] | null = classId ? [classId] : null;
          if (classId && schema) {
            const descendants = new Set([classId]);
            let added = true;
            while (added) {
              added = false;
              for (const cls of schema.classes) if (descendants.has(cls.parent_id || cls.parent) && !descendants.has(cls.id)) { descendants.add(cls.id); added = true; }
            }
            classIds = [...descendants];
          }
          let page;
          const selectedType = url.searchParams.get('type');
          const discoveryTypes = discovery && selectedType ? new Set([selectedType]) : null;
          if (discoveryTypes && schema) {
            let added = true;
            while (added) {
              added = false;
              for (const type of schema.ontologies) if (discoveryTypes.has(type.parent_id) && !discoveryTypes.has(type.id)) { discoveryTypes.add(type.id); added = true; }
            }
          }
          const propertyInput = url.searchParams.get('property_id');
          const propertyId = discovery && propertyInput ? schema?.properties.find(property => property.id === propertyInput || String(property.name || '').trim().toLowerCase() === propertyInput.trim().toLowerCase())?.id || propertyInput : propertyInput;
          if (discovery) {
            const month = url.searchParams.get('publication_month');
            const year = url.searchParams.get('publication_year');
            if (year && !/^\d{4}$/.test(year)) throw new KnowledgeStoreError('发布年份格式无效');
            if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new KnowledgeStoreError('发布月份格式无效');
            const from = url.searchParams.get('updated_from'), to = url.searchParams.get('updated_to');
            if ([from, to].some(date => date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date))) throw new KnowledgeStoreError('更新时间格式无效');
            if (from && to && from > to) throw new KnowledgeStoreError('开始日期不能晚于结束日期');
          }
          try {
            page = await (discovery && !url.searchParams.get('tag')?.trim() ? deps.search! : arangoSearch).search(database, user, {
              tag: discovery ? url.searchParams.get('tag') : null, q: url.searchParams.get('q'), limit: integer(url.searchParams.get('limit'), 20, 500),
              offset: integer(url.searchParams.get('offset'), 0, 1_000_000),
              classIds, type: discoveryTypes ? null : selectedType, ...(discoveryTypes ? { includeTypes: [...discoveryTypes] } : {}), order: url.searchParams.get('order'),
              emptyType: url.searchParams.has('type') && url.searchParams.get('type') === '',
              hasTags: ['0','1'].includes(url.searchParams.get('has_tags') || '') ? url.searchParams.get('has_tags') === '1' : undefined,
              hasCategory: ['0','1'].includes(url.searchParams.get('has_category') || '') ? url.searchParams.get('has_category') === '1' : undefined,
              hasImage: ['1', 'true'].includes(url.searchParams.get('has_image') || ''),
              hasMedia: ['1', 'true'].includes(url.searchParams.get('has_media') || ''),
              propertyId, propertyValue: url.searchParams.get('property_value'),
              ...(discovery ? {
                dateField: url.searchParams.get('date_field') === 'updated' ? 'updated' : 'created', publicationMonths: url.searchParams.get('publication_months') === '1', publicationMonth: url.searchParams.get('publication_month'), publicationYear:url.searchParams.get('publication_year'),
                matchMode: url.searchParams.get('match_mode'), searchScope: url.searchParams.get('search_scope'),
                excludeQuery: url.searchParams.get('exclude_q'), updatedFrom: url.searchParams.get('updated_from'), updatedTo: url.searchParams.get('updated_to')
              } : {}),
              definedClasses: ['1', 'true'].includes(url.searchParams.get('defined_class_only') || '') && schema ? schema.classes.map(cls => cls.id) : null,
              definedTypes: ['1', 'true'].includes(url.searchParams.get('defined_type_only') || '') && schema ? schema.ontologies.map(type => type.id) : null,
              excludeTypes: ['1', 'true'].includes(url.searchParams.get('hide_entity') || '')
                ? hiddenKnowledgeTypes(schema?.ontologies) : [],
            });
          } catch (error) {
            console.error(`${backend} search failed:`, error);
            throw new KnowledgeStoreError(discovery ? 'Elasticsearch 首页与检索服务暂时不可用，请检查同步器状态' : 'ArangoSearch 知识检索暂时不可用，请检查搜索视图', 503);
          }
          const cardMetadata = page.nodes.length ? await store.query(database, `FOR doc IN entity
            FILTER (doc.sqlite_id || doc.id) IN @ids
            RETURN {id:doc.sqlite_id || doc.id,publisher_user_id:doc.publisher_user_id,owner_user_id:doc.owner_user_id,
              engagement:{likes:LENGTH(NOT_NULL(doc.interactions.likes,[])),comments:LENGTH(NOT_NULL(doc.interactions.comments,[])),shares:TO_NUMBER(NOT_NULL(doc.interactions.shareCount,0))}}`,
            {ids:page.nodes.map((node:Doc)=>cleanKnowledgeId(node.sqlite_id || node.id))}) : [];
          const metadata = new Map(cardMetadata.map(row=>[String(row.id),row]));
          return Response.json({ nodes: page.nodes.map((node:Doc)=>resultNode({...node,...metadata.get(cleanKnowledgeId(node.sqlite_id || node.id))})), total: page.total, ...('months' in page ? {months:page.months} : {}), searchBackend: backend }, { headers: { 'X-Knowledge-Search': backend } });
        }
        if (path === '/api/kb/tags' && method === 'GET') {
          const parseTags = (raw: any): any[] => {
            try { const value = typeof raw === 'string' ? JSON.parse(raw) : raw; return Array.isArray(value) ? value : []; }
            catch { return []; }
          };
          const tags = await store.tags(database, user);
          return Response.json({ tags: sortTags([
            ...tags,
            ...(schema?.classes || []).flatMap(cls => parseTags(cls.tags)),
            ...parseTags(url.searchParams.get('custom_tags')),
          ]) });
        }
        if (path === '/api/kb/classes' && method === 'GET') {
          if(url.searchParams.get('counts') === '0') {
            const q=(url.searchParams.get('q') || '').toLowerCase();
            return Response.json((schema?.classes || []).filter(cls=>String(cls.name || '').toLowerCase().includes(q)).map(cls=>({
              id:cls.id,name:cls.name,label:cls.name,parent_id:cls.parent_id || cls.parent || null,parent:cls.parent_id || cls.parent || null,
              color:cls.color,image:cls.image,sort_order:cls.sort_order,
            })));
          }
          const summary = await store.summary(database, user);
          const counts = new Map(summary.categories.map((row: Doc) => [row.id, row.count]));
          const q = (url.searchParams.get('q') || '').toLowerCase();
          const parse = (value: any) => { try { return typeof value === 'string' ? JSON.parse(value) : value || []; } catch { return []; } };
          return Response.json((schema?.classes || []).filter(cls => String(cls.name || '').toLowerCase().includes(q)).map(cls => ({
            ...cls, label: cls.name, parent: cls.parent_id, instance_count: counts.get(cls.id) || 0,
            tags: sortTags(parse(cls.tags)), analyses: parse(cls.analyses),
          })));
        }
        if (path === '/api/kb/entity/class') {
          if (method === 'GET') {
            const node = await store.require(database, id, user);
            return Response.json({ items: schema?.classes.filter(cls => (node.class_ids || []).includes(cls.id)).map(cls => ({ ...cls, label: cls.name })) || [] });
          }
          if (method === 'POST' || method === 'DELETE') {
            const classId = String(body.class_id || url.searchParams.get('class_id') || '').trim();
            if (method === 'POST' && !classId) throw new KnowledgeStoreError('缺少分类');
            if (classId && schema && !schema.classes.some(cls => cls.id === classId)) throw new KnowledgeStoreError('分类不属于当前应用');
            await store.classify(database, id, classId, method === 'DELETE', loggedIn());
            return Response.json({ ok: true, sync: await synchronizeWrite() });
          }
        }
        if (path === '/api/kb/node-types' && method === 'GET') {
          return Response.json((await store.summary(database, user)).types);
        }
        if (path === '/api/kb/stats' && method === 'GET') {
          const summary = await store.summary(database, user);
          return Response.json({
            counts: {
              entity: summary.entities, link: summary.attributes,
              instance: schema?.classes.length || 0, property: schema?.properties.length || 0
            }
          });
        }
        if (path === '/api/kb/node/random' && method === 'GET') {
          const page = await store.list(database, user, { limit: 1, offset: 0, order: 'random' });
          return Response.json({ node: page.nodes[0] ? resultNode(page.nodes[0]) : null });
        }
        if (path === '/api/kb/graph' && method === 'GET') {
          const page = await store.list(database, user, { limit: 500, offset: 0, classId: url.searchParams.get('class_id') });
          const handles = page.nodes.map((node: Doc) => node._id);
          const edges = await store.query(database, 'FOR e IN link FILTER e._from IN @handles AND e._to IN @handles AND e._from != e._to RETURN e', { handles });
          return Response.json({
            nodes: page.nodes.map(graphNode), edges: edges.map(e => ({
              id: `${e.sqlite_id}:${e.target_id}`, source: e.source_id, target: e.target_id, type: e.property_id, label: e.property_name || e.property_id,
            })), total: page.total, truncated: page.total > page.nodes.length
          });
        }
        if (path === '/api/kb/nodes' && method === 'POST') {
          const current = loggedIn();
          if (!deps.canCreate(current, project)) throw new KnowledgeStoreError('需要应用成员权限才能创建知识', 403);
          if (body.mapCategoryToOntology === true) {
            const categoryIds = body.categoryIds;
            if (!Array.isArray(categoryIds) || categoryIds.some((id: unknown) => typeof id !== 'string')) throw new KnowledgeStoreError('分类列表无效');
            delete body.type;
            body.typeId = null;
            if (categoryIds.length) {
              const definitions = await store.importSchema(database) || deps.getSchema?.(project);
              if (categoryIds.some((id: string) => !definitions?.classes.some(row => row.id === id))) throw new KnowledgeStoreError('所选分类不存在');
              const validTypes = (definitions?.ontologies || []).filter(row => row.status !== 'deprecated').map(row => row.id);
              const readable = await store.searchAccess(database, current);
              const candidates = await store.query(database, `FOR doc IN entity
                FILTER doc._key IN @readable AND doc.type IN @types
                  AND LENGTH(INTERSECTION(NOT_NULL(doc.class_ids, []), @categories)) > 0
                COLLECT type = doc.type WITH COUNT INTO uses
                SORT uses DESC, type ASC LIMIT 1 RETURN type`,
                {readable:readable.map(row => row.key), types:validTypes, categories:categoryIds});
              body.typeId = candidates[0] || null;
            }
          }
          const prepared = await prepareEntityImageValues(body, Number(project.id));
          const node = await store.create(database, Number(project.id), prepared, current);
          return Response.json({ ok: true, node: resultNode(node), sync: await synchronizeWrite() });
        }
        if (path === '/api/kb/nodes/update' && method === 'POST') {
          if (!id) throw new KnowledgeStoreError('缺少知识 ID');
          const current = loggedIn();
          await store.require(database, id, current, 'edit');
          const prepared = await prepareEntityImageValues(body, Number(project.id));
          const node = await store.update(database, id, prepared, current);
          return Response.json({ ok: true, node: resultNode(node), sync: await synchronizeWrite() });
        }
        if (path === '/api/kb/nodes' && method === 'DELETE') {
          if (!id) throw new KnowledgeStoreError('缺少知识 ID');
          await store.remove(database, id, loggedIn());
          return Response.json({ ok: true, success: true, sync: await synchronizeWrite() });
        }
        if (['/api/kb/node', '/api/kb/node/relation-insights'].includes(path) && method === 'GET') {
          if (!id) throw new KnowledgeStoreError('缺少知识 ID');
          const node = await store.require(database, id, user);
          if (path === '/api/kb/node' && url.searchParams.get('basic') === '1') {
            return Response.json({ node: resultNode(node) }, { headers: { 'Cache-Control': 'private, no-store' } });
          }
          const [attributes, graph] = await Promise.all([
            path === '/api/kb/node' ? store.attributes(database, id) : Promise.resolve([]),
            store.relationPaths?.(database, id, user, integer(url.searchParams.get('relation_limit'), 500, 1000)),
          ]);
          node._search_attributes = attributes;
          if (graph) {
            const result = buildRelationInsights(node, graph.paths, resultNode, graph.truncated);
            const recommended = result.relationInsights.recommendations;
            for (let offset = 0; offset < recommended.length; offset += 12) {
              await Promise.all(recommended.slice(offset, offset + 12).map(async item => {
                const rows = await store.attributes(database, item.node.id);
                item.attributes = rows.map(arangoAttributeResponse);
              }));
            }
            return Response.json({ node: resultNode(node), ...result });
          }
          const rows = await store.relations(database, id, user);
          const neighbors = new Map<string, Doc>();
          const incomingRelations: Doc[] = [];
          for (const row of rows) {
            const sourceId = cleanKnowledgeId(row.source.sqlite_id || row.source.id);
            const targetId = cleanKnowledgeId(row.target.sqlite_id || row.target.id);
            const edge = {
              id: `${row.edge.sqlite_id}:${targetId}`, source: sourceId, target: targetId,
              type: row.edge.property_id, label: row.edge.property_name || row.edge.property_id, isAttribute: true
            };
            if (sourceId !== id) neighbors.set(sourceId, { node: resultNode(row.source), edge });
            if (targetId !== id) neighbors.set(targetId, { node: resultNode(row.target), edge });
            if (targetId === id) incomingRelations.push({
              source: resultNode(row.source),
              propertyId: row.edge.property_id, propertyName: row.edge.property_name || row.edge.property_id || '关联'
            });
          }
          if (incomingRelations.length) {
            const handles = [...new Set(rows.filter(row => cleanKnowledgeId(row.target.sqlite_id || row.target.id) === id).map(row => row.source._id))].filter(Boolean);
            const secondLevel = handles.length ? await store.query(database, `FOR edge IN link
            FILTER edge._to IN @handles AND edge._from != edge._to
            LET source = DOCUMENT(edge._from) LET target = DOCUMENT(edge._to)
            FILTER source != null AND target != null RETURN { edge, source, target }`, { handles }) : [];
            const children = new Map<string, Doc[]>();
            for (const row of secondLevel) {
              const sourceId = cleanKnowledgeId(row.source.sqlite_id || row.source.id);
              if (sourceId === id || !canUseArangoKnowledge(row.source, user) || !canUseArangoKnowledge(row.target, user)) continue;
              const targetId = cleanKnowledgeId(row.target.sqlite_id || row.target.id);
              const group = children.get(targetId) || [];
              group.push({
                source: resultNode(row.source), propertyId: row.edge.property_id,
                propertyName: row.edge.property_name || row.edge.property_id || '关联'
              });
              children.set(targetId, group);
            }
            for (const relation of incomingRelations) {
              const group = children.get(relation.source.id);
              if (group?.length) relation.secondLevel = group;
            }
          }
          return Response.json({ node: resultNode(node), neighbors: [...neighbors.values()], incomingRelations });
        }
        if (path === '/api/kb/node/attributes' && method === 'GET') {
          const node = await store.require(database, id, user);
          const attrs = (await store.attributes(database, id)).map(arangoAttributeResponse);
          return Response.json(relationAttributeResponse(attrs, node.relation_order));
        }
        if (['/api/kb/node/relations', '/api/kb/node/graph'].includes(path) && method === 'GET') {
          const center = await store.require(database, id, user);
          const rows = await store.relations(database, id, user, url.searchParams.get('direction') || 'both');
          const nodes = new Map<string, Doc>([[id, graphNode(center)]]);
          const edges = rows.map(({ edge, source, target }) => {
            const sourceId = cleanKnowledgeId(source.sqlite_id || source.id), targetId = cleanKnowledgeId(target.sqlite_id || target.id);
            nodes.set(sourceId, graphNode(source)); nodes.set(targetId, graphNode(target));
            return { id: `${edge.sqlite_id}:${targetId}`, source: sourceId, target: targetId, type: edge.property_id, label: edge.property_name || edge.property_id, isAttribute: true };
          });
          return Response.json(path.endsWith('/graph') ? { nodes: [...nodes.values()], edges } : { items: edges });
        }
        if (path === '/api/kb/attributes/save' && method === 'POST') {
          const definition = schema?.properties.find(prop => prop.id === (body.property || body.prop));
          if (definition?.status === 'deprecated') throw new KnowledgeStoreError('不能编辑已废弃的属性');
          const attr = await store.saveAttribute(database, {
            ...body,
            datatype: body.datatype || definition?.datatype,
            property_name_snapshot: definition?.name || body.property_name_snapshot,
          }, loggedIn());
          return Response.json({ ...arangoAttributeResponse(attr), sync: await synchronizeWrite() });
        }
        if (path.startsWith('/api/kb/attributes/') && method === 'DELETE') {
          await store.removeAttribute(database, decodeURIComponent(path.slice('/api/kb/attributes/'.length)), loggedIn());
          return Response.json({ success: true, sync: await synchronizeWrite() });
        }
        if (path === '/api/kb/relations/create' && method === 'POST') {
          const current = loggedIn();
          const source = cleanKnowledgeId(body.source), target = cleanKnowledgeId(body.target);
          if (!source || !target) throw new KnowledgeStoreError('缺少关系起点或终点');
          await store.require(database, target, user);
          const attr = await store.saveAttribute(database, {
            node_id: source, property: body.type || 'related', datatype: 'wikibase-item',
            property_name_snapshot: body.label || body.type || 'related', value: { id: target },
          }, current);
          return Response.json({ id: `${attr.id}:${target}`, source, target, type: attr.key, label: attr.property_name_snapshot, isAttribute: true, sync: await synchronizeWrite() });
        }
        if (path.startsWith('/api/kb/relations/') && method === 'DELETE') {
          await store.removeRelation(database, decodeURIComponent(path.slice('/api/kb/relations/'.length)), loggedIn());
          return Response.json({ success: true, sync: await synchronizeWrite() });
        }
        if (path === '/api/kb/node/relation-order' && method === 'POST') {
          const order = await store.reorder(database, id, body, loggedIn());
          return Response.json({ success: true, relation_order: order, sync: await synchronizeWrite() });
        }
        if (path === '/api/kb/knowledge-access' && method === 'GET') {
          const node = await store.require(database, id, user);
          return Response.json({
            id, visibility: node.visibility || 'public', owner: node.owner_user_id ? { id: node.owner_user_id, username: node.creator_username } : null,
            creatorUsername: node.creator_username, maintainers: (node.maintainer_ids || []).map((id: number) => ({ id })),
            requests: canUseArangoKnowledge(node, user, 'manage') ? Object.values(node.maintenance_requests || {}).filter((request: any) => request.status === 'pending') : [],
            ownRequest: user ? node.maintenance_requests?.[String(user.id)] || null : null,
            canManage: canUseArangoKnowledge(node, user, 'manage'), canEdit: canUseArangoKnowledge(node, user, 'edit'), canRequest: Boolean(user?.id && !canUseArangoKnowledge(node, user, 'edit'))
          });
        }
        if (['/api/kb/knowledge-maintenance/request', '/api/kb/knowledge-maintenance/review', '/api/kb/knowledge-maintenance/remove'].includes(path) && method === 'POST') {
          await store.maintenance(database, id, path.split('/').pop()!, body, loggedIn());
          return Response.json({ ok: true, sync: await synchronizeWrite() });
        }
        if (path === '/api/kb/knowledge-sync/status' && method === 'GET') {
          if (user?.role !== 'admin') throw new KnowledgeStoreError('需要管理员权限', 403);
          return Response.json({ backend: 'arangodb', sqliteBackup: deps.backup?.status(database) || null, elasticsearchConfigured: Boolean(deps.sync), ...(deps.sync?.status(database) || { source: 'entity', mode: 'disabled' }) });
        }
        if (path === '/api/kb/knowledge-sync/reindex' && method === 'POST') {
          if (loggedIn().role !== 'admin') throw new KnowledgeStoreError('需要管理员权限', 403);
          if (!deps.sync) throw new KnowledgeStoreError('未配置 Elasticsearch', 503);
          return Response.json({ ok: true, synced: await deps.sync.flush(database) });
        }
        if (path === '/api/wiki/page' && method === 'GET') {
          const node = await store.require(database, id, user);
          const lang = knowledgeTextLanguage(url.searchParams.get('lang'));
          const texts = knowledgeTexts(node);
          const htmlByLanguage = { zh: await marked.parse(texts.zh || ''), en: await marked.parse(texts.en || '') };
          const md = knowledgeText(node, lang);
          return Response.json({ page: { lang, md, html: htmlByLanguage[lang], texts, html_by_language: htmlByLanguage } });
        }
        if (path === '/api/wiki/page/save' && method === 'POST') {
          const lang = knowledgeTextLanguage(body.lang);
          const md = body.md ?? body.content ?? '';
          if (typeof md !== 'string') throw new KnowledgeStoreError('正文必须为文本');
          if (body.baseMd !== undefined && typeof body.baseMd !== 'string') throw new KnowledgeStoreError('正文版本格式无效');
          await store.update(database, id, { wiki_md_by_language: { [lang]: md }, ...(body.baseMd !== undefined ? { wiki_base: { lang, md: body.baseMd } } : {}) }, loggedIn());
          return Response.json({ ok: true, sync: await synchronizeWrite() });
        }
        // Never fall through to a legacy SQLite knowledge endpoint in Enterprise.
        return Response.json({ error: '此知识接口尚未迁移到 ArangoDB', code: 'ENTERPRISE_ROUTE_UNAVAILABLE', path }, { status: 501 });
      } catch (error: any) {
        if (error?.status === 404 && error?.body?.errorNum === 1228) {
          return Response.json({
            error: '当前应用尚未初始化 ArangoDB 知识库，请由系统管理员在「应用设置 → 知识同步」导入 SQLite 知识数据',
            code: 'KNOWLEDGE_DATABASE_NOT_INITIALIZED',
            database: deps.getProject(url.searchParams.get('db') || 'default')?.name,
          }, { status: 409 });
        }
        if (error instanceof KnowledgeStoreError || error instanceof EntityImportError || error instanceof OntologyImportError || error instanceof ClassImportError || error instanceof TypeError || error instanceof RangeError) {
          return Response.json({ error: error.message }, { status: error instanceof KnowledgeStoreError ? error.status : 400 });
        }
        console.error('Enterprise knowledge request failed:', error);
        return Response.json({ error: 'ArangoDB 知识服务暂时不可用', code: 'KNOWLEDGE_BACKEND_UNAVAILABLE' }, { status: 503 });
      }
    };
  }
