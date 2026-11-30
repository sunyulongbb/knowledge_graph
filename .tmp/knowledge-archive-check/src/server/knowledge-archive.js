// @bun
// src/server/knowledge-archive.ts
import { gzipSync, gunzipSync } from "zlib";
import { resolve, dirname, relative, isAbsolute } from "path";
import { mkdir } from "fs/promises";
var root = resolve(import.meta.dir, "..", "uploads");
function resourcePath(path) {
  const decoded = decodeURIComponent(path);
  if (!decoded.startsWith("/static/uploads/") || decoded.includes("\\") || decoded.includes("\x00") || decoded.includes(":"))
    throw new Error("\u8D44\u6E90\u8DEF\u5F84\u65E0\u6548");
  const target = resolve(root, decoded.slice("/static/uploads/".length));
  const rel = relative(root, target);
  if (!rel || rel.startsWith("..") || isAbsolute(rel))
    throw new Error("\u8D44\u6E90\u8DEF\u5F84\u8D8A\u754C");
  return target;
}
async function exportKnowledge(store, database) {
  const { body } = await store.client.database(database, "/_api/collection");
  const definitions = (body.result || []).filter((row) => !row.isSystem);
  const collections = [];
  const names = definitions.map((row) => row.name);
  await store.transaction(database, async (trx) => {
    for (const definition of definitions) {
      const documents = await store.query(database, "FOR doc IN @@collection RETURN doc", { "@collection": definition.name }, trx);
      collections.push({ name: definition.name, type: definition.type, documents });
    }
  }, names.filter((name) => !["entity", "link"].includes(name)));
  const paths = new Set;
  const scan = (value) => {
    if (typeof value === "string") {
      for (const match of value.matchAll(/\/static\/uploads\/[^\s"'<>?#)]+/g))
        paths.add(match[0]);
    } else if (Array.isArray(value))
      value.forEach(scan);
    else if (value && typeof value === "object")
      Object.values(value).forEach(scan);
  };
  scan(collections);
  const resources = [], missing = [];
  for (const path of paths) {
    const file = Bun.file(resourcePath(path));
    if (!await file.exists()) {
      missing.push(path);
      continue;
    }
    resources.push({ path, data: Buffer.from(await file.arrayBuffer()).toString("base64") });
  }
  return gzipSync(Buffer.from(JSON.stringify({ format: "knowledge-archive", version: 1, database, createdAt: new Date().toISOString(), collections, resources, missing })), { level: 6 });
}
async function importKnowledge(store, database, bytes) {
  const archive = JSON.parse(gunzipSync(bytes, { maxOutputLength: 1024 * 1024 * 1024 }).toString());
  if (archive.format !== "knowledge-archive" || archive.version !== 1 || !Array.isArray(archive.collections) || !Array.isArray(archive.resources))
    throw new Error("\u4E0D\u652F\u6301\u7684\u77E5\u8BC6\u5907\u4EFD\u683C\u5F0F");
  if (archive.database !== database)
    throw new Error("\u5907\u4EFD\u6240\u5C5E\u5E94\u7528\u4E0E\u5F53\u524D\u5E94\u7528\u4E0D\u540C\uFF0C\u8BF7\u5207\u6362\u81F3\u539F\u5E94\u7528\u5BFC\u5165");
  const names = new Set;
  for (const item of archive.collections) {
    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(item.name) || names.has(item.name) || ![2, 3].includes(item.type) || !Array.isArray(item.documents))
      throw new Error("\u5907\u4EFD\u96C6\u5408\u65E0\u6548");
    names.add(item.name);
    if (item.documents.some((doc) => !doc || typeof doc._key !== "string"))
      throw new Error("\u5907\u4EFD\u6587\u6863\u65E0\u6548");
  }
  const files = [];
  for (const resource of archive.resources) {
    const path = resourcePath(resource.path);
    if (typeof resource.data !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(resource.data))
      throw new Error("\u8D44\u6E90\u5185\u5BB9\u65E0\u6548");
    const data = Buffer.from(resource.data, "base64");
    const existing = Bun.file(path);
    if (await existing.exists() && !Buffer.from(await existing.arrayBuffer()).equals(data))
      throw new Error("\u672C\u5730\u5B58\u5728\u540C\u540D\u4E14\u5185\u5BB9\u4E0D\u540C\u7684\u8D44\u6E90\uFF0C\u5DF2\u505C\u6B62\u5BFC\u5165");
    files.push({ path, data });
  }
  for (const file of files) {
    await mkdir(dirname(file.path), { recursive: true });
    await Bun.write(file.path, file.data);
  }
  for (const item of archive.collections) {
    const { body } = await store.client.database(database, "/_api/collection");
    const existing = body.result?.find((row) => row.name === item.name);
    if (existing && existing.type !== item.type)
      throw new Error("\u96C6\u5408\u7C7B\u578B\u4E0D\u4E00\u81F4");
    if (!existing)
      await store.client.database(database, "/_api/collection", { method: "POST", body: JSON.stringify({ name: item.name, type: item.type }) });
  }
  await store.transaction(database, async (trx) => {
    for (const item of archive.collections) {
      const docs = item.documents.map(({ _id, _rev, ...doc }) => doc);
      for (let start = 0;start < docs.length; start += 200) {
        const { body } = await store.client.database(database, `/_api/document/${encodeURIComponent(item.name)}?overwriteMode=replace`, { method: "POST", headers: { "x-arango-trx-id": trx }, body: JSON.stringify(docs.slice(start, start + 200)) });
        if (!Array.isArray(body) || body.some((row) => row.error))
          throw new Error("\u6062\u590D\u6587\u6863\u5931\u8D25");
      }
    }
  }, [...names].filter((name) => !["entity", "link"].includes(name)));
  return { collections: names.size, documents: archive.collections.reduce((sum, item) => sum + item.documents.length, 0), resources: files.length, missing: archive.missing || [] };
}
export {
  resourcePath,
  importKnowledge,
  exportKnowledge
};
