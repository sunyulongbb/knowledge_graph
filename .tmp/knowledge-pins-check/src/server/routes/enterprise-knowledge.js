// @bun
// src/server/routes/enterprise-knowledge.ts
import { handleImageAssets } from "./image-assets.ts";
import { exportKnowledge, importKnowledge } from "../knowledge-archive.ts";
import { knowledgeText, knowledgeTexts, knowledgeTextLanguage } from "../../shared/knowledge-text.ts";
import { fetchWikipediaMarkdown } from "../wikipedia-import.ts";
import { wikidataImportStream } from "../wikidata-import-stream.ts";
import { fetchWikidataEntity, directWikidataTargets } from "../wikidata-import.ts";
import { importEnterpriseClasses } from "../enterprise-class-import.ts";
import { ClassImportError } from "../class-import.ts";
import { sortTags } from "../tag-order.ts";
import { prepareEntityImageValues } from "../entity-media-images.ts";
import { marked } from "marked";
import { enterpriseKnowledgeEnabled } from "../knowledge-mode.ts";
import {
  KnowledgeStoreError,
  arangoNodeResponse,
  arangoAttributeResponse,
  canUseArangoKnowledge,
  cleanKnowledgeId,
  localizedText
} from "../enterprise-knowledge.ts";
import { relationAttributeResponse } from "../relation-order.ts";
import { importEnterpriseEntities } from "../enterprise-entity-import.ts";
import { importEnterpriseOntologies } from "../enterprise-ontology-import.ts";
import { OntologyImportError } from "../ontology-import.ts";
import { hiddenKnowledgeTypes } from "../ontology-filter.ts";
import { buildRelationInsights } from "../relation-insights.ts";
import { handleEnterpriseReports } from "../enterprise-reports.ts";
import { ArangoKnowledgeSearch } from "../arango-knowledge-search.ts";
import { GeographicKnowledgeSearch } from "../geographic-search.ts";
import { deriveSchemaFromKnowledge, maintainPropertySchema } from "../schema-from-knowledge.ts";
import { EntityImportError, parseEntityImports, localizeEntityImportMedia, cleanupLocalizedEntityImport } from "../entity-import.ts";
var integer = (value, fallback, max) => {
  const number = Number(value ?? fallback);
  return Number.isSafeInteger(number) && number >= 0 ? Math.min(number, max) : fallback;
};
var schemaReadPaths = new Set(["/api/kb/ontologies", "/api/kb/ontology/tree", "/api/kb/properties", "/api/kb/property_search", "/api/kb/ontology/property"]);
var propertyWritePaths = new Set(["/api/kb/property_create", "/api/kb/property_update", "/api/kb/property_delete", "/api/kb/ontology/property"]);
var enterpriseMediaPath = (path) => /^\/static\/uploads\/(?:.*\/)?(node-images|node-videos|node-pdfs)\//i.test(path.replace(/\/{2,}/g, "/"));
function enterpriseKnowledgePath(path) {
  if (path.startsWith("/api/kb/knowledge-archive/"))
    return true;
  if (path.startsWith("/api/kb/classes/"))
    return true;
  if (path === "/api/kb/tags" || path === "/api/kb/upload-image" || path.startsWith("/api/kb/image-assets"))
    return true;
  return enterpriseMediaPath(path) || /^\/api\/kb\/(?:discover\/|geography\/|reports(?:\/|$)|node(?:s)?(?:\/|$)|node-types$|entity(?:_|\/)|attributes(?:\/|$)|relations(?:\/|$)|graph$|edge$|stats$|classes$|gallery_|knowledge-|entry(?:\/|$)|shorts_|fetch$|clean\/)/.test(path) || path.startsWith("/api/wiki/") || path.startsWith("/api/knowledge/") || path.startsWith("/api/comments/") || path.startsWith("/api/sparql/import");
}
function createEnterpriseKnowledgeHandler(deps) {
  const arangoSearch = new ArangoKnowledgeSearch(deps.store);
  const geographicSearch = new GeographicKnowledgeSearch(deps.store);
  return async (req, url, method) => {
    if (!enterpriseKnowledgeEnabled() || !enterpriseKnowledgePath(url.pathname) && !(method === "GET" && schemaReadPaths.has(url.pathname)) && !(method === "POST" && ["/api/kb/classes/import", "/api/kb/ontologies/import", "/api/kb/properties/from-knowledge"].includes(url.pathname)) && !(method === "DELETE" && ["/api/kb/ontologies/clear", "/api/kb/ontologies", "/api/kb/classes/clear"].includes(url.pathname)) && !(["POST", "DELETE"].includes(method) && propertyWritePaths.has(url.pathname)))
      return null;
    try {
      if (enterpriseMediaPath(url.pathname)) {
        const projects = url.searchParams.has("db") ? [deps.getProject(url.searchParams.get("db"))].filter(Boolean) : deps.listProjects?.() || [deps.getProject("default")].filter(Boolean);
        const user2 = deps.getUser(req);
        let backendError;
        for (const project2 of projects) {
          let readable = false;
          try {
            readable = await deps.store.mediaReadable(project2.name, url.pathname, user2);
          } catch (error) {
            if (error?.status !== 404 || error?.body?.errorNum !== 1228)
              backendError = error;
            continue;
          }
          if (!readable && user2 && /\/[a-f0-9]{64}\./.test(url.pathname)) {
            try {
              const owned = await deps.store.query(project2.name, "FOR a IN image_assets FILTER a.owner == @owner AND @path IN [a.originalUrl, a.previewUrl, a.thumbnailUrl] LIMIT 1 RETURN 1", { owner: user2.id, path: url.pathname });
              readable = owned.length > 0;
            } catch (error) {
              if (error.status !== 404)
                throw error;
            }
          }
          if (!readable && /\/[a-f0-9]{64}\.[a-z]+$/.test(url.pathname)) {
            const preview = url.pathname.replace(/\.[a-z]+$/, ".preview.webp");
            readable = await deps.store.mediaReadable(project2.name, preview, user2);
          }
          if (!readable && /\.(preview|thumb)\.webp$/.test(url.pathname)) {
            const base = url.pathname.replace(/\.(preview|thumb)\.webp$/, "");
            for (const ext of ["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "avif", "bmp", "ico", "svg"]) {
              if (await deps.store.mediaReadable(project2.name, base + "." + ext, user2)) {
                readable = true;
                break;
              }
            }
          }
          if (readable)
            return await deps.serveMedia?.(req, url.pathname) || new Response("Not Found", { status: 404 });
        }
        if (backendError)
          throw backendError;
        return new Response("Not Found", { status: 404 });
      }
      const project = deps.getProject(url.searchParams.get("db") || "default");
      if (!project)
        throw new KnowledgeStoreError("\u5E94\u7528\u4E0D\u5B58\u5728", 404);
      const database = project.name;
      const user = deps.getUser(req);
      const path = url.pathname;
      const store = deps.store;
      if (path === "/api/kb/knowledge-pins") {
        if (method === "GET") {
          const rows = await store.query(database, "FOR doc IN entity FILTER doc.is_pinned == true SORT doc.pinned_at DESC RETURN doc");
          return Response.json({ items: rows.filter((doc) => canUseArangoKnowledge(doc, user)).map((doc) => arangoNodeResponse(doc, user)) });
        }
        if (method === "POST") {
          if (!user)
            throw new KnowledgeStoreError("\u8BF7\u5148\u767B\u5F55", 401);
          const input = await req.json();
          if (typeof input.pinned !== "boolean" || typeof input.id !== "string")
            throw new KnowledgeStoreError("\u7F6E\u9876\u53C2\u6570\u65E0\u6548");
          await store.transaction(database, async (trx) => {
            const node = await store.require(database, input.id, user, "manage", trx);
            await store.client.database(database, `/_api/document/entity/${node._key}`, { method: "PATCH", headers: { "x-arango-trx-id": trx }, body: JSON.stringify({ is_pinned: input.pinned, pinned_at: input.pinned ? new Date().toISOString() : null }) });
          });
          return Response.json({ ok: true });
        }
        return Response.json({ error: "\u4E0D\u652F\u6301\u7684\u64CD\u4F5C" }, { status: 405 });
      }
      if (path.startsWith("/api/kb/knowledge-archive/")) {
        if (!user || user.role !== "admin" && Number(project.owner_user_id) !== user.id)
          throw new KnowledgeStoreError("\u9700\u8981\u5E94\u7528\u6240\u6709\u8005\u6216\u7BA1\u7406\u5458\u6743\u9650", 403);
        if (path.endsWith("/export") && method === "GET") {
          const bytes = await exportKnowledge(store, database, Number(project.id));
          return new Response(bytes, { headers: { "Content-Type": "application/gzip", "Content-Disposition": `attachment; filename="knowledge-${encodeURIComponent(database)}-${Date.now()}.json.gz"`, "Cache-Control": "no-store" } });
        }
        if (path.endsWith("/import") && method === "POST") {
          const result = await importKnowledge(store, database, new Uint8Array(await req.arrayBuffer()));
          return Response.json({ ok: true, ...result });
        }
        return Response.json({ error: "\u4E0D\u652F\u6301\u7684\u5907\u4EFD\u64CD\u4F5C" }, { status: 405 });
      }
      if (path === "/api/kb/upload-image" || path.startsWith("/api/kb/image-assets")) {
        const response = await handleImageAssets(req, url, store, project, user, Boolean(user && deps.canCreate(user, project)));
        if (path.endsWith("/associate") && response.ok && deps.sync) {
          try {
            await deps.sync.afterWrite(database);
          } catch (error) {
            console.error("Image association saved; search synchronization will retry", error);
          }
        }
        return response;
      }
      if (path === "/api/kb/reports" || path.startsWith("/api/kb/reports/")) {
        return await handleEnterpriseReports(req, url, method, {
          store,
          project,
          user,
          canCreate: Boolean(user && deps.canCreate(user, project)),
          legacySchema: () => deps.getSchema?.(project)
        });
      }
      const loggedIn = () => {
        if (!user || user.id <= 0)
          throw new KnowledgeStoreError("\u8BF7\u5148\u767B\u5F55", 401);
        return user;
      };
      const synchronizeWrite = async () => {
        if (!deps.sync)
          return "disabled";
        try {
          await deps.sync.afterWrite(database);
          return "synced";
        } catch (error) {
          console.error("Knowledge saved to ArangoDB; Elasticsearch synchronization will retry:", error);
          return "pending";
        }
      };
      if (path === "/api/kb/knowledge-sync/backup" && ["GET", "POST"].includes(method)) {
        if (loggedIn().role !== "admin")
          throw new KnowledgeStoreError("\u9700\u8981\u7BA1\u7406\u5458\u6743\u9650", 403);
        if (!deps.backup)
          throw new KnowledgeStoreError("\u672A\u914D\u7F6E\u5907\u4EFD", 503);
        if (method === "POST")
          deps.backup.flush(database).catch((error) => console.error("Manual knowledge backup failed:", error));
        return Response.json(deps.backup.progress(database), { status: method === "POST" ? 202 : 200 });
      }
      if (path === "/api/kb/classes/import" && method === "POST") {
        const current = loggedIn();
        if (!deps.canCreate(current, project))
          throw new KnowledgeStoreError("\u9700\u8981\u5E94\u7528\u6210\u5458\u6743\u9650\u624D\u80FD\u5BFC\u5165\u5206\u7C7B", 403);
        const raw = await req.text();
        if (new TextEncoder().encode(raw).length > 2 * 1024 * 1024)
          throw new ClassImportError("JSON \u6587\u4EF6\u4E0D\u80FD\u8D85\u8FC7 2 MB");
        let input;
        try {
          input = JSON.parse(raw.replace(/^\uFEFF/, ""));
        } catch {
          throw new ClassImportError("JSON \u683C\u5F0F\u9519\u8BEF");
        }
        return Response.json({ ok: true, ...await importEnterpriseClasses(store, database, Number(project.id), input, () => deps.getSchema?.(project)) });
      }
      if (["/api/kb/classes/update", "/api/kb/classes/reorder"].includes(path) && method === "POST") {
        const current = loggedIn();
        if (!deps.canCreate(current, project))
          throw new KnowledgeStoreError("\u9700\u8981\u5E94\u7528\u6210\u5458\u6743\u9650\u624D\u80FD\u7F16\u8F91\u5206\u7C7B", 403);
        const input = await req.json();
        await store.ensureImportSchema(database);
        const result = await store.transaction(database, async (trx) => {
          const seed = await store.importSchema(database, trx) || deps.getSchema?.(project);
          const schema2 = structuredClone({ classes: seed?.classes || [], ontologies: seed?.ontologies || [], properties: seed?.properties || [], ontology_properties: seed?.ontology_properties || [] });
          const byId = new Map(schema2.classes.map((row) => [row.id, row]));
          const reorder = path.endsWith("/reorder");
          const changes = reorder ? input.updates : [input];
          if (!Array.isArray(changes) || !changes.length)
            throw new KnowledgeStoreError("\u8BF7\u9009\u62E9\u8981\u4FEE\u6539\u7684\u5206\u7C7B");
          const seen = new Set;
          for (const change of changes) {
            const row = byId.get(change.id);
            if (!row || seen.has(change.id))
              throw new KnowledgeStoreError("\u5206\u7C7B\u4E0D\u5B58\u5728\u3001\u91CD\u590D\u6216\u4E0D\u5C5E\u4E8E\u5F53\u524D\u5E94\u7528");
            seen.add(change.id);
            if (change.parent_id !== undefined) {
              const parent = change.parent_id || null;
              if (parent && !byId.has(parent))
                throw new KnowledgeStoreError("\u76EE\u6807\u7236\u5206\u7C7B\u4E0D\u5C5E\u4E8E\u5F53\u524D\u5E94\u7528");
              row.parent_id = parent;
            }
            if (change.sort_order !== undefined) {
              const order = Number(change.sort_order);
              if (!Number.isFinite(order) || order < 0)
                throw new KnowledgeStoreError("\u5206\u7C7B\u987A\u5E8F\u65E0\u6548");
              row.sort_order = order;
            }
            if (!reorder) {
              for (const field of ["name", "description", "color", "image"])
                if (change[field] !== undefined) {
                  if (typeof change[field] !== "string")
                    throw new KnowledgeStoreError("\u5206\u7C7B\u5B57\u6BB5\u5FC5\u987B\u662F\u6587\u672C");
                  row[field] = change[field].trim();
                }
              for (const field of ["tags", "analyses"])
                if (change[field] !== undefined) {
                  if (!Array.isArray(change[field]))
                    throw new KnowledgeStoreError("\u5206\u7C7B\u6761\u76EE\u683C\u5F0F\u9519\u8BEF");
                  row[field] = change[field];
                }
              for (const field of ["labels", "descriptions"])
                if (change[field] !== undefined) {
                  const map = change[field];
                  if (!map || typeof map !== "object" || Array.isArray(map) || Object.values(map).some((value) => typeof value !== "string"))
                    throw new KnowledgeStoreError("\u591A\u8BED\u8A00\u5185\u5BB9\u683C\u5F0F\u9519\u8BEF");
                  row[field] = map;
                  row[field === "labels" ? "name" : "description"] = map.zh?.trim() || map.en?.trim() || Object.values(map).find((value) => value.trim()) || "";
                }
              if (!row.name)
                throw new KnowledgeStoreError("\u5206\u7C7B\u540D\u79F0\u4E0D\u80FD\u4E3A\u7A7A");
            }
          }
          for (const id2 of seen) {
            const ancestors = new Set;
            let cursor = id2;
            while (cursor) {
              if (ancestors.has(cursor))
                throw new KnowledgeStoreError("\u4E0D\u80FD\u5C06\u5206\u7C7B\u79FB\u52A8\u5230\u81EA\u8EAB\u6216\u5176\u540E\u4EE3\u4E0B\u9762");
              ancestors.add(cursor);
              cursor = byId.get(cursor)?.parent_id;
            }
          }
          const { body: body2 } = await store.client.database(database, "/_api/document/knowledge_schema?overwriteMode=replace", {
            method: "POST",
            headers: { "x-arango-trx-id": trx },
            body: JSON.stringify([{ _key: "definitions", ...schema2 }])
          });
          if (!Array.isArray(body2) || body2.some((row) => row.error))
            throw new Error("\u5206\u7C7B\u4FDD\u5B58\u5931\u8D25");
          return reorder ? { updated: changes.length } : byId.get(input.id);
        }, ["knowledge_schema"]);
        const sync = await synchronizeWrite();
        return Response.json({ ...result, ok: true, sync });
      }
      if (path === "/api/kb/classes" && method === "POST") {
        const current = loggedIn();
        if (!deps.canCreate(current, project))
          throw new KnowledgeStoreError("\u9700\u8981\u5E94\u7528\u6210\u5458\u6743\u9650\u624D\u80FD\u521B\u5EFA\u5206\u7C7B", 403);
        const input = await req.json();
        const name = typeof input.name === "string" ? input.name.trim() : "";
        if (!name || name.length > 100)
          throw new KnowledgeStoreError("\u5206\u7C7B\u540D\u79F0\u4E0D\u80FD\u4E3A\u7A7A\u4E14\u6700\u591A 100 \u5B57");
        const parent = input.parent_id || null;
        await store.ensureImportSchema(database);
        const result = await store.transaction(database, async (trx) => {
          const seed = await store.importSchema(database, trx) || deps.getSchema?.(project);
          const schema2 = structuredClone({ classes: seed?.classes || [], ontologies: seed?.ontologies || [], properties: seed?.properties || [], ontology_properties: seed?.ontology_properties || [] });
          if (parent && !schema2.classes.some((row2) => row2.id === parent))
            throw new KnowledgeStoreError("\u7236\u5206\u7C7B\u4E0D\u5B58\u5728");
          const existing = schema2.classes.find((row2) => (row2.parent_id || null) === parent && row2.name === name);
          if (existing)
            return existing;
          const row = { id: `class/${crypto.randomUUID()}`, name, parent_id: parent, project_id: Number(project.id), description: "", sort_order: schema2.classes.length + 1 };
          schema2.classes.push(row);
          const { body: body2 } = await store.client.database(database, "/_api/document/knowledge_schema?overwriteMode=replace", {
            method: "POST",
            headers: { "x-arango-trx-id": trx },
            body: JSON.stringify([{ _key: "definitions", ...schema2 }])
          });
          if (!Array.isArray(body2) || body2.some((item) => item.error))
            throw new Error("\u5206\u7C7B\u4FDD\u5B58\u5931\u8D25");
          return row;
        }, ["knowledge_schema"]);
        return Response.json({ ...result, parent: result.parent_id, label: result.name });
      }
      if (path === "/api/kb/classes/clear" && method === "DELETE") {
        const current = loggedIn();
        if (!deps.canCreate(current, project))
          throw new KnowledgeStoreError("\u9700\u8981\u5E94\u7528\u6210\u5458\u6743\u9650\u624D\u80FD\u6E05\u7A7A\u5206\u7C7B", 403);
        await store.ensureImportSchema(database);
        const deleted = await store.transaction(database, async (trx) => {
          const seed = await store.importSchema(database, trx) || deps.getSchema?.(project);
          const schema2 = structuredClone({ classes: seed?.classes || [], ontologies: seed?.ontologies || [], properties: seed?.properties || [], ontology_properties: seed?.ontology_properties || [] });
          const count = schema2.classes.length;
          schema2.classes = [];
          await store.query(database, `FOR doc IN entity FILTER LENGTH(NOT_NULL(doc.class_ids, [])) > 0 UPDATE doc WITH { class_ids: [], updated_at: @now, updated_at_sort: @now, updated_by_user_id: @uid } IN entity`, { now: new Date().toISOString(), uid: current.id }, trx);
          const { body: body2 } = await store.client.database(database, "/_api/document/knowledge_schema?overwriteMode=replace", {
            method: "POST",
            headers: { "x-arango-trx-id": trx },
            body: JSON.stringify([{ _key: "definitions", ...schema2 }])
          });
          if (!Array.isArray(body2) || body2.some((row) => row.error))
            throw new Error("Category clearing failed");
          return count;
        }, ["knowledge_schema"]);
        const sync = await synchronizeWrite();
        return Response.json({ ok: true, deleted, sync });
      }
      if (path === "/api/kb/classes" && method === "DELETE") {
        const current = loggedIn();
        if (!deps.canCreate(current, project))
          throw new KnowledgeStoreError("\u9700\u8981\u5E94\u7528\u6210\u5458\u6743\u9650\u624D\u80FD\u5220\u9664\u7C7B\u578B", 403);
        const id2 = (url.searchParams.get("id") || "").trim();
        if (!id2)
          throw new KnowledgeStoreError("Missing type ID");
        await store.ensureImportSchema(database);
        await store.transaction(database, async (trx) => {
          const seed = await store.importSchema(database, trx) || deps.getSchema?.(project);
          const schema2 = structuredClone({ classes: seed?.classes || [], ontologies: seed?.ontologies || [], properties: seed?.properties || [], ontology_properties: seed?.ontology_properties || [] });
          if (!schema2.classes.some((row) => row.id === id2))
            throw new KnowledgeStoreError("\u7C7B\u578B\u4E0D\u5B58\u5728", 404);
          if (schema2.classes.some((row) => (row.parent_id || row.parent) === id2))
            throw new KnowledgeStoreError("\u8BF7\u5148\u5220\u9664\u4E0B\u7EA7\u7C7B\u578B", 409);
          schema2.classes = schema2.classes.filter((row) => row.id !== id2);
          await store.query(database, `FOR doc IN entity FILTER @id IN NOT_NULL(doc.class_ids, []) UPDATE doc WITH { class_ids: REMOVE_VALUE(doc.class_ids, @id), updated_at: @now, updated_at_sort: @now, updated_by_user_id: @uid } IN entity`, { id: id2, now: new Date().toISOString(), uid: current.id }, trx);
          const { body: body2 } = await store.client.database(database, "/_api/document/knowledge_schema?overwriteMode=replace", {
            method: "POST",
            headers: { "x-arango-trx-id": trx },
            body: JSON.stringify([{ _key: "definitions", ...schema2 }])
          });
          if (!Array.isArray(body2) || body2.some((row) => row.error))
            throw new Error("Type deletion failed");
        }, ["knowledge_schema"]);
        const sync = await synchronizeWrite();
        return Response.json({ ok: true, sync });
      }
      if (path === "/api/kb/ontologies" && method === "DELETE") {
        const current = loggedIn();
        if (!deps.canCreate(current, project))
          throw new KnowledgeStoreError("\u9700\u8981\u5E94\u7528\u6210\u5458\u6743\u9650\u624D\u80FD\u5220\u9664\u672C\u4F53", 403);
        const id2 = (url.searchParams.get("id") || "").trim();
        if (!id2)
          throw new KnowledgeStoreError("\u7F3A\u5C11\u672C\u4F53 ID");
        await store.ensureImportSchema(database);
        const deprecated = await store.transaction(database, async (trx) => {
          const seed = await store.importSchema(database, trx) || deps.getSchema?.(project);
          const schema2 = structuredClone({
            classes: seed?.classes || [],
            ontologies: seed?.ontologies || [],
            properties: seed?.properties || [],
            ontology_properties: seed?.ontology_properties || []
          });
          if (!schema2.ontologies.some((row) => row.id === id2))
            throw new KnowledgeStoreError("\u672C\u4F53\u4E0D\u5B58\u5728", 404);
          const ids = new Set([id2]);
          let added = true;
          while (added) {
            added = false;
            for (const row of schema2.ontologies) {
              if (ids.has(row.parent_id) && !ids.has(row.id)) {
                ids.add(row.id);
                added = true;
              }
            }
          }
          for (const row of schema2.ontologies)
            if (ids.has(row.id))
              row.status = "deprecated";
          const { body: body2 } = await store.client.database(database, "/_api/document/knowledge_schema?overwriteMode=replace", {
            method: "POST",
            headers: { "x-arango-trx-id": trx },
            body: JSON.stringify([{ _key: "definitions", ...schema2 }])
          });
          if (!Array.isArray(body2) || body2.some((row) => row.error))
            throw new Error("ArangoDB \u672C\u4F53\u5220\u9664\u5931\u8D25");
          return ids.size;
        }, ["knowledge_schema"]);
        return Response.json({ ok: true, deprecated });
      }
      if (path === "/api/kb/ontologies/clear" && method === "DELETE") {
        const current = loggedIn();
        if (!deps.canCreate(current, project))
          throw new KnowledgeStoreError("\u9700\u8981\u5E94\u7528\u6210\u5458\u6743\u9650\u624D\u80FD\u6E05\u7A7A\u672C\u4F53", 403);
        await store.ensureImportSchema(database);
        await store.transaction(database, async (trx) => {
          const saved = await store.importSchema(database, trx);
          const seed = saved || deps.getSchema?.(project);
          const { body: body2 } = await store.client.database(database, "/_api/document/knowledge_schema?overwriteMode=replace", {
            method: "POST",
            headers: { "x-arango-trx-id": trx },
            body: JSON.stringify([{ _key: "definitions", classes: seed?.classes || [], ontologies: [], properties: [], ontology_properties: [] }])
          });
          if (!Array.isArray(body2) || body2.some((row) => row.error))
            throw new Error("ArangoDB \u672C\u4F53\u6E05\u7A7A\u5931\u8D25");
        }, ["knowledge_schema"]);
        return Response.json({ ok: true });
      }
      if (["POST", "DELETE"].includes(method) && propertyWritePaths.has(path)) {
        const current = loggedIn();
        if (!deps.canCreate(current, project))
          throw new KnowledgeStoreError("\u9700\u8981\u5E94\u7528\u6210\u5458\u6743\u9650\u624D\u80FD\u7BA1\u7406\u5C5E\u6027", 403);
        let input;
        if (method === "DELETE")
          input = Object.fromEntries(url.searchParams);
        else {
          try {
            input = await req.json();
          } catch {
            throw new KnowledgeStoreError("\u8BF7\u6C42\u5185\u5BB9\u65E0\u6548");
          }
        }
        if (!input || typeof input !== "object" || Array.isArray(input))
          throw new KnowledgeStoreError("\u8BF7\u6C42\u5FC5\u987B\u662F JSON \u5BF9\u8C61");
        const operation = path.endsWith("property_create") ? "create" : path.endsWith("property_update") ? "update" : path.endsWith("property_delete") ? "delete" : method === "DELETE" ? "unlink" : "link";
        return Response.json(await maintainPropertySchema(store, database, Number(project.id), operation, input, () => deps.getSchema?.(project)));
      }
      if (path === "/api/kb/properties/from-knowledge" && method === "POST") {
        const current = loggedIn();
        if (!deps.canCreate(current, project))
          throw new KnowledgeStoreError("\u9700\u8981\u5E94\u7528\u6210\u5458\u6743\u9650\u624D\u80FD\u53CD\u5411\u751F\u6210\u5C5E\u6027", 403);
        let input;
        try {
          input = await req.json();
        } catch {
          throw new KnowledgeStoreError("\u8BF7\u6C42\u5185\u5BB9\u65E0\u6548");
        }
        if (!input || typeof input !== "object" || Array.isArray(input) || input.ontology_id != null && typeof input.ontology_id !== "string")
          throw new KnowledgeStoreError("\u672C\u4F53\u6807\u8BC6\u65E0\u6548");
        const result = await deriveSchemaFromKnowledge(store, database, Number(project.id), current, String(input.ontology_id || "").trim(), () => deps.getSchema?.(project));
        return Response.json({ ok: true, ...result });
      }
      if (path === "/api/kb/ontologies/import" && method === "POST") {
        const current = loggedIn();
        if (!deps.canCreate(current, project))
          throw new KnowledgeStoreError("\u4EC5\u5E94\u7528\u6210\u5458\u53EF\u4EE5\u5BFC\u5165\u672C\u4F53", 403);
        const raw = await req.text();
        if (new TextEncoder().encode(raw).length > 5 * 1024 * 1024)
          return Response.json({ error: "JSON \u6587\u4EF6\u4E0D\u80FD\u8D85\u8FC7 5 MB" }, { status: 413 });
        let input;
        try {
          input = JSON.parse(raw.replace(/^\uFEFF/, ""));
        } catch {
          throw new KnowledgeStoreError("JSON \u683C\u5F0F\u9519\u8BEF\uFF0C\u8BF7\u68C0\u67E5\u6587\u4EF6");
        }
        const result = await importEnterpriseOntologies(store, database, Number(project.id), input, () => deps.getSchema?.(project));
        return Response.json({ ok: true, ...result });
      }
      if (["/api/kb/entity/import", "/api/kb/entity/import-wikidata"].includes(path) && method === "POST") {
        const current = loggedIn();
        if (!deps.canCreate(current, project))
          throw new KnowledgeStoreError("\u4EC5\u5E94\u7528\u6210\u5458\u53EF\u4EE5\u5BFC\u5165\u5B9E\u4F53", 403);
        if (!deps.sync)
          throw new KnowledgeStoreError("\u672A\u914D\u7F6E Elasticsearch \u540C\u6B65\uFF0C\u65E0\u6CD5\u5BFC\u5165\u5B9E\u4F53", 503);
        let input;
        try {
          input = await req.json();
        } catch {
          throw new KnowledgeStoreError("\u65E0\u6548\u7684 JSON \u8BF7\u6C42");
        }
        if (path === "/api/kb/entity/import-wikidata") {
          const id2 = input?.id;
          const downloadMedia = input?.downloadMedia !== false;
          return wikidataImportStream(async (log) => {
            log(5, "\u6B63\u5728\u67E5\u8BE2\u77E5\u8BC6\u5B9E\u4F53");
            const knowledge = await fetchWikidataEntity(id2);
            delete knowledge.entity.images;
            delete knowledge.entity.videos;
            log(30, "\u67E5\u8BE2\u5B8C\u6210\uFF0C\u6B63\u5728\u5199\u5165 ArangoDB");
            const result2 = await importEnterpriseEntities(store, database, Number(project.id), knowledge, current, () => deps.getSchema?.(project), { referenceTrees: false });
            log(31, "\u6B63\u5728\u5BFC\u5165\u7EF4\u57FA\u767E\u79D1\u77E5\u8BC6\u9875\u9762");
            try {
              const existing = await store.get(database, result2.entityId);
              if (existing?.wiki_md?.trim())
                log(31, "\u5DF2\u6709\u77E5\u8BC6\u9875\u9762\uFF0C\u4FDD\u7559\u539F\u5185\u5BB9");
              else {
                const markdown = await fetchWikipediaMarkdown(knowledge.entity.id);
                if (markdown) {
                  await store.update(database, result2.entityId, { wiki_md: markdown }, current);
                  log(31, "\u7EF4\u57FA\u767E\u79D1 Markdown \u5DF2\u4FDD\u5B58");
                } else
                  log(31, "\u6CA1\u6709\u4E2D\u6587\u6216\u82F1\u6587\u7EF4\u57FA\u767E\u79D1\u9875\u9762");
              }
            } catch (error) {
              log(31, `\u767E\u79D1\u5BFC\u5165\u5931\u8D25\uFF0C\u7EE7\u7EED\u5904\u7406\uFF1A${error instanceof Error ? error.message : error}`);
            }
            const targets = directWikidataTargets(knowledge);
            log(32, `\u5F00\u59CB\u5BFC\u5165\u4E00\u5C42\u5173\u7CFB\u5B9E\u4F53\uFF0C\u5171 ${targets.length} \u4E2A`, { entityId: result2.entityId });
            for (let offset = 0;offset < targets.length; offset += 1) {
              const group = targets.slice(offset, offset + 1);
              const fetched = await Promise.allSettled(group.map((target) => fetchWikidataEntity(target)));
              for (let index = 0;index < fetched.length; index++) {
                const item = fetched[index];
                const target = group[index];
                const progress = 32 + Math.floor((offset + index + 1) / targets.length * 17);
                if (item.status === "rejected") {
                  log(progress, `\u5173\u7CFB\u5B9E\u4F53 ${target} \u67E5\u8BE2\u5931\u8D25\uFF1A${item.reason instanceof Error ? item.reason.message : item.reason}`);
                  continue;
                }
                try {
                  await importEnterpriseEntities(store, database, Number(project.id), item.value, current, undefined, { updateCategories: false, referenceTrees: false });
                  log(progress, `\u5DF2\u5BFC\u5165\u5173\u7CFB\u5B9E\u4F53 ${target}\uFF1A${item.value.entity.name}`);
                } catch (error) {
                  log(progress, `\u5173\u7CFB\u5B9E\u4F53 ${target} \u5165\u5E93\u5931\u8D25\uFF1A${error instanceof Error ? error.message : error}`);
                }
              }
            }
            if (downloadMedia) {
              log(50, "\u77E5\u8BC6\u5DF2\u5165\u5E93\uFF0C\u6B63\u5728\u67E5\u8BE2\u5A92\u4F53\u6587\u4EF6", { entityId: result2.entityId });
              try {
                const media = await fetchWikidataEntity(id2, true);
                log(52, `\u5A92\u4F53\u67E5\u8BE2\u5B8C\u6210\uFF1A\u56FE\u7247 ${media.entity.images.length} \u4E2A\uFF0C\u89C6\u9891 ${media.entity.videos.length} \u4E2A`);
                const resources = [...media.entity.images.map((url2) => ({ kind: "images", url: url2 })), ...media.entity.videos.map((url2) => ({ kind: "videos", url: url2 }))];
                const images = [], videos = [];
                for (let index = 0;index < resources.length; index++) {
                  const resource = resources[index];
                  log(55 + Math.floor(index / resources.length * 35), `\u6B63\u5728\u4E0B\u8F7D\u5A92\u4F53 ${index + 1}/${resources.length}\uFF1A${resource.url}`);
                  try {
                    const localized2 = await localizeEntityImportMedia({ version: 1, entity: { ...knowledge.entity, images: [], videos: [], [resource.kind]: [resource.url] } }, Number(project.id), (message) => log(55 + Math.floor(index / resources.length * 35), message));
                    try {
                      const entity = localized2.input.entity;
                      images.push(...entity.images);
                      videos.push(...entity.videos);
                      await importEnterpriseEntities(store, database, Number(project.id), { ...knowledge, entity: { ...knowledge.entity, images, videos } }, current, undefined, { referenceTrees: false });
                    } catch (error) {
                      cleanupLocalizedEntityImport(localized2.files);
                      throw error;
                    }
                    log(55 + Math.floor((index + 1) / resources.length * 35), "\u5A92\u4F53\u5DF2\u4E0B\u8F7D\u5E76\u5173\u8054");
                  } catch (error) {
                    log(90, `\u5A92\u4F53\u4E0B\u8F7D\u5931\u8D25\uFF1A${error instanceof Error ? error.message : error}`);
                  }
                }
                if (!resources.length)
                  log(90, "\u6CA1\u6709\u53EF\u4E0B\u8F7D\u7684\u56FE\u7247\u6216\u89C6\u9891");
              } catch (error) {
                log(90, `\u5A92\u4F53\u5904\u7406\u5931\u8D25\uFF0C\u77E5\u8BC6\u5DF2\u4FDD\u7559\uFF1A${error instanceof Error ? error.message : error}`);
              }
            } else
              log(90, "\u5DF2\u8DF3\u8FC7\u5A92\u4F53\u67E5\u8BE2\u548C\u4E0B\u8F7D");
            log(95, "\u6B63\u5728\u540C\u6B65\u641C\u7D22\u7D22\u5F15");
            const sync2 = await synchronizeWrite();
            log(100, sync2 === "pending" ? "\u77E5\u8BC6\u5DF2\u5165\u5E93\uFF0C\u641C\u7D22\u7D22\u5F15\u7B49\u5F85\u540E\u53F0\u540C\u6B65" : "\u5BFC\u5165\u5B8C\u6210", { done: true, entityId: result2.entityId });
          });
        }
        parseEntityImports(input);
        const localized = await localizeEntityImportMedia(input, Number(project.id));
        let result;
        try {
          result = await importEnterpriseEntities(store, database, Number(project.id), localized.input, current, () => deps.getSchema?.(project));
        } catch (error) {
          cleanupLocalizedEntityImport(localized.files);
          throw error;
        }
        const sync = await synchronizeWrite();
        return Response.json({
          ok: true,
          ...result,
          filesLocalized: localized.files.length,
          sync,
          ...sync === "pending" ? { warning: "\u5B9E\u4F53\u5DF2\u4FDD\u5B58\u5230 ArangoDB\uFF0CElasticsearch \u540C\u6B65\u6682\u672A\u5B8C\u6210\uFF0C\u540E\u53F0\u5C06\u81EA\u52A8\u91CD\u8BD5" } : {}
        }, { status: sync === "pending" ? 202 : 200 });
      }
      const importedSchema = await store.importSchema?.(database);
      const schema = importedSchema || deps.getSchema?.(project);
      if (method === "GET" && schemaReadPaths.has(path)) {
        const parse = (value) => {
          try {
            return typeof value === "string" ? JSON.parse(value) : value || [];
          } catch {
            return [];
          }
        };
        const status = url.searchParams.get("status") || "active";
        const q = (url.searchParams.get("q") || "").trim().toLocaleLowerCase();
        const filter = (rows2) => rows2.filter((row) => (status === "all" || (row.status || "active") === status) && (!q || [row.name, ...parse(row.alias)].some((value) => String(value || "").toLocaleLowerCase().includes(q))));
        if (path === "/api/kb/properties")
          return Response.json(filter(schema?.properties || []).map((row) => ({ ...row, alias: parse(row.alias), label: row.name })));
        if (path === "/api/kb/property_search") {
          const ontology = url.searchParams.get("ontology_id") || "";
          const typeName = (url.searchParams.get("type_name") || schema?.classes.find((row) => row.id === url.searchParams.get("class_id"))?.name || "").trim().toLowerCase();
          const links = schema?.ontology_properties || [];
          const rows2 = filter(schema?.properties || []).map((row) => {
            const ids = [...new Set(links.filter((link) => link.property_id === row.id).map((link) => link.ontology_id))];
            return {
              ...row,
              label: row.name,
              alias: parse(row.alias),
              types: parse(row.types),
              ontology_ids: ids,
              ontology_names: ids.map((id2) => schema?.ontologies.find((item) => item.id === id2)?.name || id2),
              linked_to_ontology: ids.includes(ontology)
            };
          }).filter((row) => (!ontology || url.searchParams.get("association_mode") !== "linked" || row.linked_to_ontology) && (!typeName || parse(row.types).some((type) => String(type).trim().toLowerCase() === typeName)));
          const offset = integer(url.searchParams.get("offset"), 0, 1e6), limit = integer(url.searchParams.get("limit"), 20, 500);
          return Response.json({ items: rows2.slice(offset, offset + limit), total: rows2.length });
        }
        if (path === "/api/kb/ontology/property") {
          const ontologyId = url.searchParams.get("ontology_id");
          if (!ontologyId)
            throw new KnowledgeStoreError("\u7F3A\u5C11 ontology_id");
          const ontologyIds = new Set([ontologyId]);
          if (url.searchParams.get("include_inherited") === "1") {
            let current = schema?.ontologies.find((row) => row.id === ontologyId);
            while (current?.parent_id && !ontologyIds.has(current.parent_id)) {
              ontologyIds.add(current.parent_id);
              current = schema?.ontologies.find((row) => row.id === current.parent_id);
            }
          }
          const links = (schema?.ontology_properties || []).filter((row) => ontologyIds.has(row.ontology_id));
          return Response.json({
            items: (schema?.properties || []).filter((row) => links.some((link) => link.property_id === row.id)).map((row) => {
              const isLocal = links.some((link) => link.property_id === row.id && link.ontology_id === ontologyId);
              return { ...row, label: row.name, is_local: isLocal, inherited: !isLocal, types: parse(row.types) };
            })
          });
        }
        const rows = filter(schema?.ontologies || []).map((row) => ({ ...row, alias: parse(row.alias) }));
        if (path === "/api/kb/ontologies")
          return Response.json(rows);
        const flat = rows.filter((row) => row.name !== "\u5B9E\u4F53\u6761\u76EE" && !row.alias.includes("Wikibase Item"));
        const tree = (parent, ancestors = new Set) => flat.filter((row) => (row.parent_id || null) === parent && !ancestors.has(row.id)).map((row) => ({ ...row, label: row.name, children: tree(row.id, new Set([...ancestors, row.id])) }));
        return Response.json({ items: tree(null), flat });
      }
      const resultNode = (node) => {
        const result = arangoNodeResponse(node, user);
        if (!schema)
          return result;
        const classes = schema.classes.filter((cls) => result.categoryIds.includes(cls.id));
        const ancestors = new Set;
        const classById = new Map(schema.classes.map((cls) => [cls.id, cls]));
        for (const cls of classes) {
          const visited = new Set([cls.id]);
          let parent = cls.parent_id;
          while (parent && !visited.has(parent)) {
            visited.add(parent);
            ancestors.add(parent);
            parent = classById.get(parent)?.parent_id;
          }
        }
        const displayClasses = classes.filter((cls) => !ancestors.has(cls.id));
        const ontology = schema.ontologies.find((type) => type.id === node.type || type.name === node.type);
        return {
          ...result,
          classes,
          categoryLabels: displayClasses.map((cls) => cls.name),
          classLabel: displayClasses.map((cls) => cls.name).join("\u3001") || null,
          color: ontology?.color || classes[0]?.color || null,
          ontology: ontology || null,
          typeLabel: ontology?.name || result.typeLabel
        };
      };
      const graphNode = (node) => {
        const { data, ...fields } = resultNode(node);
        return fields;
      };
      await store.ensure(database);
      let body = {};
      if (["POST", "PUT", "PATCH"].includes(method)) {
        try {
          body = req.body === null && /^\/api\/knowledge\/[^/]+\/(like|share)$/.test(path) ? {} : await req.json();
        } catch {
          throw new KnowledgeStoreError("\u65E0\u6548\u7684 JSON \u8BF7\u6C42");
        }
        if (!body || typeof body !== "object" || Array.isArray(body))
          throw new KnowledgeStoreError("\u8BF7\u6C42\u5FC5\u987B\u662F JSON \u5BF9\u8C61");
      }
      const id = cleanKnowledgeId(url.searchParams.get("id") || url.searchParams.get("entityId") || url.searchParams.get("entity_id") || body.id || body.entityId || body.entity_id);
      if (path === "/api/kb/entity/sync-attributes" && method === "POST") {
        const current = loggedIn();
        const node = await store.get(database, id);
        if (!node || !canUseArangoKnowledge(node, current, "edit"))
          throw new KnowledgeStoreError("\u77E5\u8BC6\u4E0D\u5B58\u5728\u6216\u65E0\u7F16\u8F91\u6743\u9650", 403);
        if (!deps.canCreate(current, project))
          throw new KnowledgeStoreError("\u4EC5\u5E94\u7528\u6210\u5458\u53EF\u4EE5\u540C\u6B65\u5173\u8054\u5B9E\u4F53", 403);
        const wikidataId = /^Q[1-9][0-9]*$/.test(id) ? id : String(node.link || "").match(/^https:\/\/www\.wikidata\.org\/wiki\/(Q[1-9][0-9]*)$/)?.[1];
        if (!wikidataId)
          return Response.json({ error: "\u8BF7\u5148\u901A\u8FC7\u540C\u6B65\u767E\u79D1\u6DFB\u52A0 Wikidata ID", code: "WIKIDATA_ID_REQUIRED" }, { status: 400 });
        return wikidataImportStream(async (log) => {
          log(10, "\u6B63\u5728\u83B7\u53D6 Wikidata \u5C5E\u6027\uFF08\u8FC7\u6EE4\u5916\u90E8\u6807\u8BC6\u7B26\uFF09");
          const data = await fetchWikidataEntity(wikidataId);
          const aligned = new Map([[wikidataId, id]]);
          const targetLabels = new Map([[wikidataId, localizedText(node.labels) || data.entity.name]]);
          for (const attribute of data.entity.attributes)
            for (const value of attribute.value) {
              if (value && typeof value === "object" && value.label_zh)
                targetLabels.set(value.id, value.label_zh);
            }
          const targets = directWikidataTargets(data).filter((target) => target !== id);
          for (const [index, target] of targets.entries()) {
            const progress = 10 + Math.floor((index + 1) / targets.length * 40);
            const existingTarget = await store.get(database, target);
            if (existingTarget) {
              if (!canUseArangoKnowledge(existingTarget, current, "read"))
                throw new KnowledgeStoreError("\u5173\u8054\u5B9E\u4F53\u4E0D\u5B58\u5728\u6216\u65E0\u8BBF\u95EE\u6743\u9650", 403);
              aligned.set(target, cleanKnowledgeId(existingTarget.sqlite_id || existingTarget.id || target));
              if (!targetLabels.has(target))
                targetLabels.set(target, localizedText(existingTarget.labels));
              log(progress, `\u5173\u8054\u5B9E\u4F53 ${target} \u5DF2\u5728\u5E93\u4E2D`);
              continue;
            }
            log(progress, `\u6B63\u5728\u5BFC\u5165\u5173\u8054\u5B9E\u4F53 ${target}`);
            const related = await fetchWikidataEntity(target);
            if (!targetLabels.has(target))
              targetLabels.set(target, related.entity.name);
            const names = [related.entity.name, ...data.entity.attributes.flatMap((attribute) => attribute.value).filter((value) => value && typeof value === "object" && value.id === target).map((value) => value.label_zh)].filter((name) => name && name !== target).map((name) => String(name).trim().toLocaleLowerCase());
            const candidates = (await store.query(database, `FOR doc IN entity
              LET names = APPEND(VALUES(NOT_NULL(doc.labels, {}))[*].value, FLATTEN(VALUES(NOT_NULL(doc.aliases, {})))[*].value)
              FILTER doc.link == @link OR LENGTH(INTERSECTION(@names, (FOR name IN names RETURN LOWER(TRIM(name))))) > 0
              RETURN doc`, { link: related.entity.link, names })).filter((candidate) => canUseArangoKnowledge(candidate, current, "read"));
            const linked = candidates.filter((candidate) => candidate.link === related.entity.link);
            const matches = linked.length ? linked : candidates;
            if (matches.length > 1)
              throw new KnowledgeStoreError(`\u5173\u8054\u5B9E\u4F53 ${target}\uFF08${related.entity.name}\uFF09\u5339\u914D\u5230\u591A\u4E2A\u5DF2\u6709\u5B9E\u4F53\uFF0C\u8BF7\u5148\u786E\u8BA4\u5BF9\u5E94\u5173\u7CFB\u540E\u91CD\u8BD5`, 409);
            if (matches.length === 1) {
              const matched = matches[0];
              aligned.set(target, cleanKnowledgeId(matched.sqlite_id || matched.id));
              log(progress, `\u5DF2\u5BF9\u9F50\u5DF2\u6709\u5B9E\u4F53 ${related.entity.name}\uFF0C\u590D\u7528\u77E5\u8BC6\u5E93\u5173\u8054`);
              continue;
            }
            const entity = {
              ...related.entity,
              visibility: node.visibility || "private",
              attributes: related.entity.attributes.filter((attribute) => attribute.datatype !== "wikibase-item")
            };
            delete entity.images;
            delete entity.videos;
            await importEnterpriseEntities(store, database, Number(project.id), { version: 1, entity }, current, () => deps.getSchema?.(project), { updateTrees: false, updateCategories: false, referenceTrees: false });
            log(progress, `\u5DF2\u5BFC\u5165\u5173\u8054\u5B9E\u4F53 ${target}\uFF1A${entity.name}`);
            aligned.set(target, target);
          }
          const existing = await store.attributes(database, id);
          const attributes = data.entity.attributes.filter((attribute) => attribute.datatype !== "external-id");
          for (const [index, attribute] of attributes.entries()) {
            const previous = existing.find((item) => item.key === attribute.id);
            await store.saveAttribute(database, {
              ...previous ? { id: previous.id } : {},
              node_id: id,
              property: attribute.id,
              property_name_snapshot: attribute.name,
              datatype: attribute.datatype,
              value: attribute.datatype === "wikibase-item" ? [...new Map(attribute.value.map((value) => {
                const label = targetLabels.get(value.id) || value.label_zh || "\u672A\u547D\u540D\u5B9E\u4F53";
                const resolved = { ...value, id: aligned.get(value.id) || value.id, label_zh: label, entity_label_zh: label };
                return [resolved.id, resolved];
              })).values()] : attribute.value
            }, current);
            log(50 + Math.floor((index + 1) / attributes.length * 40), `\u5DF2\u540C\u6B65 ${attribute.name}`);
          }
          const sync = await synchronizeWrite();
          log(100, `\u5DF2\u540C\u6B65 ${attributes.length} \u9879\u5C5E\u6027${sync === "pending" ? "\uFF0C\u7D22\u5F15\u7B49\u5F85\u540C\u6B65" : ""}`, { done: true, entityId: id });
        });
      }
      if (path === "/api/kb/entity/sync-wikipedia" && method === "POST") {
        const current = loggedIn();
        const node = await store.get(database, id);
        if (!node || !canUseArangoKnowledge(node, current, "edit"))
          throw new KnowledgeStoreError("\u77E5\u8BC6\u4E0D\u5B58\u5728\u6216\u65E0\u7F16\u8F91\u6743\u9650", 403);
        const wikidataId = /^Q[1-9][0-9]*$/.test(id) ? id : String(node.link || "").match(/^https:\/\/www\.wikidata\.org\/wiki\/(Q[1-9][0-9]*)$/)?.[1];
        if (!wikidataId)
          return Response.json({ error: "\u8BF7\u5148\u4E3A\u6B64\u77E5\u8BC6\u6DFB\u52A0 Wikidata ID\uFF0C\u518D\u540C\u6B65 Wiki \u767E\u79D1", code: "WIKIDATA_ID_REQUIRED" }, { status: 400 });
        if (String(node.wiki_md || "").trim() && body.overwrite !== true) {
          return Response.json({ error: "\u77E5\u8BC6\u9875\u9762\u5DF2\u6709\u5185\u5BB9\uFF0C\u8BF7\u786E\u8BA4\u662F\u5426\u8986\u76D6", code: "WIKI_OVERWRITE_REQUIRED" }, { status: 409 });
        }
        return wikidataImportStream(async (log) => {
          log(10, "\u6B63\u5728\u83B7\u53D6 Wikipedia \u767E\u79D1\u9875\u9762\uFF08\u4F18\u5148\u4E2D\u6587\uFF09");
          const markdown = await fetchWikipediaMarkdown(wikidataId);
          if (!markdown)
            throw new KnowledgeStoreError("\u6B64\u5B9E\u4F53\u6CA1\u6709\u4E2D\u6587\u6216\u82F1\u6587 Wikipedia \u9875\u9762");
          log(70, "\u5DF2\u8F6C\u6362\u4E3A Markdown\uFF0C\u6B63\u5728\u4FDD\u5B58\u77E5\u8BC6\u9875\u9762");
          const latest = await store.get(database, id);
          if (String(latest?.wiki_md || "") !== String(node.wiki_md || ""))
            throw new KnowledgeStoreError("\u77E5\u8BC6\u9875\u9762\u5728\u540C\u6B65\u671F\u95F4\u5DF2\u4FEE\u6539\uFF0C\u8BF7\u91CD\u65B0\u540C\u6B65");
          await store.update(database, id, { wiki_md: markdown }, current);
          log(90, "\u767E\u79D1\u5DF2\u4FDD\u5B58\uFF0C\u6B63\u5728\u540C\u6B65\u7D22\u5F15");
          const sync = await synchronizeWrite();
          log(100, sync === "pending" ? "\u767E\u79D1\u5DF2\u4FDD\u5B58\uFF0C\u7D22\u5F15\u7B49\u5F85\u540C\u6B65" : "Wikipedia \u767E\u79D1\u540C\u6B65\u5B8C\u6210", { done: true, entityId: id });
        });
      }
      if (path === "/api/kb/entity/sync-media" && method === "POST") {
        const current = loggedIn();
        const node = await store.get(database, id);
        if (!node || !canUseArangoKnowledge(node, current, "edit"))
          throw new KnowledgeStoreError("\u77E5\u8BC6\u4E0D\u5B58\u5728\u6216\u65E0\u7F16\u8F91\u6743\u9650", 403);
        const wikidataId = /^Q[1-9][0-9]*$/.test(id) ? id : String(node.link || "").match(/^https:\/\/www\.wikidata\.org\/wiki\/(Q[1-9][0-9]*)$/)?.[1];
        if (!wikidataId)
          throw new KnowledgeStoreError("\u6B64\u77E5\u8BC6\u6CA1\u6709 Wikidata \u5B9E\u4F53 ID");
        return wikidataImportStream(async (log) => {
          log(5, "\u6B63\u5728\u67E5\u8BE2\u56FE\u7247\u548C\u89C6\u9891");
          const media = await fetchWikidataEntity(wikidataId, true);
          const resources = [...media.entity.images.map((url2) => ({ kind: "images", url: url2 })), ...media.entity.videos.map((url2) => ({ kind: "videos", url: url2 }))];
          log(10, `\u627E\u5230\u56FE\u7247 ${media.entity.images.length} \u4E2A\uFF0C\u89C6\u9891 ${media.entity.videos.length} \u4E2A`);
          for (let index = 0;index < resources.length; index++) {
            const resource = resources[index];
            const progress = 10 + Math.floor(index / resources.length * 80);
            log(progress, `\u6B63\u5728\u540C\u6B65 ${index + 1}/${resources.length}\uFF1A${resource.url}`);
            let files = [];
            try {
              const localized = await localizeEntityImportMedia({ version: 1, entity: { [resource.kind]: [resource.url] } }, Number(project.id), (message) => log(progress, message));
              files = localized.files;
              const latest = await store.get(database, id);
              const rawMedia = latest?.[resource.kind];
              const existing = typeof rawMedia === "string" ? JSON.parse(rawMedia || "[]") : rawMedia;
              const downloaded = localized.input.entity[resource.kind];
              await store.update(database, id, { [resource.kind]: [...new Set([...Array.isArray(existing) ? existing : [], ...downloaded])] }, current);
              log(progress, "\u5DF2\u4FDD\u5B58\u5230\u672C\u5730\u77E5\u8BC6\u5E93");
            } catch (error) {
              cleanupLocalizedEntityImport(files);
              log(progress, `\u540C\u6B65\u5931\u8D25\uFF1A${error instanceof Error ? error.message : error}`);
            }
          }
          const sync = await synchronizeWrite();
          log(100, sync === "pending" ? "\u5A92\u4F53\u5904\u7406\u7ED3\u675F\uFF0C\u7D22\u5F15\u7B49\u5F85\u540C\u6B65" : "\u5A92\u4F53\u5904\u7406\u7ED3\u675F", { done: true, entityId: id });
        });
      }
      if (path === "/api/kb/geography/viewport" && method === "GET") {
        const selected = url.searchParams.get("class_id");
        const classes = selected ? new Set([selected]) : null;
        if (classes && schema) {
          let added = true;
          while (added) {
            added = false;
            for (const row of schema.classes)
              if (classes.has(row.parent_id) && !classes.has(row.id)) {
                classes.add(row.id);
                added = true;
              }
          }
        }
        const result = await geographicSearch.search(database, url.searchParams, user, classes ? [...classes] : null, url.searchParams.get("hide_entity") === "1" ? hiddenKnowledgeTypes(schema?.ontologies) : []);
        return Response.json({ ...result, items: result.items.map((item) => ({ ...item, node: resultNode(item.node) })), source: "arangodb-geo" });
      }
      if (path === "/api/kb/entity/relationships" && method === "POST") {
        if (!Array.isArray(body.ids) || body.ids.length > 100 || body.ids.some((id2) => typeof id2 !== "string" || !id2.trim() || id2.length > 512)) {
          throw new KnowledgeStoreError("\u8BF7\u63D0\u4F9B\u4E0D\u8D85\u8FC7 100 \u4E2A\u6709\u6548\u5B9E\u4F53 ID");
        }
        if (!body.ids.length)
          return Response.json({ items: [] });
        const rows = await store.relationshipCards(database, body.ids, user);
        return Response.json({
          items: rows.map((row) => ({
            node: resultNode(row.node),
            truncated: row.truncated,
            relations: row.relations.map((relation) => ({
              node: resultNode(relation.node),
              propertyId: relation.edge.property_id,
              propertyName: relation.edge.property_name || relation.edge.property_id || "\u5173\u8054",
              direction: relation.edge._from === row.node._id ? "outgoing" : "incoming"
            }))
          }))
        });
      }
      const interaction = path.match(/^\/api\/knowledge\/([^/]+)(?:\/(interaction|comments|like|share))?$/);
      const commentDelete = path.match(/^\/api\/comments\/([^/]+)$/);
      if (interaction || commentDelete && method === "DELETE") {
        let nodeId = interaction ? cleanKnowledgeId(decodeURIComponent(interaction[1])) : "";
        const action = interaction?.[2] || (commentDelete ? "comments" : "interaction");
        if (!(method === "GET" && ["interaction", "comments"].includes(action) || method === "POST" && ["comments", "like", "share"].includes(action) || method === "DELETE" && (action === "like" || commentDelete))) {
          return Response.json({ error: "\u4E0D\u652F\u6301\u7684\u8BF7\u6C42\u65B9\u6CD5" }, { status: 405 });
        }
        if (method !== "GET")
          loggedIn();
        if (commentDelete) {
          const rows = await store.query(database, `FOR doc IN entity
            FILTER @commentId IN NOT_NULL(doc.interactions.comments, [])[*].id
            LIMIT 1 RETURN { id: doc.sqlite_id || doc.id }`, { commentId: decodeURIComponent(commentDelete[1]) });
          if (!rows.length)
            throw new KnowledgeStoreError("\u8BC4\u8BBA\u4E0D\u5B58\u5728", 404);
          nodeId = rows[0].id;
        }
        const result = await store.interact(database, nodeId, user, action, method, { ...body, commentId: commentDelete ? decodeURIComponent(commentDelete[1]) : undefined });
        const shareUrl = new URL("/kb/detail", url.origin);
        shareUrl.searchParams.set("id", nodeId);
        shareUrl.searchParams.set("db", database);
        return Response.json({
          ...result,
          ...method !== "GET" ? { success: true, sync: await synchronizeWrite() } : {},
          ...action === "share" ? { shareUrl: shareUrl.toString() } : {}
        }, { status: action === "comments" && method === "POST" ? 201 : 200 });
      }
      if (["/api/kb/entity_search", "/api/kb/discover/search"].includes(path) && method === "GET") {
        const discovery = path === "/api/kb/discover/search";
        const backend = discovery ? "elasticsearch" : "arangosearch";
        if (discovery && !deps.search)
          throw new KnowledgeStoreError("\u672A\u914D\u7F6E Elasticsearch \u9996\u9875\u4E0E\u68C0\u7D22\u670D\u52A1", 503);
        const classId = url.searchParams.get("class_id");
        let classIds = classId ? [classId] : null;
        if (classId && schema) {
          const descendants = new Set([classId]);
          let added = true;
          while (added) {
            added = false;
            for (const cls of schema.classes)
              if (descendants.has(cls.parent_id || cls.parent) && !descendants.has(cls.id)) {
                descendants.add(cls.id);
                added = true;
              }
          }
          classIds = [...descendants];
        }
        let page;
        const selectedType = url.searchParams.get("type");
        const discoveryTypes = discovery && selectedType ? new Set([selectedType]) : null;
        if (discoveryTypes && schema) {
          let added = true;
          while (added) {
            added = false;
            for (const type of schema.ontologies)
              if (discoveryTypes.has(type.parent_id) && !discoveryTypes.has(type.id)) {
                discoveryTypes.add(type.id);
                added = true;
              }
          }
        }
        const propertyInput = url.searchParams.get("property_id");
        const propertyId = discovery && propertyInput ? schema?.properties.find((property) => property.id === propertyInput || String(property.name || "").trim().toLowerCase() === propertyInput.trim().toLowerCase())?.id || propertyInput : propertyInput;
        if (discovery) {
          const month = url.searchParams.get("publication_month");
          const year = url.searchParams.get("publication_year");
          if (year && !/^\d{4}$/.test(year))
            throw new KnowledgeStoreError("\u53D1\u5E03\u5E74\u4EFD\u683C\u5F0F\u65E0\u6548");
          if (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
            throw new KnowledgeStoreError("\u53D1\u5E03\u6708\u4EFD\u683C\u5F0F\u65E0\u6548");
          const from = url.searchParams.get("updated_from"), to = url.searchParams.get("updated_to");
          if ([from, to].some((date) => date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)))
            throw new KnowledgeStoreError("\u66F4\u65B0\u65F6\u95F4\u683C\u5F0F\u65E0\u6548");
          if (from && to && from > to)
            throw new KnowledgeStoreError("\u5F00\u59CB\u65E5\u671F\u4E0D\u80FD\u665A\u4E8E\u7ED3\u675F\u65E5\u671F");
        }
        try {
          page = await (discovery && !url.searchParams.get("tag")?.trim() ? deps.search : arangoSearch).search(database, user, {
            tag: discovery ? url.searchParams.get("tag") : null,
            q: url.searchParams.get("q"),
            limit: integer(url.searchParams.get("limit"), 20, 500),
            offset: integer(url.searchParams.get("offset"), 0, 1e6),
            classIds,
            type: discoveryTypes ? null : selectedType,
            ...discoveryTypes ? { includeTypes: [...discoveryTypes] } : {},
            order: url.searchParams.get("order"),
            emptyType: url.searchParams.has("type") && url.searchParams.get("type") === "",
            hasTags: ["0", "1"].includes(url.searchParams.get("has_tags") || "") ? url.searchParams.get("has_tags") === "1" : undefined,
            hasCategory: ["0", "1"].includes(url.searchParams.get("has_category") || "") ? url.searchParams.get("has_category") === "1" : undefined,
            hasImage: ["1", "true"].includes(url.searchParams.get("has_image") || ""),
            hasMedia: ["1", "true"].includes(url.searchParams.get("has_media") || ""),
            propertyId,
            propertyValue: url.searchParams.get("property_value"),
            ...discovery ? {
              dateField: url.searchParams.get("date_field") === "updated" ? "updated" : "created",
              publicationMonths: url.searchParams.get("publication_months") === "1",
              publicationMonth: url.searchParams.get("publication_month"),
              publicationYear: url.searchParams.get("publication_year"),
              matchMode: url.searchParams.get("match_mode"),
              searchScope: url.searchParams.get("search_scope"),
              excludeQuery: url.searchParams.get("exclude_q"),
              updatedFrom: url.searchParams.get("updated_from"),
              updatedTo: url.searchParams.get("updated_to")
            } : {},
            definedClasses: ["1", "true"].includes(url.searchParams.get("defined_class_only") || "") && schema ? schema.classes.map((cls) => cls.id) : null,
            definedTypes: ["1", "true"].includes(url.searchParams.get("defined_type_only") || "") && schema ? schema.ontologies.map((type) => type.id) : null,
            excludeTypes: ["1", "true"].includes(url.searchParams.get("hide_entity") || "") ? hiddenKnowledgeTypes(schema?.ontologies) : []
          });
        } catch (error) {
          console.error(`${backend} search failed:`, error);
          throw new KnowledgeStoreError(discovery ? "Elasticsearch \u9996\u9875\u4E0E\u68C0\u7D22\u670D\u52A1\u6682\u65F6\u4E0D\u53EF\u7528\uFF0C\u8BF7\u68C0\u67E5\u540C\u6B65\u5668\u72B6\u6001" : "ArangoSearch \u77E5\u8BC6\u68C0\u7D22\u6682\u65F6\u4E0D\u53EF\u7528\uFF0C\u8BF7\u68C0\u67E5\u641C\u7D22\u89C6\u56FE", 503);
        }
        return Response.json({ nodes: page.nodes.map(resultNode), total: page.total, ..."months" in page ? { months: page.months } : {}, searchBackend: backend }, { headers: { "X-Knowledge-Search": backend } });
      }
      if (path === "/api/kb/tags" && method === "GET") {
        const parseTags = (raw) => {
          try {
            const value = typeof raw === "string" ? JSON.parse(raw) : raw;
            return Array.isArray(value) ? value : [];
          } catch {
            return [];
          }
        };
        const tags = await store.tags(database, user);
        return Response.json({ tags: sortTags([
          ...tags,
          ...(schema?.classes || []).flatMap((cls) => parseTags(cls.tags)),
          ...parseTags(url.searchParams.get("custom_tags"))
        ]) });
      }
      if (path === "/api/kb/classes" && method === "GET") {
        if (url.searchParams.get("counts") === "0") {
          const q2 = (url.searchParams.get("q") || "").toLowerCase();
          return Response.json((schema?.classes || []).filter((cls) => String(cls.name || "").toLowerCase().includes(q2)).map((cls) => ({
            id: cls.id,
            name: cls.name,
            label: cls.name,
            parent_id: cls.parent_id || cls.parent || null,
            parent: cls.parent_id || cls.parent || null,
            color: cls.color,
            image: cls.image,
            sort_order: cls.sort_order
          })));
        }
        const summary = await store.summary(database, user);
        const counts = new Map(summary.categories.map((row) => [row.id, row.count]));
        const q = (url.searchParams.get("q") || "").toLowerCase();
        const parse = (value) => {
          try {
            return typeof value === "string" ? JSON.parse(value) : value || [];
          } catch {
            return [];
          }
        };
        return Response.json((schema?.classes || []).filter((cls) => String(cls.name || "").toLowerCase().includes(q)).map((cls) => ({
          ...cls,
          label: cls.name,
          parent: cls.parent_id,
          instance_count: counts.get(cls.id) || 0,
          tags: sortTags(parse(cls.tags)),
          analyses: parse(cls.analyses)
        })));
      }
      if (path === "/api/kb/entity/class") {
        if (method === "GET") {
          const node = await store.require(database, id, user);
          return Response.json({ items: schema?.classes.filter((cls) => (node.class_ids || []).includes(cls.id)).map((cls) => ({ ...cls, label: cls.name })) || [] });
        }
        if (method === "POST" || method === "DELETE") {
          const classId = String(body.class_id || url.searchParams.get("class_id") || "").trim();
          if (method === "POST" && !classId)
            throw new KnowledgeStoreError("\u7F3A\u5C11\u5206\u7C7B");
          if (classId && schema && !schema.classes.some((cls) => cls.id === classId))
            throw new KnowledgeStoreError("\u5206\u7C7B\u4E0D\u5C5E\u4E8E\u5F53\u524D\u5E94\u7528");
          await store.classify(database, id, classId, method === "DELETE", loggedIn());
          return Response.json({ ok: true, sync: await synchronizeWrite() });
        }
      }
      if (path === "/api/kb/node-types" && method === "GET") {
        return Response.json((await store.summary(database, user)).types);
      }
      if (path === "/api/kb/stats" && method === "GET") {
        const summary = await store.summary(database, user);
        return Response.json({
          counts: {
            entity: summary.entities,
            link: summary.attributes,
            instance: schema?.classes.length || 0,
            property: schema?.properties.length || 0
          }
        });
      }
      if (path === "/api/kb/node/random" && method === "GET") {
        const page = await store.list(database, user, { limit: 1, offset: 0, order: "random" });
        return Response.json({ node: page.nodes[0] ? resultNode(page.nodes[0]) : null });
      }
      if (path === "/api/kb/graph" && method === "GET") {
        const page = await store.list(database, user, { limit: 500, offset: 0, classId: url.searchParams.get("class_id") });
        const handles = page.nodes.map((node) => node._id);
        const edges = await store.query(database, "FOR e IN link FILTER e._from IN @handles AND e._to IN @handles AND e._from != e._to RETURN e", { handles });
        return Response.json({
          nodes: page.nodes.map(graphNode),
          edges: edges.map((e) => ({
            id: `${e.sqlite_id}:${e.target_id}`,
            source: e.source_id,
            target: e.target_id,
            type: e.property_id,
            label: e.property_name || e.property_id
          })),
          total: page.total,
          truncated: page.total > page.nodes.length
        });
      }
      if (path === "/api/kb/nodes" && method === "POST") {
        const current = loggedIn();
        if (!deps.canCreate(current, project))
          throw new KnowledgeStoreError("\u9700\u8981\u5E94\u7528\u6210\u5458\u6743\u9650\u624D\u80FD\u521B\u5EFA\u77E5\u8BC6", 403);
        if (body.mapCategoryToOntology === true) {
          const categoryIds = body.categoryIds;
          if (!Array.isArray(categoryIds) || categoryIds.some((id2) => typeof id2 !== "string"))
            throw new KnowledgeStoreError("\u5206\u7C7B\u5217\u8868\u65E0\u6548");
          delete body.type;
          body.typeId = null;
          if (categoryIds.length) {
            const definitions = await store.importSchema(database) || deps.getSchema?.(project);
            if (categoryIds.some((id2) => !definitions?.classes.some((row) => row.id === id2)))
              throw new KnowledgeStoreError("\u6240\u9009\u5206\u7C7B\u4E0D\u5B58\u5728");
            const validTypes = (definitions?.ontologies || []).filter((row) => row.status !== "deprecated").map((row) => row.id);
            const readable = await store.searchAccess(database, current);
            const candidates = await store.query(database, `FOR doc IN entity
                FILTER doc._key IN @readable AND doc.type IN @types
                  AND LENGTH(INTERSECTION(NOT_NULL(doc.class_ids, []), @categories)) > 0
                COLLECT type = doc.type WITH COUNT INTO uses
                SORT uses DESC, type ASC LIMIT 1 RETURN type`, { readable: readable.map((row) => row.key), types: validTypes, categories: categoryIds });
            body.typeId = candidates[0] || null;
          }
        }
        const prepared = await prepareEntityImageValues(body, Number(project.id));
        const node = await store.create(database, Number(project.id), prepared, current);
        return Response.json({ ok: true, node: resultNode(node), sync: await synchronizeWrite() });
      }
      if (path === "/api/kb/nodes/update" && method === "POST") {
        if (!id)
          throw new KnowledgeStoreError("\u7F3A\u5C11\u77E5\u8BC6 ID");
        const current = loggedIn();
        await store.require(database, id, current, "edit");
        const prepared = await prepareEntityImageValues(body, Number(project.id));
        const node = await store.update(database, id, prepared, current);
        return Response.json({ ok: true, node: resultNode(node), sync: await synchronizeWrite() });
      }
      if (path === "/api/kb/nodes" && method === "DELETE") {
        if (!id)
          throw new KnowledgeStoreError("\u7F3A\u5C11\u77E5\u8BC6 ID");
        await store.remove(database, id, loggedIn());
        return Response.json({ ok: true, success: true, sync: await synchronizeWrite() });
      }
      if (["/api/kb/node", "/api/kb/node/relation-insights"].includes(path) && method === "GET") {
        if (!id)
          throw new KnowledgeStoreError("\u7F3A\u5C11\u77E5\u8BC6 ID");
        const node = await store.require(database, id, user);
        if (path === "/api/kb/node" && url.searchParams.get("basic") === "1") {
          return Response.json({ node: resultNode(node) }, { headers: { "Cache-Control": "private, no-store" } });
        }
        const [attributes, graph] = await Promise.all([
          path === "/api/kb/node" ? store.attributes(database, id) : Promise.resolve([]),
          store.relationPaths?.(database, id, user, integer(url.searchParams.get("relation_limit"), 500, 1000))
        ]);
        node._search_attributes = attributes;
        if (graph)
          return Response.json({ node: resultNode(node), ...buildRelationInsights(node, graph.paths, resultNode, graph.truncated) });
        const rows = await store.relations(database, id, user);
        const neighbors = new Map;
        const incomingRelations = [];
        for (const row of rows) {
          const sourceId = cleanKnowledgeId(row.source.sqlite_id || row.source.id);
          const targetId = cleanKnowledgeId(row.target.sqlite_id || row.target.id);
          const edge = {
            id: `${row.edge.sqlite_id}:${targetId}`,
            source: sourceId,
            target: targetId,
            type: row.edge.property_id,
            label: row.edge.property_name || row.edge.property_id,
            isAttribute: true
          };
          if (sourceId !== id)
            neighbors.set(sourceId, { node: resultNode(row.source), edge });
          if (targetId !== id)
            neighbors.set(targetId, { node: resultNode(row.target), edge });
          if (targetId === id)
            incomingRelations.push({
              source: resultNode(row.source),
              propertyId: row.edge.property_id,
              propertyName: row.edge.property_name || row.edge.property_id || "\u5173\u8054"
            });
        }
        if (incomingRelations.length) {
          const handles = [...new Set(rows.filter((row) => cleanKnowledgeId(row.target.sqlite_id || row.target.id) === id).map((row) => row.source._id))].filter(Boolean);
          const secondLevel = handles.length ? await store.query(database, `FOR edge IN link
            FILTER edge._to IN @handles AND edge._from != edge._to
            LET source = DOCUMENT(edge._from) LET target = DOCUMENT(edge._to)
            FILTER source != null AND target != null RETURN { edge, source, target }`, { handles }) : [];
          const children = new Map;
          for (const row of secondLevel) {
            const sourceId = cleanKnowledgeId(row.source.sqlite_id || row.source.id);
            if (sourceId === id || !canUseArangoKnowledge(row.source, user) || !canUseArangoKnowledge(row.target, user))
              continue;
            const targetId = cleanKnowledgeId(row.target.sqlite_id || row.target.id);
            const group = children.get(targetId) || [];
            group.push({
              source: resultNode(row.source),
              propertyId: row.edge.property_id,
              propertyName: row.edge.property_name || row.edge.property_id || "\u5173\u8054"
            });
            children.set(targetId, group);
          }
          for (const relation of incomingRelations) {
            const group = children.get(relation.source.id);
            if (group?.length)
              relation.secondLevel = group;
          }
        }
        return Response.json({ node: resultNode(node), neighbors: [...neighbors.values()], incomingRelations });
      }
      if (path === "/api/kb/node/attributes" && method === "GET") {
        const node = await store.require(database, id, user);
        const attrs = (await store.attributes(database, id)).map(arangoAttributeResponse);
        return Response.json(relationAttributeResponse(attrs, node.relation_order));
      }
      if (["/api/kb/node/relations", "/api/kb/node/graph"].includes(path) && method === "GET") {
        const center = await store.require(database, id, user);
        const rows = await store.relations(database, id, user, url.searchParams.get("direction") || "both");
        const nodes = new Map([[id, graphNode(center)]]);
        const edges = rows.map(({ edge, source, target }) => {
          const sourceId = cleanKnowledgeId(source.sqlite_id || source.id), targetId = cleanKnowledgeId(target.sqlite_id || target.id);
          nodes.set(sourceId, graphNode(source));
          nodes.set(targetId, graphNode(target));
          return { id: `${edge.sqlite_id}:${targetId}`, source: sourceId, target: targetId, type: edge.property_id, label: edge.property_name || edge.property_id, isAttribute: true };
        });
        return Response.json(path.endsWith("/graph") ? { nodes: [...nodes.values()], edges } : { items: edges });
      }
      if (path === "/api/kb/attributes/save" && method === "POST") {
        const definition = schema?.properties.find((prop) => prop.id === (body.property || body.prop));
        if (definition?.status === "deprecated")
          throw new KnowledgeStoreError("\u4E0D\u80FD\u7F16\u8F91\u5DF2\u5E9F\u5F03\u7684\u5C5E\u6027");
        const attr = await store.saveAttribute(database, {
          ...body,
          datatype: body.datatype || definition?.datatype,
          property_name_snapshot: definition?.name || body.property_name_snapshot
        }, loggedIn());
        return Response.json({ ...arangoAttributeResponse(attr), sync: await synchronizeWrite() });
      }
      if (path.startsWith("/api/kb/attributes/") && method === "DELETE") {
        await store.removeAttribute(database, decodeURIComponent(path.slice("/api/kb/attributes/".length)), loggedIn());
        return Response.json({ success: true, sync: await synchronizeWrite() });
      }
      if (path === "/api/kb/relations/create" && method === "POST") {
        const current = loggedIn();
        const source = cleanKnowledgeId(body.source), target = cleanKnowledgeId(body.target);
        if (!source || !target)
          throw new KnowledgeStoreError("\u7F3A\u5C11\u5173\u7CFB\u8D77\u70B9\u6216\u7EC8\u70B9");
        await store.require(database, target, user);
        const attr = await store.saveAttribute(database, {
          node_id: source,
          property: body.type || "related",
          datatype: "wikibase-item",
          property_name_snapshot: body.label || body.type || "related",
          value: { id: target }
        }, current);
        return Response.json({ id: `${attr.id}:${target}`, source, target, type: attr.key, label: attr.property_name_snapshot, isAttribute: true, sync: await synchronizeWrite() });
      }
      if (path.startsWith("/api/kb/relations/") && method === "DELETE") {
        await store.removeRelation(database, decodeURIComponent(path.slice("/api/kb/relations/".length)), loggedIn());
        return Response.json({ success: true, sync: await synchronizeWrite() });
      }
      if (path === "/api/kb/node/relation-order" && method === "POST") {
        const order = await store.reorder(database, id, body, loggedIn());
        return Response.json({ success: true, relation_order: order, sync: await synchronizeWrite() });
      }
      if (path === "/api/kb/knowledge-access" && method === "GET") {
        const node = await store.require(database, id, user);
        return Response.json({
          id,
          visibility: node.visibility || "public",
          owner: node.owner_user_id ? { id: node.owner_user_id, username: node.creator_username } : null,
          creatorUsername: node.creator_username,
          maintainers: (node.maintainer_ids || []).map((id2) => ({ id: id2 })),
          requests: canUseArangoKnowledge(node, user, "manage") ? Object.values(node.maintenance_requests || {}).filter((request) => request.status === "pending") : [],
          ownRequest: user ? node.maintenance_requests?.[String(user.id)] || null : null,
          canManage: canUseArangoKnowledge(node, user, "manage"),
          canEdit: canUseArangoKnowledge(node, user, "edit"),
          canRequest: Boolean(user?.id && !canUseArangoKnowledge(node, user, "edit"))
        });
      }
      if (["/api/kb/knowledge-maintenance/request", "/api/kb/knowledge-maintenance/review", "/api/kb/knowledge-maintenance/remove"].includes(path) && method === "POST") {
        await store.maintenance(database, id, path.split("/").pop(), body, loggedIn());
        return Response.json({ ok: true, sync: await synchronizeWrite() });
      }
      if (path === "/api/kb/knowledge-sync/status" && method === "GET") {
        if (user?.role !== "admin")
          throw new KnowledgeStoreError("\u9700\u8981\u7BA1\u7406\u5458\u6743\u9650", 403);
        return Response.json({ backend: "arangodb", sqliteBackup: deps.backup?.status(database) || null, elasticsearchConfigured: Boolean(deps.sync), ...deps.sync?.status(database) || { source: "entity", mode: "disabled" } });
      }
      if (path === "/api/kb/knowledge-sync/reindex" && method === "POST") {
        if (loggedIn().role !== "admin")
          throw new KnowledgeStoreError("\u9700\u8981\u7BA1\u7406\u5458\u6743\u9650", 403);
        if (!deps.sync)
          throw new KnowledgeStoreError("\u672A\u914D\u7F6E Elasticsearch", 503);
        return Response.json({ ok: true, synced: await deps.sync.flush(database) });
      }
      if (path === "/api/wiki/page" && method === "GET") {
        const node = await store.require(database, id, user);
        const lang = knowledgeTextLanguage(url.searchParams.get("lang"));
        const texts = knowledgeTexts(node);
        const htmlByLanguage = { zh: await marked.parse(texts.zh || ""), en: await marked.parse(texts.en || "") };
        const md = knowledgeText(node, lang);
        return Response.json({ page: { lang, md, html: htmlByLanguage[lang], texts, html_by_language: htmlByLanguage } });
      }
      if (path === "/api/wiki/page/save" && method === "POST") {
        const lang = knowledgeTextLanguage(body.lang);
        const md = body.md ?? body.content ?? "";
        if (typeof md !== "string")
          throw new KnowledgeStoreError("\u6B63\u6587\u5FC5\u987B\u4E3A\u6587\u672C");
        if (body.baseMd !== undefined && typeof body.baseMd !== "string")
          throw new KnowledgeStoreError("\u6B63\u6587\u7248\u672C\u683C\u5F0F\u65E0\u6548");
        await store.update(database, id, { wiki_md_by_language: { [lang]: md }, ...body.baseMd !== undefined ? { wiki_base: { lang, md: body.baseMd } } : {} }, loggedIn());
        return Response.json({ ok: true, sync: await synchronizeWrite() });
      }
      return Response.json({ error: "\u6B64\u77E5\u8BC6\u63A5\u53E3\u5C1A\u672A\u8FC1\u79FB\u5230 ArangoDB", code: "ENTERPRISE_ROUTE_UNAVAILABLE", path }, { status: 501 });
    } catch (error) {
      if (error?.status === 404 && error?.body?.errorNum === 1228) {
        return Response.json({
          error: "\u5F53\u524D\u5E94\u7528\u5C1A\u672A\u521D\u59CB\u5316 ArangoDB \u77E5\u8BC6\u5E93\uFF0C\u8BF7\u7531\u7CFB\u7EDF\u7BA1\u7406\u5458\u5728\u300C\u5E94\u7528\u8BBE\u7F6E \u2192 \u77E5\u8BC6\u540C\u6B65\u300D\u5BFC\u5165 SQLite \u77E5\u8BC6\u6570\u636E",
          code: "KNOWLEDGE_DATABASE_NOT_INITIALIZED",
          database: deps.getProject(url.searchParams.get("db") || "default")?.name
        }, { status: 409 });
      }
      if (error instanceof KnowledgeStoreError || error instanceof EntityImportError || error instanceof OntologyImportError || error instanceof ClassImportError || error instanceof TypeError || error instanceof RangeError) {
        return Response.json({ error: error.message }, { status: error instanceof KnowledgeStoreError ? error.status : 400 });
      }
      console.error("Enterprise knowledge request failed:", error);
      return Response.json({ error: "ArangoDB \u77E5\u8BC6\u670D\u52A1\u6682\u65F6\u4E0D\u53EF\u7528", code: "KNOWLEDGE_BACKEND_UNAVAILABLE" }, { status: 503 });
    }
  };
}
export {
  enterpriseMediaPath,
  enterpriseKnowledgePath,
  createEnterpriseKnowledgeHandler
};
