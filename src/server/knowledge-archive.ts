import { gzipSync, gunzipSync } from 'node:zlib';
import { resolve, dirname, relative, isAbsolute } from 'node:path';
import { mkdir, readdir } from 'node:fs/promises';
import type { EnterpriseKnowledgeStore } from './enterprise-knowledge.ts';

const root = resolve(import.meta.dir, '..', '..', 'uploads');
export function resourcePath(path: string) {
  const decoded = decodeURIComponent(path);
  if (!decoded.startsWith('/static/uploads/') || decoded.includes('\\') || decoded.includes('\0') || decoded.includes(':')) throw new Error('资源路径无效');
  const target = resolve(root, decoded.slice('/static/uploads/'.length));
  const rel = relative(root,target);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new Error('资源路径越界');
  return target;
}
export async function exportKnowledge(store: EnterpriseKnowledgeStore, database: string, projectId?: number) {
  const {body} = await store.client.database(database,'/_api/collection');
  const definitions = (body.result || []).filter((row:any) => !row.isSystem);
  const collections: any[] = [];
  const names = definitions.map((row:any) => row.name);
  await store.transaction(database, async trx => {
    for (const definition of definitions) {
      const documents = await store.query(database,'FOR doc IN @@collection RETURN doc',{'@collection':definition.name},trx);
      collections.push({name:definition.name,type:definition.type,documents});
    }
  },names.filter((name:string) => !['entity','link'].includes(name)));
  const paths = new Set<string>();
  const scan = (value:any) => {
    if (typeof value === 'string') {
      try { const parsed = JSON.parse(value); if (parsed && typeof parsed === 'object') { scan(parsed); return; } } catch {}
      const normalized = value.replace(/\\\//g, '/').replace(/&amp;/g, '&');
      for (const match of normalized.matchAll(/\/static\/uploads\/[^\s"'<>?#)\]\\,]+/g)) paths.add(match[0]);
    } else if (Array.isArray(value)) value.forEach(scan);
    else if (value && typeof value === 'object') Object.values(value).forEach(scan);
  };
  scan(collections);
  // Include original files and generated previews even when only one variant
  // is referenced by the entity document. Never walk other applications.
  if (Number.isSafeInteger(projectId) && Number(projectId) > 0) {
    const walk = async (directory: string, prefix: string) => {
      let entries;
      try { entries = await readdir(directory,{withFileTypes:true}); }
      catch (error:any) { if (error.code === 'ENOENT') return; throw error; }
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        const path = `${prefix}/${entry.name}`;
        if (entry.isDirectory()) await walk(resolve(directory,entry.name),path);
        else if (entry.isFile()) paths.add(path);
      }
    };
    await walk(resolve(root,String(projectId)),`/static/uploads/${projectId}`);
  }
  const resources:any[] = [], missing:string[] = [];
  for (const path of paths) {
    const file = Bun.file(resourcePath(path));
    if (!await file.exists()) { missing.push(path); continue; }
    resources.push({path,data:Buffer.from(await file.arrayBuffer()).toString('base64')});
  }
  return gzipSync(Buffer.from(JSON.stringify({format:'knowledge-archive',version:1,database,createdAt:new Date().toISOString(),collections,resources,missing})),{level:6});
}
export async function importKnowledge(store: EnterpriseKnowledgeStore,database:string,bytes:Uint8Array) {
  const archive = JSON.parse(gunzipSync(bytes,{maxOutputLength:1024*1024*1024}).toString());
  if (archive.format !== 'knowledge-archive' || archive.version !== 1 || !Array.isArray(archive.collections) || !Array.isArray(archive.resources)) throw new Error('不支持的知识备份格式');
  if (archive.database !== database) throw new Error('备份所属应用与当前应用不同，请切换至原应用导入');
  const names = new Set<string>();
  for (const item of archive.collections) {
    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(item.name) || names.has(item.name) || ![2,3].includes(item.type) || !Array.isArray(item.documents)) throw new Error('备份集合无效');
    names.add(item.name);
    if (item.documents.some((doc:any) => !doc || typeof doc._key !== 'string')) throw new Error('备份文档无效');
  }
  const files = [];
  for (const resource of archive.resources) {
    const path = resourcePath(resource.path);
    if (typeof resource.data !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(resource.data)) throw new Error('资源内容无效');
    const data = Buffer.from(resource.data,'base64'); const existing = Bun.file(path);
    if (await existing.exists() && !Buffer.from(await existing.arrayBuffer()).equals(data)) throw new Error('本地存在同名且内容不同的资源，已停止导入');
    files.push({path,data});
  }
  for (const file of files) { await mkdir(dirname(file.path),{recursive:true}); await Bun.write(file.path,file.data); }
  for (const item of archive.collections) {
    const {body} = await store.client.database(database,'/_api/collection');
    const existing = body.result?.find((row:any) => row.name === item.name);
    if (existing && existing.type !== item.type) throw new Error('集合类型不一致');
    if (!existing) await store.client.database(database,'/_api/collection',{method:'POST',body:JSON.stringify({name:item.name,type:item.type})});
  }
  await store.transaction(database,async trx => {
    for (const item of archive.collections) {
      const docs = item.documents.map(({_id,_rev,...doc}:any) => doc);
      for (let start=0;start<docs.length;start+=200) {
        const {body} = await store.client.database(database,`/_api/document/${encodeURIComponent(item.name)}?overwriteMode=replace`,{method:'POST',headers:{'x-arango-trx-id':trx},body:JSON.stringify(docs.slice(start,start+200))});
        if (!Array.isArray(body) || body.some(row => row.error)) throw new Error('恢复文档失败');
      }
    }
  },[...names].filter(name => !['entity','link'].includes(name)));
  return {collections:names.size,documents:archive.collections.reduce((sum:number,item:any)=>sum+item.documents.length,0),resources:files.length,missing:archive.missing || []};
}
