import { resolve } from 'node:path';
import { saveImageAsset } from '../image-assets.ts';
import { arangoDatabaseName } from '../arangodb.ts';
import { EnterpriseKnowledgeStore, KnowledgeStoreError } from '../enterprise-knowledge.ts';
import type { KnowledgeUser } from '../knowledge-access.ts';
export async function handleImageAssets(req: Request, url: URL, store: EnterpriseKnowledgeStore, project: any, user: KnowledgeUser | null, canCreate: boolean) {
  const database = project.name;
  if (!user) throw new KnowledgeStoreError('请先登录', 401);
  if (!canCreate) throw new KnowledgeStoreError('无权管理该应用素材', 403);
  try { await store.client.database(arangoDatabaseName(database), '/_api/collection/image_assets'); }
  catch (error: any) {
    if (error.status !== 404) throw error;
    try { await store.client.database(arangoDatabaseName(database), '/_api/collection', { method: 'POST', body: JSON.stringify({ name: 'image_assets' }) }); }
    catch (error: any) { if (error.status !== 409) throw error; }
  }
  const owner = user.id;
  if (req.method === 'GET') {
    const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
    return Response.json({ items: await store.query(database, 'FOR a IN image_assets FILTER a.owner == @owner SORT a.createdAt DESC, a._key LIMIT @offset, 100 RETURN a', { owner, offset }) });
  }
  if (url.pathname === '/api/kb/upload-image' && req.method === 'POST') {
    const form = await req.formData();
    const files = [...form.getAll('file'), ...form.getAll('files')].filter((file): file is File => file instanceof File);
    if (!files.length || files.length > 100) throw new KnowledgeStoreError('每批请选择 1–100 张图片');
    const items: any[] = [], errors: any[] = [];
    for (const file of files) {
      try {
        const asset = await saveImageAsset(file, resolve(import.meta.dir, '../../../uploads', String(project.id), 'node-images'), `/static/uploads/${project.id}/node-images`);
        const key = `${owner}_${asset.hash}`;
        const rows = await store.query(database, `UPSERT { _key: @key } INSERT MERGE(@asset, { _key: @key, owner: @owner, source: @source, description: @description, tags: @tags, createdAt: DATE_ISO8601(DATE_NOW()) }) UPDATE {} IN image_assets RETURN MERGE(NEW, { duplicate: OLD != null })`, { key, owner, asset, source: String(form.get('source') || file.name).slice(0,2000), description: String(form.get('description') || '').slice(0,5000), tags: String(form.get('tags') || '').split(/[,，]/).map(s => s.trim()).filter(Boolean).slice(0,50) });
        items.push(rows[0]);
      } catch (error) { errors.push({ name: file.name, error: error instanceof Error ? error.message : String(error) }); }
    }
    return Response.json({ ok: !errors.length, ...items[0], items, errors }, { status: items.length ? 200 : 400 });
  }
  if (req.method === 'PATCH') {
    const body = await req.json();
    const tags = Array.isArray(body.tags) ? body.tags.map(String).slice(0,50) : [];
    const rows = await store.query(database, `FOR a IN image_assets FILTER a._key == @key AND a.owner == @owner UPDATE a WITH { description: @description, source: @source, tags: @tags } IN image_assets RETURN NEW`, { key: String(body.id), owner, description: String(body.description || '').slice(0,5000), source: String(body.source || '').slice(0,2000), tags });
    if (!rows.length) throw new KnowledgeStoreError('素材不存在', 404);
    return Response.json(rows[0]);
  }
  if (url.pathname === '/api/kb/image-assets/associate' && req.method === 'POST') {
    const body = await req.json();
    if (!Array.isArray(body.assetIds) || !Array.isArray(body.nodeIds) || !body.assetIds.length || !body.nodeIds.length || body.assetIds.length > 100 || body.nodeIds.length > 100) throw new KnowledgeStoreError('请选择素材和知识，每批最多 100 项');
    const assets = await store.query(database, 'FOR a IN image_assets FILTER a._key IN @ids AND a.owner == @owner RETURN a', { ids: [...new Set(body.assetIds)], owner });
    if (assets.length !== new Set(body.assetIds).size) throw new KnowledgeStoreError('素材不存在或无权访问', 403);
    // Existing entity fields and transaction locking preserve concurrent edits.
    const results = [];
    for (const id of [...new Set(body.nodeIds.map(String))]) {
      try {
        await store.transaction(database, async trx => {
          const node = await store.require(database, String(id), user, 'edit', trx);
          const updated = store.patch(node, { images: assets.map(a => a.originalUrl), appendImages: true }, node.project_id, user);
          await store.client.database(arangoDatabaseName(database), `/_api/document/entity/${updated._key}`, { method: 'PUT', headers: { 'x-arango-trx-id': trx }, body: JSON.stringify(updated) });
        });
        results.push({ id, ok: true });
      } catch (error) { results.push({ id, ok: false, error: String(error) }); }
    }
    return Response.json({ results });
  }
  return new Response('Method Not Allowed', { status: 405 });
}
