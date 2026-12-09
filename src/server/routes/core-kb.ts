import { saveImageAsset } from '../image-assets.ts';
import { fetchWikidataEntity } from '../wikidata-import.ts';
import { randomKnowledge } from '../random-knowledge.ts';
import { definedClassEntityFilterSql, ontologyTypeFilterSql } from '../ontology-filter.ts';
import { db, getProjectByIdentifier } from "../db.ts";
import { normalizeDatatype, normalizeValue, normalizeStatement, valueTypeFor, uiDatatype } from '../../shared/wikidata.ts';
import { normalizeEntityTaxonomy } from '../../shared/entity-taxonomy.ts';
import { getKnowledgeUser, isAdmin } from "../auth-context.ts";
import { mkdirSync, writeFileSync } from "fs";
import { resolve } from "path";
import { relationAttributeResponse, saveRelationOrder } from '../relation-order.ts';
import { canAccessKnowledge, knowledgeContext } from '../knowledge-access.ts';
import { appendVideoCoverPairs } from '../video-cover-pairing.ts';
import { importEntity, EntityImportError, localizeEntityImportMedia, cleanupLocalizedEntityImport } from '../entity-import.ts';
import {
  isArangoSearchEnabled,
  isElasticsearchSearchEnabled,
  searchArangoEntities,
  queryArangoIncomingRelations,
  queryArangoEntity,
  queryArangoGraph,
  queryArangoNodeGraph,
  queryArangoNodeRelations,
  queryArangoNodeAttributes,
  queryArangoEdge,
  searchElasticsearchEntities,
} from "../arangodb.ts";
import {
  formatNode,
  formatAttribute,
  formatEdge,
  normalizeEntryValueList,
  ensureNodeByName,
  canonicalizePropertyKey,
  ensurePropertyRecord,
  ensureAttributeRecord,
  getNextNumericNodeId,
  parseStoredAttributeValues,
  normalizeEntityAttributeValues,
  serializeAttributeValues,
  attributeValuesContainEntityId,
  extractEntityId,
} from "../utils.ts";

const WIKIDATA_CACHE_TTL_MS = 10 * 60 * 1000;
const WIKIDATA_CACHE_MAX_ENTRIES = 50;
const WIKIDATA_SPARQL_ENDPOINT =
  process.env.WIKIDATA_SPARQL_ENDPOINT?.trim() ||
  "https://qlever.dev/api/wikidata";
const WIKIDATA_REQUEST_TIMEOUT_MS = Math.max(
  5_000,
  Number(process.env.WIKIDATA_REQUEST_TIMEOUT_MS || 20_000) || 20_000,
);
const wikidataQueryCache = new Map<
  string,
  { expiresAt: number; responseText: string }
>();
const WIKIDATA_COMMON_PREFIXES: Record<string, string> = {
  wd: "http://www.wikidata.org/entity/",
  wdt: "http://www.wikidata.org/prop/direct/",
  p: "http://www.wikidata.org/prop/",
  ps: "http://www.wikidata.org/prop/statement/",
  pq: "http://www.wikidata.org/prop/qualifier/",
  rdfs: "http://www.w3.org/2000/01/rdf-schema#",
  schema: "http://schema.org/",
  xsd: "http://www.w3.org/2001/XMLSchema#",
};

function addMissingWikidataPrefixes(query: string) {
  const declarations = Object.entries(WIKIDATA_COMMON_PREFIXES)
    .filter(([prefix]) => {
      const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return !new RegExp(`\\bPREFIX\\s+${escaped}\\s*:`, "i").test(query);
    })
    .map(([prefix, iri]) => `PREFIX ${prefix}: <${iri}>`);
  return declarations.length ? `${declarations.join("\n")}\n${query}` : query;
}

type EntityAttributeValue = {
  [key: string]: any;
};

function localizedEntityText(values: any) {
  if (!values || typeof values !== "object") return "";
  const entries = Object.values(values) as any[];
  const preferred = values.zh || values.en || entries[0];
  return String(preferred?.value || "");
}

function elasticsearchEntityNode(document: Record<string, any>) {
  const aliases = Object.values(document.aliases || {})
    .flatMap((values: any) => Array.isArray(values) ? values : [values])
    .map((entry: any) => String(entry?.value || "").trim())
    .filter(Boolean);
  return formatNode({
    ...document,
    id: String(document.sqlite_id || document.id || ""),
    name: localizedEntityText(document.labels),
    description: localizedEntityText(document.descriptions),
    aliases: JSON.stringify(aliases),
    created_at: document.created_at,
    updated_at: document.updated_at,
  });
}

function arangoEntityNode(document: Record<string, any>) {
  const entityId = String(document.sqlite_id || document.id || "").replace(/^entity\//, "");
  return entityId ? elasticsearchEntityNode({ ...document, sqlite_id: entityId }) : null;
}

function withCreatorAvatar(node: Record<string, any> | null) {
  if (!node) return node;
  const creator = node.owner_user_id
    ? db.query("SELECT avatar FROM users WHERE id = ?").get(node.owner_user_id) as any
    : node.creator_username
      ? db.query("SELECT avatar FROM users WHERE username = ?").get(node.creator_username) as any
      : null;
  return { ...node, creator_avatar: String(creator?.avatar || "") };
}

function arangoEntityEdge(edge: Record<string, any>) {
  const source = String(edge.source_id || "").replace(/^entity\//, "");
  const target = String(edge.target_id || "").replace(/^entity\//, "");
  const propertyId = String(edge.property_id || "");
  const propertyName = String(edge.property_name || propertyId || "关联");
  return {
    id: `${edge.sqlite_id || edge._key || edge._id}:${target}`,
    source,
    target,
    type: propertyId,
    property: propertyId,
    property_label_zh: propertyName,
    label: propertyName,
    value: edge.mainsnak?.datavalue?.value,
    mainsnak: edge.mainsnak,
    rank: edge.rank,
    qualifiers: edge.qualifiers || {},
    references: edge.references || [],
    data: JSON.stringify({ isAttribute: true }),
  };
}

export async function handleCoreKbRoutes(
  req: Request,
  url: URL,
  method: string,
) {
  // The discovery UI has a dedicated endpoint; Lite retains its existing search implementation.
  if (url.pathname === '/api/kb/discover/search' && method === 'GET') {
    const legacyUrl = new URL(url);
    legacyUrl.pathname = '/api/kb/entity_search';
    const response = await handleCoreKbRoutes(req, legacyUrl, method);
    if (!response?.ok) return response;
    const data = await response.json();
    const authors = new Map<number, any>();
    for (const node of data.nodes || []) {
      const publisherRow = db.query("SELECT publisher_user_id FROM nodes WHERE id=?").get(node.id || node._id) as any;
      const userId = Number(node.publisher_user_id || publisherRow?.publisher_user_id || node.owner_user_id);
      if (!Number.isSafeInteger(userId) || userId <= 0) continue;
      if (!authors.has(userId)) authors.set(userId, db.query(
        'SELECT id, username, display_name, avatar FROM users WHERE id = ?',
      ).get(userId));
      const user = authors.get(userId);
      if (user) node.publisher = { id: user.id, username: user.username,
        displayName: user.display_name || user.username, avatar: user.avatar || '' };
    }
    return Response.json(data, { status: response.status, headers: response.headers });
  }
  const dbParam = (url.searchParams.get("db") || "").trim();
  const scopedProject =
    dbParam && dbParam !== "app" ? getProjectByIdentifier(dbParam) : null;
  const scopedProjectId = Number(scopedProject?.id || 0) || null;
  const hasProjectScope = scopedProjectId !== null;
  const currentArangoProject = () => {
    const project = scopedProject || (db.query(
      "SELECT id, name FROM projects WHERE is_default=1 ORDER BY id LIMIT 1",
    ).get() as any);
    return project?.name
      ? { id: Number(project.id), name: String(project.name) }
      : null;
  };
  const scopedClause = (alias = "") => {
    const prefix = alias ? `${alias}.` : "";
    return `${prefix}project_id = ?`;
  };
  const applyScope = <T extends any[]>(params: T) =>
    hasProjectScope ? [...params, scopedProjectId] : params;
  const scopedOntologyExists = (id: string) => Boolean(
    hasProjectScope
      ? db.query("SELECT 1 FROM ontologies WHERE id = ? AND project_id = ? LIMIT 1").get(id, scopedProjectId)
      : db.query("SELECT 1 FROM ontologies WHERE id = ? AND project_id IS NULL LIMIT 1").get(id),
  );
  const scopedClassExists = (id: string) => Boolean(
    hasProjectScope
      ? db.query("SELECT 1 FROM classes WHERE id = ? AND project_id = ? LIMIT 1").get(id, scopedProjectId)
      : db.query("SELECT 1 FROM classes WHERE id = ? AND project_id IS NULL LIMIT 1").get(id),
  );
  const validateCanonicalTaxonomy = (
    body: any,
    taxonomy: ReturnType<typeof normalizeEntityTaxonomy>,
  ): Response | null => {
    if (Object.prototype.hasOwnProperty.call(body, "typeId") && taxonomy.typeId && !scopedOntologyExists(taxonomy.typeId)) {
      return Response.json({ error: "typeId 必须来自当前本体树" }, { status: 400 });
    }
    if (Object.prototype.hasOwnProperty.call(body, "categoryIds")) {
      const invalidId = taxonomy.categoryIds.find((id) => !scopedClassExists(id));
      if (invalidId) return Response.json({ error: `分类不存在：${invalidId}` }, { status: 400 });
    }
    return null;
  };
  const entryTaskScopeClause = (alias = "t") => {
    const prefix = alias ? `${alias}.` : "";
    return hasProjectScope
      ? `${prefix}project_id = ?`
      : `${prefix}project_id IS NULL`;
  };
  const appFolder = hasProjectScope ? String(scopedProjectId) : "app";
  const APP_UPLOADS_DIR = resolve(
    import.meta.dir,
    "..",
    "..",
    "..",
    "uploads",
    appFolder,
  );
  const NODE_VIDEO_UPLOADS_DIR = resolve(APP_UPLOADS_DIR, "node-videos");
  mkdirSync(NODE_VIDEO_UPLOADS_DIR, { recursive: true });
  const NODE_IMAGE_UPLOADS_DIR = resolve(APP_UPLOADS_DIR, "node-images");
  mkdirSync(NODE_IMAGE_UPLOADS_DIR, { recursive: true });
  const NODE_PDF_UPLOADS_DIR = resolve(APP_UPLOADS_DIR, "node-pdfs");
  mkdirSync(NODE_PDF_UPLOADS_DIR, { recursive: true });

  const resolveFileExtension = (urlPath: string, contentType: string) => {
    const match = String(urlPath || "")
      .trim()
      .match(/\.([a-z0-9]+)(?:$|\?)/i);
    if (match) return match[1].toLowerCase();
    if (contentType) {
      const lower = contentType.toLowerCase();
      if (lower.includes("jpeg")) return "jpg";
      if (lower.includes("png")) return "png";
      if (lower.includes("gif")) return "gif";
      if (lower.includes("webp")) return "webp";
      if (lower.includes("mp4")) return "mp4";
      if (lower.includes("webm")) return "webm";
      if (lower.includes("ogg")) return "ogg";
      if (lower.includes("quicktime")) return "mov";
    }
    return "";
  };

  const getErrorMessage = (err: unknown) => {
    const message =
      err && typeof err === "object" && "message" in err
        ? String((err as any).message || "")
        : String(err || "");
    const code =
      err && typeof err === "object" && "code" in err
        ? String((err as any).code || "")
        : "";
    return `${message} ${code}`.trim();
  };

  const isRetryableNetworkError = (err: unknown) => {
    const text = getErrorMessage(err).toUpperCase();
    return (
      text.includes("ECONNRESET") ||
      text.includes("ETIMEDOUT") ||
      text.includes("EAI_AGAIN") ||
      text.includes("ENOTFOUND") ||
      text.includes("SOCKET") ||
      text.includes("TIMEOUT") ||
      text.includes("ABORT")
    );
  };

  const sleep = (ms: number) =>
    new Promise((resolve) => setTimeout(resolve, ms));

  const fetchWithRetry = async (targetUrl: string, retries = 2) => {
    let lastError: unknown = null;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15000);
        try {
          const response = await fetch(targetUrl, {
            method: "GET",
            redirect: "follow",
            signal: controller.signal,
            headers: {
              "user-agent":
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
              accept:
                "image/avif,image/webp,image/apng,image/*,*/*;q=0.8,video/*;q=0.9",
            },
          });
          return response;
        } finally {
          clearTimeout(timeout);
        }
      } catch (err) {
        lastError = err;
        if (attempt >= retries || !isRetryableNetworkError(err)) {
          break;
        }
        await sleep(350 * (attempt + 1));
      }
    }
    throw lastError;
  };

  const isDirectMediaLikeUrl = (u: URL) => {
    const path = String(u.pathname || "").toLowerCase();
    if (
      /\.(jpg|jpeg|png|gif|webp|svg|bmp|ico|avif|heif|mp4|webm|ogg|mov|m4v)(?:$|\?)/i.test(
        path,
      )
    ) {
      return true;
    }
    const format = String(u.searchParams.get("format") || "").toLowerCase();
    if (format && /^(jpg|jpeg|png|gif|webp|mp4|webm|mov|m4v)$/.test(format)) {
      return true;
    }
    return false;
  };

  const downloadRemoteFile = async (
    fileUrl: string,
    uploadDir: string,
    allowedExts: string[],
    maxSize: number,
  ) => {
    const parsed = new URL(fileUrl);
    const host = (parsed.hostname || "").toLowerCase();
    if (
      (host === "x.com" || host === "twitter.com" || host.endsWith(".x.com")) &&
      !isDirectMediaLikeUrl(parsed)
    ) {
      throw new Error("不支持从 X 页面链接直接下载媒体，请粘贴图片/视频直链。");
    }

    const resp = await fetchWithRetry(parsed.toString(), 2);
    if (!resp.ok) {
      throw new Error(`下载文件失败：HTTP ${resp.status}`);
    }
    const contentType = (resp.headers.get("content-type") || "").toLowerCase();
    const ext = resolveFileExtension(parsed.pathname, contentType);
    if (!ext || !allowedExts.includes(ext)) {
      throw new Error(`不支持的文件类型：${ext || contentType}`);
    }
    const arrayBuffer = await resp.arrayBuffer();
    if (arrayBuffer.byteLength > maxSize) {
      throw new Error(
        `文件大小超过限制：${Math.round(arrayBuffer.byteLength / 1024 / 1024)}MB`,
      );
    }
    const filename = `${crypto.randomUUID()}.${ext}`;
    const filePath = resolve(uploadDir, filename);
    writeFileSync(filePath, Buffer.from(arrayBuffer));
    const base =
      uploadDir === NODE_VIDEO_UPLOADS_DIR ? "node-videos" : "node-images";
    return `/static/uploads/${appFolder}/${base}/${filename}`;
  };

  const parseDataUrlImage = (dataUrl: string) => {
    const match = String(dataUrl || "")
      .trim()
      .match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.*)$/);
    if (!match) return null;
    return {
      mime: match[1],
      base64: match[2],
    };
  };

  const saveDataUrlImageToLocal = async (dataUrl: string) => {
    const parsed = parseDataUrlImage(dataUrl);
    if (!parsed) return "";
    const extMap: Record<string, string> = {
      "image/jpeg": "jpg",
      "image/jpg": "jpg",
      "image/png": "png",
      "image/gif": "gif",
      "image/webp": "webp",
      "image/svg+xml": "svg",
      "image/bmp": "bmp",
      "image/x-icon": "ico",
      "image/vnd.microsoft.icon": "ico",
      "image/avif": "avif",
      "image/heif": "heif",
    };
    const ext = extMap[parsed.mime] || parsed.mime.split("/")[1] || "";
    if (!ext) {
      throw new Error(`不支持的图片类型：${parsed.mime}`);
    }
    const buffer = Buffer.from(parsed.base64, "base64");
    const maxSize = 20 * 1024 * 1024;
    if (buffer.length > maxSize) {
      throw new Error("图片大小超过限制：20MB");
    }
    const filename = `${crypto.randomUUID()}.${ext}`;
    const filePath = resolve(NODE_IMAGE_UPLOADS_DIR, filename);
    writeFileSync(filePath, buffer);
    return `/static/uploads/${appFolder}/node-images/${filename}`;
  };

  const downloadRemoteMedia = async (
    mediaUrl: string,
    uploadDir: string,
    allowedExts: string[],
    maxSize: number,
  ) => {
    const url = (mediaUrl || "").toString().trim();
    if (!url || !url.toLowerCase().startsWith("http")) {
      return url;
    }
    try {
      return await downloadRemoteFile(url, uploadDir, allowedExts, maxSize);
    } catch (err) {
      console.warn("download media failed", getErrorMessage(err), url);
      return "";
    }
  };

  const normalizeListValue = (value: any): string[] => {
    if (Array.isArray(value)) {
      return value.map((item) => (item || "").toString().trim());
    }
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (!trimmed) return [];
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          return parsed.map((item) => (item || "").toString().trim());
        }
      } catch {}
      return trimmed.split(/[\n,，;；、|]+/).map((item) => item.trim());
    }
    return [];
  };

  const normalizeMediaValues = (
    value: any,
    options: { preserveEmptySlots?: boolean; dedupe?: boolean } = {},
  ): string[] => {
    const preserveEmptySlots = options.preserveEmptySlots === true;
    const dedupe = options.dedupe !== false;
    const merged = [...normalizeListValue(value)].filter(
      (item) => item !== "" || preserveEmptySlots,
    );
    if (!dedupe) return merged;

    const seen = new Set<string>();
    const result: string[] = [];
    for (const item of merged) {
      if (item === "" && preserveEmptySlots) {
        result.push(item);
        continue;
      }
      if (!seen.has(item)) {
        seen.add(item);
        result.push(item);
      }
    }
    return result;
  };

  const mergeMediaValues = (
    existing: any,
    incoming: any,
    options: { preserveEmptySlots?: boolean } = {},
  ): string[] => {
    const preserveEmptySlots = options.preserveEmptySlots === true;
    const existingValues = normalizeMediaValues(existing, {
      preserveEmptySlots,
      dedupe: false,
    });
    const incomingValues = normalizeMediaValues(incoming, {
      preserveEmptySlots,
      dedupe: false,
    });
    if (!preserveEmptySlots) {
      return Array.from(new Set([...existingValues, ...incomingValues]));
    }
    const result = [...existingValues];
    for (const item of incomingValues) {
      if (item === "") continue;
      if (!result.includes(item)) {
        result.push(item);
      }
    }
    return result;
  };

  const prepareImageValues = async (
    values: string[],
    options: { preserveEmptySlots?: boolean } = {},
  ): Promise<string[]> => {
    const result: string[] = [];
    const preserveEmptySlots = options.preserveEmptySlots === true;
    for (const raw of values) {
      const value = String(raw || "").trim();
      if (!value) {
        if (preserveEmptySlots) {
          result.push("");
        }
        continue;
      }
      let resolved = value;
      if (resolved.startsWith("data:image/")) {
        resolved = await saveDataUrlImageToLocal(resolved);
      } else if (resolved.startsWith("http")) {
        resolved = await downloadRemoteMedia(
          resolved,
          NODE_IMAGE_UPLOADS_DIR,
          ["jpg", "jpeg", "png", "gif", "webp", "svg", "mov"],
          20 * 1024 * 1024,
        );
      }
      if (resolved || preserveEmptySlots) {
        result.push(resolved);
      }
    }
    if (options.preserveEmptySlots) return result;
    return Array.from(new Set(result.filter((item) => item !== "")));
  };

  const prepareVideoValues = async (
    values: string[],
    options: { preserveEmptySlots?: boolean } = {},
  ): Promise<string[]> => {
    const result: string[] = [];
    const preserveEmptySlots = options.preserveEmptySlots === true;
    for (const raw of values) {
      const value = String(raw || "").trim();
      if (!value) {
        if (preserveEmptySlots) {
          result.push("");
        }
        continue;
      }
      let resolved = value;
      if (resolved.startsWith("http")) {
        resolved = await downloadRemoteMedia(
          resolved,
          NODE_VIDEO_UPLOADS_DIR,
          ["mp4", "webm", "ogg"],
          500 * 1024 * 1024,
        );
      }
      if (resolved || preserveEmptySlots) {
        result.push(resolved);
      }
    }
    if (options.preserveEmptySlots) return result;
    return Array.from(new Set(result.filter((item) => item !== "")));
  };

  const normalizePdfValue = (value: any) => {
    if (typeof value !== "string") return "";
    return value.trim();
  };

  const savePdfFile = async (file: File) => {
    const ext = file.name.split(".").pop()?.toLowerCase() || "pdf";
    if (ext !== "pdf") {
      throw new Error("Invalid pdf file type");
    }
    const maxSize = 100 * 1024 * 1024;
    if (typeof file.size === "number" && file.size > maxSize) {
      throw new Error("PDF文件过大，请上传不超过100MB的文件");
    }
    const filename = `${crypto.randomUUID()}.${ext}`;
    const filePath = resolve(NODE_PDF_UPLOADS_DIR, filename);
    const arrayBuffer = await file.arrayBuffer();
    writeFileSync(filePath, Buffer.from(arrayBuffer));
    return `/static/uploads/${appFolder}/node-pdfs/${filename}`;
  };

  const entryTaskScopeParams = () => (hasProjectScope ? [scopedProjectId] : []);
  const mapEntryTaskRow = (row: any) => {
    let schema = [];
    let rows = [];
    let lastImportSummary = null;
    try {
      schema = JSON.parse(row?.schema_json || "[]");
    } catch {}
    try {
      rows = JSON.parse(row?.rows_json || "[]");
    } catch {}
    try {
      lastImportSummary = row?.last_import_summary
        ? JSON.parse(row.last_import_summary)
        : null;
    } catch {
      lastImportSummary = null;
    }
    return {
      id: row.id,
      name: row.name || "",
      mode: row.mode || "entity_sheet",
      project_id: row.project_id ?? null,
      schema: Array.isArray(schema) ? schema : [],
      rows: Array.isArray(rows) ? rows : [],
      row_count: Array.isArray(rows) ? rows.length : 0,
      last_imported_at: row.last_imported_at || null,
      last_import_summary: lastImportSummary,
      created_at: row.created_at || null,
      updated_at: row.updated_at || null,
    };
  };

  const parsePropertyTypes = (raw: any): string[] => {
    if (!raw && raw !== "") return [];
    if (Array.isArray(raw)) {
      return raw
        .map((item: any) => (item ?? "").toString().trim())
        .filter(Boolean);
    }
    const text = raw.toString().trim();
    if (!text) return [];
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        return parsed
          .map((item) => (item ?? "").toString().trim())
          .filter(Boolean);
      }
    } catch {}
    return text
      .split(/[\n,，;；、|]+/g)
      .map((item: string) => item.trim())
      .filter(Boolean);
  };

  const syncPropertyTypeForNode = (propertyId: string, nodeId: string) => {
    const pid = (propertyId || "").toString().trim();
    const nid = (nodeId || "")
      .toString()
      .trim()
      .replace(/^entity\//, "");
    if (!pid || !nid) return;
    try {
      const nodeRow = hasProjectScope
        ? (db
            .query(`SELECT type FROM nodes WHERE id = ? AND ${scopedClause()}`)
            .get(nid, scopedProjectId) as any)
        : (db.query("SELECT type FROM nodes WHERE id = ?").get(nid) as any);
      const typeName = (nodeRow?.type || "").toString().trim();
      if (!typeName) return;

      const propRow = hasProjectScope
        ? (db
            .query(
              "SELECT types FROM properties WHERE id = ? AND project_id = ? LIMIT 1",
            )
            .get(pid, scopedProjectId) as any)
        : (db
            .query(
              "SELECT types FROM properties WHERE id = ? AND project_id IS NULL LIMIT 1",
            )
            .get(pid) as any);
      if (!propRow) return;

      const merged = Array.from(
        new Set([...parsePropertyTypes(propRow.types), typeName]),
      );
      if (hasProjectScope) {
        db.run(
          "UPDATE properties SET types = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND project_id = ?",
          [JSON.stringify(merged), pid, scopedProjectId],
        );
      } else {
        db.run(
          "UPDATE properties SET types = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND project_id IS NULL",
          [JSON.stringify(merged), pid],
        );
      }
    } catch (err) {
      console.warn("syncPropertyTypeForNode failed", err);
    }
  };

  const syncAllPropertyTypesForNode = (nodeId: string) => {
    const nid = (nodeId || "")
      .toString()
      .trim()
      .replace(/^entity\//, "");
    if (!nid) return;
    try {
      const rows = db
        .query("SELECT DISTINCT key FROM attributes WHERE node_id = ?")
        .all(nid) as any[];
      for (const row of rows) {
        const key = (row?.key || "").toString().trim();
        if (!key) continue;
        syncPropertyTypeForNode(key, nid);
      }
    } catch (err) {
      console.warn("syncAllPropertyTypesForNode failed", err);
    }
  };

  // Collect all commonsMedia / image-key attribute values for a node and write
  // them back into nodes.images (deduplicated, no data: URLs).
  const syncAttrImagesToNode = (rawNodeId: string) => {
    const nid = (rawNodeId || "")
      .toString()
      .trim()
      .replace(/^entity\//, "");
    if (!nid) return;
    try {
      const isImageUrl = (v: string) =>
        /\.(jpe?g|png|gif|webp|avif|bmp|svg|heic|mov)(\?.*)?$/i.test(v) ||
        /\/node-images\//i.test(v) ||
        /\/static\/uploads\//i.test(v) ||
        /^https?:\/\//i.test(v);

      // Query with both id formats since attributes may be stored with or without entity/ prefix
      const attrs = db
        .query(
          `SELECT value, datatype, key FROM attributes WHERE node_id = ? OR node_id = ?`,
        )
        .all(nid, `entity/${nid}`) as any[];

      const collected = new Set<string>();
      for (const attr of attrs) {
        const isMedia = attr.datatype === "commonsMedia";
        const isImgKey =
          typeof attr.key === "string" &&
          (attr.key.toLowerCase() === "image" ||
            attr.key.toLowerCase().includes("image"));
        if (!isMedia && !isImgKey) continue;
        const raw = String(attr.value || "").trim();
        if (!raw) continue;
        const tryParsed = () => {
          if (raw.startsWith("[")) {
            try {
              const arr = JSON.parse(raw);
              if (Array.isArray(arr))
                return arr
                  .map((x: any) => String(x || "").trim())
                  .filter(Boolean);
            } catch {}
          }
          if (raw.startsWith('"')) {
            try {
              return [JSON.parse(raw) as string];
            } catch {}
          }
          return [raw];
        };
        for (const v of tryParsed()) {
          if (!v.startsWith("data:") && isImageUrl(v)) collected.add(v);
        }
      }

      // Preserve existing nodes.images that are not data: URLs
      const nodeRow = db
        .query("SELECT images FROM nodes WHERE id = ?")
        .get(nid) as any;
      if (nodeRow) {
        let existing: string[] = [];
        try {
          const parsed = JSON.parse(nodeRow.images || "[]");
          existing = Array.isArray(parsed)
            ? parsed.map((v: any) => String(v || "").trim()).filter(Boolean)
            : [];
        } catch {}
        for (const v of existing) {
          if (v && !v.startsWith("data:")) collected.add(v);
        }
      }

      const merged = JSON.stringify(Array.from(collected));
      db.run(
        "UPDATE nodes SET images = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [merged, nid],
      );
    } catch (err) {
      console.warn("syncAttrImagesToNode failed", err);
    }
  };

  const ensureClassRecord = (className: string): string | null => {
    const normalized = (className || "").toString().trim();
    if (!normalized) return null;
    try {
      const existing = hasProjectScope
        ? (db
            .query(
              `SELECT id
               FROM classes
               WHERE (id = ? OR lower(name) = lower(?))
                 AND project_id = ?
               LIMIT 1`,
            )
            .get(normalized, normalized, scopedProjectId) as any)
        : (db
            .query(
              "SELECT id FROM classes WHERE (id = ? OR lower(name) = lower(?)) AND project_id IS NULL LIMIT 1",
            )
            .get(normalized, normalized) as any);
      if (existing?.id) return String(existing.id);

      const id = `class/${crypto.randomUUID()}`;
      const sortRow = hasProjectScope
        ? (db
            .query(
              "SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM classes WHERE project_id = ?",
            )
            .get(scopedProjectId) as any)
        : (db
            .query(
              "SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM classes WHERE project_id IS NULL",
            )
            .get() as any);
      db.run(
        "INSERT INTO classes (id, name, description, parent_id, project_id, sort_order) VALUES (?, ?, '', NULL, ?, ?)",
        [
          id,
          normalized,
          hasProjectScope ? scopedProjectId : null,
          Number(sortRow?.max_order || 0) + 1,
        ],
      );
      return id;
    } catch (err) {
      console.warn("ensureClassRecord failed", err);
      try {
        const fallback = hasProjectScope
          ? (db
              .query(
                "SELECT id FROM classes WHERE lower(name) = lower(?) AND project_id = ? LIMIT 1",
              )
              .get(normalized, scopedProjectId) as any)
          : (db
              .query(
                "SELECT id FROM classes WHERE lower(name) = lower(?) AND project_id IS NULL LIMIT 1",
              )
              .get(normalized) as any);
        return fallback?.id ? String(fallback.id) : null;
      } catch {
        return null;
      }
    }
  };

  const assignNodeClass = (nodeId: string, classId: string) => {
    const nid = (nodeId || "")
      .toString()
      .trim()
      .replace(/^entity\//, "");
    const cid = (classId || "").toString().trim();
    if (!nid || !cid) return;
    try {
      db.run(
        "INSERT OR IGNORE INTO entity_classes (entity_id, class_id) VALUES (?, ?)",
        [nid, cid],
      );
    } catch (err) {
      console.warn("assignNodeClass failed", err);
    }
  };

  const ensureOntologyRecord = (ontologyName: string): string | null => {
    const normalized = (ontologyName || "").toString().trim();
    if (!normalized) return null;
    try {
      const existing = hasProjectScope
        ? (db
            .query(
              `SELECT id
               FROM ontologies
               WHERE (id = ? OR lower(name) = lower(?))
                 AND project_id = ?
               LIMIT 1`,
            )
            .get(normalized, normalized, scopedProjectId) as any)
        : (db
            .query(
              "SELECT id FROM ontologies WHERE (id = ? OR lower(name) = lower(?)) AND project_id IS NULL LIMIT 1",
            )
            .get(normalized, normalized) as any);
      if (existing?.id) return String(existing.id);

      const id = `ontology/${crypto.randomUUID()}`;
      const sortRow = hasProjectScope
        ? (db
            .query(
              "SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM ontologies WHERE project_id = ?",
            )
            .get(scopedProjectId) as any)
        : (db
            .query(
              "SELECT COALESCE(MAX(sort_order), 0) AS max_order FROM ontologies WHERE project_id IS NULL",
            )
            .get() as any);
      db.run(
        "INSERT INTO ontologies (id, name, description, parent_id, project_id, sort_order) VALUES (?, ?, '', NULL, ?, ?)",
        [
          id,
          normalized,
          hasProjectScope ? scopedProjectId : null,
          Number(sortRow?.max_order || 0) + 1,
        ],
      );
      return id;
    } catch (err) {
      console.warn("ensureOntologyRecord failed", err);
      try {
        const fallback = hasProjectScope
          ? (db
              .query(
                "SELECT id FROM ontologies WHERE lower(name) = lower(?) AND project_id = ? LIMIT 1",
              )
              .get(normalized, scopedProjectId) as any)
          : (db
              .query(
                "SELECT id FROM ontologies WHERE lower(name) = lower(?) AND project_id IS NULL LIMIT 1",
              )
              .get(normalized) as any);
        return fallback?.id ? String(fallback.id) : null;
      } catch {
        return null;
      }
    }
  };

  const linkOntologyProperty = (ontologyId: string, propertyId: string) => {
    const oid = (ontologyId || "").toString().trim();
    const pid = (propertyId || "").toString().trim();
    if (!oid || !pid) return;
    try {
      db.run(
        "INSERT OR IGNORE INTO ontology_properties (ontology_id, property_id) VALUES (?, ?)",
        [oid, pid],
      );
    } catch (err) {
      console.warn("linkOntologyProperty failed", err);
    }
  };

  const syncNodeTypeLabel = (
    nodeId: string,
    typeName: string,
    options: { forceOverwrite?: boolean } = {},
  ) => {
    const nid = (nodeId || "")
      .toString()
      .trim()
      .replace(/^entity\//, "");
    const normalizedType = (typeName || "").toString().trim();
    if (!nid || !normalizedType) return;
    try {
      const node = hasProjectScope
        ? (db
            .query(
              `SELECT id, type FROM nodes WHERE id = ? AND ${scopedClause()}`,
            )
            .get(nid, scopedProjectId) as any)
        : (db.query("SELECT id, type FROM nodes WHERE id = ?").get(nid) as any);
      if (!node?.id) return;
      const ontologyId = ensureOntologyRecord(normalizedType);
      const typeToSave = ontologyId || normalizedType;
      const currentType = (node.type || "").toString().trim();
      const hasType = currentType && currentType.toLowerCase() !== "entity";
      if (hasType && !options.forceOverwrite) return;
      if (currentType === typeToSave) return;
      db.run(
        "UPDATE nodes SET type = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [typeToSave, nid],
      );
    } catch (err) {
      console.warn("syncNodeTypeLabel failed", err);
    }
  };

  const syncRelationPropertyModel = (
    propertyId: string,
    headTypeName: string,
    tailTypeName: string,
  ) => {
    const pid = (propertyId || "").toString().trim();
    const sourceType = (headTypeName || "").toString().trim();
    const targetType = (tailTypeName || "").toString().trim();
    if (!pid) return;
    try {
      const prop = hasProjectScope
        ? (db
            .query(
              "SELECT id, types, description FROM properties WHERE id = ? AND project_id = ? LIMIT 1",
            )
            .get(pid, scopedProjectId) as any)
        : (db
            .query(
              "SELECT id, types, description FROM properties WHERE id = ? AND project_id IS NULL LIMIT 1",
            )
            .get(pid) as any);
      if (!prop?.id) return;

      const mergedTypes = Array.from(
        new Set([
          ...parsePropertyTypes(prop.types),
          ...(sourceType ? [sourceType] : []),
          ...(targetType ? [targetType] : []),
        ]),
      );

      const descParts = new Set(
        String(prop.description || "")
          .split(/\n+/)
          .map((item) => item.trim())
          .filter(Boolean),
      );
      if (targetType) {
        descParts.add(`目标类型: ${targetType}`);
      }

      if (hasProjectScope) {
        db.run(
          "UPDATE properties SET datatype = ?, valuetype = ?, types = ?, description = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND project_id = ?",
          [
            "wikibase-item",
            "wikibase-entityid",
            JSON.stringify(mergedTypes),
            Array.from(descParts).join("\n"),
            pid,
            scopedProjectId,
          ],
        );
      } else {
        db.run(
          "UPDATE properties SET datatype = ?, valuetype = ?, types = ?, description = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND project_id IS NULL",
          [
            "wikibase-item",
            "wikibase-entityid",
            JSON.stringify(mergedTypes),
            Array.from(descParts).join("\n"),
            pid,
          ],
        );
      }
    } catch (err) {
      console.warn("syncRelationPropertyModel failed", err);
    }
  };

  const ensureRelationSchema = (
    headNodeId: string,
    headTypeName: string,
    propertyId: string,
    tailNodeId: string,
    tailTypeName: string,
  ) => {
    const sourceType = (headTypeName || "").toString().trim();
    const targetType = (tailTypeName || "").toString().trim();
    let headOntologyId: string | null = null;
    let tailOntologyId: string | null = null;
    if (sourceType) {
      const headClassId = ensureClassRecord(sourceType);
      headOntologyId = ensureOntologyRecord(sourceType);
      if (headClassId) {
        assignNodeClass(headNodeId, headClassId);
        try {
          db.run(
            "INSERT OR IGNORE INTO class_properties (class_id, property_id) VALUES (?, ?)",
            [headClassId, propertyId],
          );
        } catch (err) {
          console.warn("link class property failed", err);
        }
      }
      syncNodeTypeLabel(headNodeId, sourceType, { forceOverwrite: true });
    }
    if (targetType) {
      const tailClassId = ensureClassRecord(targetType);
      tailOntologyId = ensureOntologyRecord(targetType);
      if (tailClassId) {
        assignNodeClass(tailNodeId, tailClassId);
      }
      syncNodeTypeLabel(tailNodeId, targetType, { forceOverwrite: false });
    }
    if (headOntologyId) {
      linkOntologyProperty(headOntologyId, propertyId);
    }
    if (tailOntologyId) {
      linkOntologyProperty(tailOntologyId, propertyId);
    }
    syncRelationPropertyModel(propertyId, sourceType, targetType);
  };

  const MENTION_LABEL_REGEX =
    /[@＠]\s*([^\s#@＠，,。.!！？；;：:）\[\]\}>》」』】]+)/g;
  const MENTION_BRACKET_REGEX = /[@＠]\s*\[([^\]]+)\](?:\[([^\]]+)\])?/g;

  const normalizeNodeId = (value: any) =>
    String(value || "")
      .trim()
      .replace(/^entity\//, "");

  const parseMentionsFromNodeData = (rawData: any): Record<string, string> => {
    try {
      const parsed =
        typeof rawData === "string" && rawData.trim()
          ? JSON.parse(rawData)
          : rawData && typeof rawData === "object"
            ? rawData
            : {};
      const mentionSource =
        parsed && typeof parsed.mentions === "object" ? parsed.mentions : {};
      const result: Record<string, string> = {};
      Object.entries(mentionSource || {}).forEach(([labelRaw, idRaw]) => {
        const label = String(labelRaw || "").trim();
        const id = normalizeNodeId(idRaw);
        if (!label || !id) return;
        result[label] = id;
      });
      return result;
    } catch {
      return {};
    }
  };

  const extractMentionLabels = (text: string): string[] => {
    const source = String(text || "").replace(/＠/g, "@");
    if (!source) return [];
    const labels: string[] = [];
    const seen = new Set<string>();
    const pushLabel = (raw: string) => {
      const label = String(raw || "").trim();
      if (!label || seen.has(label)) return;
      seen.add(label);
      labels.push(label);
    };

    // 1) 先识别 @[实体][属性] 语法
    const bracketRegex = new RegExp(MENTION_BRACKET_REGEX);
    let bracketMatch: RegExpExecArray | null = null;
    while ((bracketMatch = bracketRegex.exec(source)) !== null) {
      pushLabel(String(bracketMatch[1] || ""));
    }

    // 2) 再做逐字符扫描，兜底各种 @写法（包含 @张三 / @ 张三）
    const stopChars = new Set([
      " ",
      "\n",
      "\r",
      "\t",
      "#",
      "@",
      ",",
      "，",
      ".",
      "。",
      "!",
      "！",
      "?",
      "？",
      ";",
      "；",
      ":",
      "：",
      ")",
      "）",
      "[",
      "]",
      "}",
      ">",
      "》",
      "」",
      "』",
      "】",
    ]);
    for (let i = 0; i < source.length; i += 1) {
      if (source[i] !== "@") continue;
      let j = i + 1;
      while (j < source.length && /\s/.test(source[j])) j += 1;
      if (j >= source.length) continue;
      if (source[j] === "[") {
        // bracket 语法已由正则处理，这里跳过
        continue;
      }
      let k = j;
      while (k < source.length && !stopChars.has(source[k])) k += 1;
      if (k > j) pushLabel(source.slice(j, k));
    }
    return labels;
  };

  const getNodeById = (id: string) => {
    const nid = normalizeNodeId(id);
    if (!nid) return null;
    return hasProjectScope
      ? (db
          .query(
            `SELECT id, name, type, aliases, data FROM nodes WHERE id = ? AND ${scopedClause()}`,
          )
          .get(nid, scopedProjectId) as any)
      : (db
          .query("SELECT id, name, type, aliases, data FROM nodes WHERE id = ?")
          .get(nid) as any);
  };

  const findNodeByMentionLabel = (labelRaw: string) => {
    const label = String(labelRaw || "").trim();
    if (!label) return null;
    const candidates = hasProjectScope
      ? (db
          .query(
            `SELECT id, name, type, aliases, data FROM nodes WHERE ${scopedClause()} AND (lower(name) = lower(?) OR aliases LIKE ?)`,
          )
          .all(scopedProjectId, label, `%${label}%`) as any[])
      : (db
          .query(
            "SELECT id, name, type, aliases, data FROM nodes WHERE lower(name) = lower(?) OR aliases LIKE ?",
          )
          .all(label, `%${label}%`) as any[]);
    for (const row of candidates) {
      const name = String(row?.name || "").trim();
      if (name && name.toLowerCase() === label.toLowerCase()) return row;
      try {
        const aliases = JSON.parse(row?.aliases || "[]");
        if (!Array.isArray(aliases)) continue;
        const hit = aliases.some(
          (item: any) =>
            String(item || "")
              .trim()
              .toLowerCase() === label.toLowerCase(),
        );
        if (hit) return row;
      } catch {}
    }
    return null;
  };

  const resolveOntologyByType = (typeRaw: string) => {
    const text = String(typeRaw || "").trim();
    if (!text) return { ontologyId: "", ontologyName: "" };
    const byId = hasProjectScope
      ? (db
          .query(
            `SELECT id, name FROM ontologies WHERE id = ? AND ${scopedClause()} LIMIT 1`,
          )
          .get(text, scopedProjectId) as any)
      : (db
          .query(
            "SELECT id, name FROM ontologies WHERE id = ? AND project_id IS NULL LIMIT 1",
          )
          .get(text) as any);
    if (byId?.id) {
      return {
        ontologyId: String(byId.id || "").trim(),
        ontologyName: String(byId.name || text).trim(),
      };
    }
    const byName = hasProjectScope
      ? (db
          .query(
            `SELECT id, name FROM ontologies WHERE lower(name) = lower(?) AND ${scopedClause()} LIMIT 1`,
          )
          .get(text, scopedProjectId) as any)
      : (db
          .query(
            "SELECT id, name FROM ontologies WHERE lower(name) = lower(?) AND project_id IS NULL LIMIT 1",
          )
          .get(text) as any);
    if (byName?.id) {
      return {
        ontologyId: String(byName.id || "").trim(),
        ontologyName: String(byName.name || text).trim(),
      };
    }
    return { ontologyId: "", ontologyName: text };
  };

  const pickRelationPropertyByTypes = (
    headTypeRaw: string,
    tailTypeRaw: string,
  ) => {
    const headType = resolveOntologyByType(headTypeRaw || "");
    const tailType = resolveOntologyByType(tailTypeRaw || "");
    const pidScope = hasProjectScope
      ? "p.project_id = ?"
      : "p.project_id IS NULL";
    const headTypeName = String(headType.ontologyName || "").trim();
    const tailTypeName = String(tailType.ontologyName || "").trim();
    const headTypeKey = headTypeName.toLowerCase();
    const tailTypeKey = tailTypeName.toLowerCase();

    // 1) 优先从已有属性中匹配“头类型 + 尾类型”组合（properties.types）
    try {
      const rows = hasProjectScope
        ? (db
            .query(
              `SELECT p.id, p.name, p.datatype, p.valuetype, p.types
               FROM properties p
               WHERE ${pidScope}`,
            )
            .all(scopedProjectId) as any[])
        : (db
            .query(
              `SELECT p.id, p.name, p.datatype, p.valuetype, p.types
               FROM properties p
               WHERE ${pidScope}`,
            )
            .all() as any[]);

      const candidates = rows
        .map((row) => {
          const typeKeys = parsePropertyTypes(row?.types)
            .map((item) =>
              String(item || "")
                .trim()
                .toLowerCase(),
            )
            .filter(Boolean);
          const hasHead = headTypeKey ? typeKeys.includes(headTypeKey) : false;
          const hasTail = tailTypeKey ? typeKeys.includes(tailTypeKey) : false;
          const isRelationType =
            String(row?.datatype || "").toLowerCase() === "wikibase-entityid" ||
            String(row?.valuetype || "").toLowerCase() === "wikibase-entityid";
          let score = 0;
          if (hasHead && hasTail && headTypeKey && tailTypeKey) score += 100;
          if (hasHead && headTypeKey) score += 20;
          if (hasTail && tailTypeKey) score += 20;
          if (isRelationType) score += 10;
          return { row, score, hasHead, hasTail, isRelationType };
        })
        .filter((item) => item.score > 0)
        .sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          const aName = String(a.row?.name || a.row?.id || "");
          const bName = String(b.row?.name || b.row?.id || "");
          return aName.localeCompare(bName);
        });

      const best = candidates[0];
      if (best?.row?.id) {
        return {
          propertyId: String(best.row.id || "").trim(),
          propertyName: String(
            best.row.name || best.row.id || "related",
          ).trim(),
          headTypeName,
          tailTypeName,
        };
      }
    } catch (err) {
      console.warn("pickRelationPropertyByTypes(types match) failed", err);
    }

    if (headType.ontologyId && tailType.ontologyId) {
      const intersection = hasProjectScope
        ? (db
            .query(
              `SELECT p.id, p.name, p.datatype, p.valuetype
               FROM properties p
               INNER JOIN ontology_properties oph ON oph.property_id = p.id AND oph.ontology_id = ?
               INNER JOIN ontology_properties opt ON opt.property_id = p.id AND opt.ontology_id = ?
               WHERE ${pidScope}
               ORDER BY CASE WHEN lower(COALESCE(p.datatype, '')) = 'wikibase-entityid' THEN 0 ELSE 1 END,
                        CASE WHEN lower(COALESCE(p.valuetype, '')) = 'wikibase-entityid' THEN 0 ELSE 1 END,
                        p.name, p.id
               LIMIT 1`,
            )
            .get(
              headType.ontologyId,
              tailType.ontologyId,
              scopedProjectId,
            ) as any)
        : (db
            .query(
              `SELECT p.id, p.name, p.datatype, p.valuetype
               FROM properties p
               INNER JOIN ontology_properties oph ON oph.property_id = p.id AND oph.ontology_id = ?
               INNER JOIN ontology_properties opt ON opt.property_id = p.id AND opt.ontology_id = ?
               WHERE ${pidScope}
               ORDER BY CASE WHEN lower(COALESCE(p.datatype, '')) = 'wikibase-entityid' THEN 0 ELSE 1 END,
                        CASE WHEN lower(COALESCE(p.valuetype, '')) = 'wikibase-entityid' THEN 0 ELSE 1 END,
                        p.name, p.id
               LIMIT 1`,
            )
            .get(headType.ontologyId, tailType.ontologyId) as any);
      if (intersection?.id) {
        return {
          propertyId: String(intersection.id || "").trim(),
          propertyName: String(
            intersection.name || intersection.id || "related",
          ).trim(),
          headTypeName,
          tailTypeName,
        };
      }
    }

    if (headType.ontologyId) {
      const fallbackByHead = hasProjectScope
        ? (db
            .query(
              `SELECT p.id, p.name, p.datatype, p.valuetype
               FROM properties p
               INNER JOIN ontology_properties op ON op.property_id = p.id AND op.ontology_id = ?
               WHERE ${pidScope}
               ORDER BY CASE WHEN lower(COALESCE(p.datatype, '')) = 'wikibase-entityid' THEN 0 ELSE 1 END,
                        CASE WHEN lower(COALESCE(p.valuetype, '')) = 'wikibase-entityid' THEN 0 ELSE 1 END,
                        p.name, p.id
               LIMIT 1`,
            )
            .get(headType.ontologyId, scopedProjectId) as any)
        : (db
            .query(
              `SELECT p.id, p.name, p.datatype, p.valuetype
               FROM properties p
               INNER JOIN ontology_properties op ON op.property_id = p.id AND op.ontology_id = ?
               WHERE ${pidScope}
               ORDER BY CASE WHEN lower(COALESCE(p.datatype, '')) = 'wikibase-entityid' THEN 0 ELSE 1 END,
                        CASE WHEN lower(COALESCE(p.valuetype, '')) = 'wikibase-entityid' THEN 0 ELSE 1 END,
                        p.name, p.id
               LIMIT 1`,
            )
            .get(headType.ontologyId) as any);
      if (fallbackByHead?.id) {
        return {
          propertyId: String(fallbackByHead.id || "").trim(),
          propertyName: String(
            fallbackByHead.name || fallbackByHead.id || "related",
          ).trim(),
          headTypeName,
          tailTypeName,
        };
      }
    }

    return {
      propertyId: "",
      propertyName: "",
      headTypeName,
      tailTypeName,
    };
  };

  const resolveExistingRelationProperty = (
    typeRaw: string,
    labelRaw: string,
  ): { id: string; name: string } | null => {
    const typeId = String(typeRaw || "").trim();
    const label = String(labelRaw || "").trim();
    const names = Array.from(
      new Set([typeId, label].map((item) => item.trim()).filter(Boolean)),
    );
    if (!typeId && !names.length) return null;
    try {
      if (typeId) {
        const byId = hasProjectScope
          ? (db
              .query(
                `SELECT id, name FROM properties WHERE id = ? AND project_id = ? LIMIT 1`,
              )
              .get(typeId, scopedProjectId) as any)
          : (db
              .query(
                "SELECT id, name FROM properties WHERE id = ? AND project_id IS NULL LIMIT 1",
              )
              .get(typeId) as any);
        if (byId?.id) {
          return {
            id: String(byId.id || "").trim(),
            name: String(byId.name || byId.id || "").trim(),
          };
        }
      }

      if (names.length) {
        const placeholders = names.map(() => "?").join(",");
        const byName = hasProjectScope
          ? (db
              .query(
                `SELECT id, name FROM properties WHERE project_id = ? AND lower(name) IN (${placeholders}) ORDER BY name, id LIMIT 1`,
              )
              .get(
                scopedProjectId,
                ...names.map((item) => item.toLowerCase()),
              ) as any)
          : (db
              .query(
                `SELECT id, name FROM properties WHERE project_id IS NULL AND lower(name) IN (${placeholders}) ORDER BY name, id LIMIT 1`,
              )
              .get(...names.map((item) => item.toLowerCase())) as any);
        if (byName?.id) {
          return {
            id: String(byName.id || "").trim(),
            name: String(byName.name || byName.id || "").trim(),
          };
        }
      }
    } catch (err) {
      console.warn("resolveExistingRelationProperty failed", err);
    }
    return null;
  };

  const normalizeMentionLabel = (value: any) =>
    String(value || "")
      .trim()
      .replace(/^[@＠]+/, "")
      .trim();

  const parseAliasValues = (raw: any): string[] => {
    if (Array.isArray(raw)) {
      return raw.map((item) => normalizeMentionLabel(item)).filter(Boolean);
    }
    const text = String(raw || "").trim();
    if (!text) return [];
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        return parsed
          .map((item) => normalizeMentionLabel(item))
          .filter(Boolean);
      }
    } catch {}
    return text
      .split(/[\n,，;；、|\s]+/g)
      .map((item) => normalizeMentionLabel(item))
      .filter(Boolean);
  };

  const autoCreateRelationsFromMentions = (
    headNodeIdRaw: string,
    mentionTextRaw: string,
    mentionMapRaw: Record<string, any> = {},
    extraMentionLabels: string[] = [],
  ) => {
    const summary = {
      detectedLabels: 0,
      createdNodes: 0,
      linkedRelations: 0,
    };
    const headNodeId = normalizeNodeId(headNodeIdRaw);
    const mentionText = String(mentionTextRaw || "").trim();
    if (!headNodeId) return summary;

    const labels = Array.from(
      new Set(
        [
          ...extractMentionLabels(mentionText).map((item) =>
            normalizeMentionLabel(item),
          ),
          ...Object.keys(mentionMapRaw || {}).map((item) =>
            normalizeMentionLabel(item),
          ),
          ...extraMentionLabels.map((item) => normalizeMentionLabel(item)),
        ].filter(Boolean),
      ),
    );
    summary.detectedLabels = labels.length;
    if (!labels.length) return summary;

    const mentionMap: Record<string, string> = {};
    const mentionRelationHints: Record<
      string,
      { propertyId: string; propertyName: string }
    > = {};
    const resolvedMentionMap: Record<string, any> = {};
    Object.entries(mentionMapRaw || {}).forEach(([labelRaw, idRaw]) => {
      const label = String(labelRaw || "").trim();
      let id = "";
      let propertyId = "";
      let propertyName = "";
      if (idRaw && typeof idRaw === "object") {
        const obj = idRaw as any;
        id = normalizeNodeId(obj.id || obj.entityId || obj.entity_id || "");
        propertyId = String(
          obj.propertyId || obj.property_id || obj.relationPropertyId || "",
        ).trim();
        propertyName = String(
          obj.propertyName ||
            obj.property_name ||
            obj.relationPropertyName ||
            "",
        ).trim();
      } else {
        id = normalizeNodeId(idRaw);
      }
      if (!label || !id) return;
      mentionMap[label] = id;
      if (propertyId) {
        mentionRelationHints[label] = { propertyId, propertyName };
        resolvedMentionMap[label] = {
          id,
          propertyId,
          propertyName,
        };
      } else {
        resolvedMentionMap[label] = id;
      }
    });

    const currentNode = getNodeById(headNodeId);
    const currentTypeRaw = String(currentNode?.type || "").trim();
    const currentNodeLabel = String(
      currentNode?.name || headNodeId || "",
    ).trim();

    labels.forEach((label) => {
      const mappedId = normalizeNodeId(mentionMap[label]);
      let targetNode = mappedId
        ? getNodeById(mappedId)
        : findNodeByMentionLabel(label);
      if (!targetNode) {
        const ensured = ensureNodeByName(
          label,
          hasProjectScope ? { projectId: scopedProjectId } : {},
        );
        targetNode = ensured?.node || null;
        if (ensured?.created) summary.createdNodes += 1;
      }
      const mentionNodeId = normalizeNodeId(targetNode?.id || "");
      if (!mentionNodeId || mentionNodeId === headNodeId) return;
      mentionMap[label] = mentionNodeId;

      const mentionTypeRaw = String(targetNode?.type || "").trim();
      const explicitHint = mentionRelationHints[label];
      const explicitProperty = explicitHint?.propertyId
        ? resolveExistingRelationProperty(
            explicitHint.propertyId,
            explicitHint.propertyName,
          )
        : null;
      // 关系方向：@实体(头) -> 当前实体(尾)
      const picked = pickRelationPropertyByTypes(
        mentionTypeRaw,
        currentTypeRaw,
      );
      let propertyId = String(
        explicitProperty?.id || picked.propertyId || "",
      ).trim();
      let propertyName = String(
        explicitProperty?.name ||
          explicitHint?.propertyName ||
          picked.propertyName ||
          "",
      ).trim();
      if (!propertyId) {
        const fallbackLabel =
          picked.headTypeName && picked.tailTypeName
            ? `${picked.headTypeName}关联${picked.tailTypeName}`
            : picked.headTypeName
              ? `${picked.headTypeName}关联实体`
              : picked.tailTypeName
                ? `实体关联${picked.tailTypeName}`
                : "related";
        const fallbackKey =
          canonicalizePropertyKey(fallbackLabel) ||
          `rel_${normalizeNodeId(mentionNodeId)}_${normalizeNodeId(headNodeId)}`;
        const ensured = ensurePropertyRecord(
          fallbackKey,
          fallbackLabel,
          undefined,
          hasProjectScope ? { projectId: scopedProjectId } : {},
        );
        propertyId = String(ensured?.id || fallbackKey || "related").trim();
        propertyName = String(
          ensured?.name || fallbackLabel || propertyId,
        ).trim();
      }

      if (propertyId) {
        resolvedMentionMap[label] = {
          id: mentionNodeId,
          propertyId,
          propertyName,
        };
      } else {
        resolvedMentionMap[label] = mentionNodeId;
      }

      const entityValue: EntityAttributeValue = {
        "entity-type": "item",
        id: headNodeId,
        label: currentNodeLabel,
        label_zh: currentNodeLabel,
      };
      ensureAttributeRecord(mentionNodeId, propertyId, [entityValue], {
        datatype: "wikibase-entityid",
      });
      summary.linkedRelations += 1;
      ensureRelationSchema(
        mentionNodeId,
        picked.headTypeName,
        propertyId,
        headNodeId,
        picked.tailTypeName,
      );
      syncPropertyTypeForNode(propertyId, mentionNodeId);

      // keep property label snapshot fresh for newly auto-linked relation
      try {
        db.run(
          "UPDATE attributes SET property_name_snapshot = ? WHERE node_id = ? AND key = ?",
          [propertyName, mentionNodeId, propertyId],
        );
      } catch {}
    });

    // Persist resolved mention ids/hints back to node data so future edits can reuse stable mappings.
    try {
      const headNodeLatest = getNodeById(headNodeId);
      const rawData = headNodeLatest?.data;
      const dataObj =
        rawData && typeof rawData === "string"
          ? JSON.parse(rawData || "{}")
          : rawData && typeof rawData === "object"
            ? { ...rawData }
            : {};
      const existingMentions =
        dataObj && typeof dataObj.mentions === "object" && dataObj.mentions
          ? { ...dataObj.mentions }
          : {};
      const mergedMentions = { ...existingMentions, ...resolvedMentionMap };
      const nextData = JSON.stringify({ ...dataObj, mentions: mergedMentions });
      if (hasProjectScope) {
        db.run(
          `UPDATE nodes SET data = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND ${scopedClause()}`,
          [nextData, headNodeId, scopedProjectId],
        );
      } else {
        db.run(
          "UPDATE nodes SET data = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
          [nextData, headNodeId],
        );
      }
    } catch (err) {
      console.warn("persist resolved mentions failed", err);
    }
    return summary;
  };

  if (url.pathname === "/api/kb/entry/tasks" && method === "GET") {
    try {
      const rows = db
        .query(
          `SELECT *
           FROM entry_tasks t
           WHERE ${entryTaskScopeClause("t")}
           ORDER BY datetime(COALESCE(t.updated_at, t.created_at)) DESC, t.rowid DESC`,
        )
        .all(...entryTaskScopeParams()) as any[];
      return Response.json({
        items: rows.map((row) => mapEntryTaskRow(row)),
      });
    } catch (err) {
      console.error(err);
      return new Response("Load entry tasks failed", { status: 500 });
    }
  }

  if (url.pathname === "/api/kb/entry/tasks" && method === "POST") {
    try {
      const body = (await req.json()) as any;
      const name = String(body?.name || "").trim();
      const modeRaw = String(body?.mode || "entity_sheet")
        .trim()
        .toLowerCase();
      const mode =
        modeRaw === "relation_sheet" ? "relation_sheet" : "entity_sheet";
      if (!name) return new Response("Missing name", { status: 400 });

      const existing = db
        .query(
          `SELECT *
           FROM entry_tasks t
           WHERE lower(t.name) = lower(?)
             AND ${entryTaskScopeClause("t")}
           LIMIT 1`,
        )
        .get(name, ...entryTaskScopeParams()) as any;
      if (existing?.id) {
        return Response.json(mapEntryTaskRow(existing));
      }

      const id = `entry-task/${crypto.randomUUID()}`;
      db.run(
        `INSERT INTO entry_tasks (
           id, name, mode, schema_json, rows_json, project_id, created_at, updated_at
         ) VALUES (?, ?, ?, '[]', '[]', ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        [id, name, mode, hasProjectScope ? scopedProjectId : null],
      );
      const created = db
        .query(
          `SELECT *
           FROM entry_tasks t
           WHERE t.id = ?
             AND ${entryTaskScopeClause("t")}
           LIMIT 1`,
        )
        .get(id, ...entryTaskScopeParams()) as any;
      return Response.json(mapEntryTaskRow(created));
    } catch (err) {
      console.error(err);
      return new Response("Create entry task failed", { status: 500 });
    }
  }

  if (url.pathname.startsWith("/api/kb/entry/tasks/")) {
    const prefix = "/api/kb/entry/tasks/";
    const taskId = decodeURIComponent(url.pathname.slice(prefix.length)).trim();
    if (!taskId) return new Response("Missing task id", { status: 400 });

    if (method === "GET") {
      try {
        const row = db
          .query(
            `SELECT *
             FROM entry_tasks t
             WHERE t.id = ?
               AND ${entryTaskScopeClause("t")}
             LIMIT 1`,
          )
          .get(taskId, ...entryTaskScopeParams()) as any;
        if (!row) return new Response("Entry task not found", { status: 404 });
        return Response.json(mapEntryTaskRow(row));
      } catch (err) {
        console.error(err);
        return new Response("Load entry task failed", { status: 500 });
      }
    }

    if (method === "POST") {
      try {
        const body = (await req.json()) as any;
        const existing = db
          .query(
            `SELECT *
             FROM entry_tasks t
             WHERE t.id = ?
               AND ${entryTaskScopeClause("t")}
             LIMIT 1`,
          )
          .get(taskId, ...entryTaskScopeParams()) as any;
        if (!existing)
          return new Response("Entry task not found", { status: 404 });

        const updates: string[] = [];
        const params: any[] = [];

        if (body?.name !== undefined) {
          const name = String(body.name || "").trim();
          if (!name) return new Response("Missing name", { status: 400 });
          updates.push("name = ?");
          params.push(name);
        }
        if (body?.mode !== undefined) {
          const modeRaw = String(body.mode || "")
            .trim()
            .toLowerCase();
          const mode =
            modeRaw === "relation_sheet" ? "relation_sheet" : "entity_sheet";
          updates.push("mode = ?");
          params.push(mode);
        }
        if (body?.schema !== undefined) {
          updates.push("schema_json = ?");
          params.push(
            JSON.stringify(Array.isArray(body.schema) ? body.schema : []),
          );
        }
        if (body?.rows !== undefined) {
          updates.push("rows_json = ?");
          params.push(
            JSON.stringify(Array.isArray(body.rows) ? body.rows : []),
          );
        }
        if (body?.last_import_summary !== undefined) {
          updates.push("last_import_summary = ?");
          params.push(
            body.last_import_summary
              ? JSON.stringify(body.last_import_summary)
              : null,
          );
        }
        if (body?.mark_imported === true) {
          updates.push("last_imported_at = CURRENT_TIMESTAMP");
        }
        if (!updates.length) {
          return Response.json(mapEntryTaskRow(existing));
        }

        params.push(taskId, ...entryTaskScopeParams());
        db.run(
          `UPDATE entry_tasks
           SET ${updates.join(", ")}, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?
             AND ${entryTaskScopeClause("")}`,
          params,
        );
        const updated = db
          .query(
            `SELECT *
             FROM entry_tasks t
             WHERE t.id = ?
               AND ${entryTaskScopeClause("t")}
             LIMIT 1`,
          )
          .get(taskId, ...entryTaskScopeParams()) as any;
        return Response.json(mapEntryTaskRow(updated));
      } catch (err) {
        console.error(err);
        return new Response("Update entry task failed", { status: 500 });
      }
    }

    if (method === "DELETE") {
      try {
        db.run(
          `DELETE FROM entry_tasks
           WHERE id = ?
             AND ${entryTaskScopeClause("")}`,
          [taskId, ...entryTaskScopeParams()],
        );
        return Response.json({ ok: true });
      } catch (err) {
        console.error(err);
        return new Response("Delete entry task failed", { status: 500 });
      }
    }
  }

  if (url.pathname === "/api/kb/graph" && method === "GET") {
    const classId = (url.searchParams.get("class_id") || "").trim();
    const project = isArangoSearchEnabled() ? currentArangoProject() : null;
    if (project) {
      const graph = await queryArangoGraph(project.name, {
        classId,
        projectId: project.id,
      });
      if (graph) {
        const requestUser = knowledgeContext.getStore()?.user || getKnowledgeUser(req);
        const nodes = graph.nodes
          .filter((document: any) => canAccessKnowledge(
            db,
            requestUser,
            String(document.sqlite_id || document.id || "").replace(/^entity\//, ""),
          ))
          .map(arangoEntityNode)
          .filter(Boolean) as any[];
        const visibleIds = new Set(nodes.map((node) => String(node.id)));
        const edges = graph.edges
          .map(arangoEntityEdge)
          .filter((edge: any) => visibleIds.has(edge.source) && visibleIds.has(edge.target));
        return Response.json({
          nodes,
          edges,
          counts: { nodes: nodes.length, edges: edges.length },
          source: "arangodb_graph",
        });
      }
    }

    const conditions = hasProjectScope ? [scopedClause()] : [];
    const nodesParams = hasProjectScope ? [scopedProjectId] : [];
    if (classId) {
      conditions.push("EXISTS (SELECT 1 FROM entity_classes ec WHERE ec.entity_id = nodes.id AND ec.class_id = ?)");
      nodesParams.push(classId);
    }
    const nodesQuery = `SELECT * FROM nodes${conditions.length ? ` WHERE ${conditions.join(" AND ")}` : ""}`;
    const nodes = db
      .query(nodesQuery)
      .all(...nodesParams)
      .map(formatNode);

    // 构建当前项目的节点ID集合
    const nodeIdSet = new Set(nodes.map((n: any) => String(n.id)));

    const edges = [];
    // 加载当前项目节点的关系属性
    const attrsQuery = hasProjectScope
      ? `SELECT a.* FROM attributes a 
         INNER JOIN nodes n ON a.node_id = n.id 
         WHERE a.datatype = 'wikibase-entityid' AND n.project_id = ?`
      : `SELECT * FROM attributes WHERE datatype = 'wikibase-entityid'`;
    const attrs = (
      hasProjectScope
        ? db.query(attrsQuery).all(scopedProjectId)
        : db.query(attrsQuery).all()
    ) as any[];
    for (const attr of attrs) {
      if (!nodeIdSet.has(String(attr.node_id))) continue;
      try {
        const vals = JSON.parse(attr.value);
        const list = Array.isArray(vals) ? vals : [vals];
        for (const val of list) {
          if (val && val.id) {
            let targetId = val.id;
            if (targetId.startsWith("entity/")) {
              targetId = targetId.replace("entity/", "");
            }
            // 只添加目标节点也在当前项目中的边
            if (nodeIdSet.has(targetId)) {
              edges.push(
                formatEdge({
                  id: attr.id + ":" + targetId,
                  source: attr.node_id,
                  target: targetId,
                  type: attr.key,
                  data: JSON.stringify({
                    isAttribute: true,
                    qualifier: val.qualifier,
                  }),
                }),
              );
            }
          }
        }
      } catch {}
    }
    return Response.json({
      nodes,
      edges,
      counts: { nodes: nodes.length, edges: edges.length },
    });
  }

  if (url.pathname === "/api/kb/node/graph" && method === "GET") {
    let id = url.searchParams.get("id");
    if (!id) return new Response("Missing id", { status: 400 });
    const direction = String(url.searchParams.get("direction") || "both")
      .trim()
      .toLowerCase();
    const project = isArangoSearchEnabled() ? currentArangoProject() : null;
    if (project) {
      const normalizedId = id.replace(/^entity\//, "");
      const traversalDirection = direction === "incoming"
        ? "INBOUND"
        : direction === "outgoing"
          ? "OUTBOUND"
          : "ANY";
      const graph = await queryArangoNodeGraph(project.name, normalizedId, traversalDirection);
      if (graph) {
        const requestUser = knowledgeContext.getStore()?.user || getKnowledgeUser(req);
        const center = graph.center ? arangoEntityNode(graph.center) : null;
        if (!center || !canAccessKnowledge(db, requestUser, normalizedId)) {
          return Response.json({ nodes: [], edges: [], source: "arangodb_graph" });
        }
        const nodesById = new Map<string, any>([[String(center.id), center]]);
        const edges: any[] = [];
        for (const result of graph.neighbors) {
          const node = arangoEntityNode(result.vertex);
          if (!node || !canAccessKnowledge(db, requestUser, String(node.id))) continue;
          nodesById.set(String(node.id), node);
          edges.push(arangoEntityEdge(result.edge));
        }
        const visibleIds = new Set(nodesById.keys());
        const visibleEdges = edges.filter((edge) => visibleIds.has(edge.source) && visibleIds.has(edge.target));
        return Response.json({
          nodes: [...nodesById.values()],
          edges: visibleEdges,
          source: "arangodb_graph",
        });
      }
    }

    const includeOutgoing = direction !== "incoming";
    const includeIncoming = direction !== "outgoing";

    if (id.startsWith("entity/")) {
      const stripped = id.replace("entity/", "");
      const nodeExists = hasProjectScope
        ? db
            .query(`SELECT 1 FROM nodes WHERE id = ? AND ${scopedClause()}`)
            .get(stripped, scopedProjectId)
        : db.query("SELECT 1 FROM nodes WHERE id = ?").get(stripped);
      if (nodeExists) id = stripped;
    }

    const centerNode = hasProjectScope
      ? db
          .query(`SELECT * FROM nodes WHERE id = ? AND ${scopedClause()}`)
          .get(id, scopedProjectId)
      : db.query("SELECT * FROM nodes WHERE id = ?").get(id);
    if (!centerNode) return Response.json({ nodes: [], edges: [] });

    const edges: any[] = [];
    const outgoingAttrs = includeOutgoing
      ? (db
          .query(
            "SELECT * FROM attributes WHERE node_id = ? AND datatype = 'wikibase-entityid'",
          )
          .all(id) as any[])
      : [];

    const processAttr = (attr: any) => {
      try {
        const vals = JSON.parse(attr.value);
        const list = Array.isArray(vals) ? vals : [vals];
        for (const val of list) {
          if (val && val.id) {
            let targetId = val.id;
            if (targetId.startsWith("entity/")) {
              targetId = targetId.replace("entity/", "");
            }

            edges.push(
              formatEdge({
                id: attr.id + ":" + targetId,
                source: attr.node_id,
                target: targetId,
                type: attr.key,
                data: JSON.stringify({
                  isAttribute: true,
                  qualifier: val.qualifier,
                }),
              }),
            );
          }
        }
      } catch {}
    };

    outgoingAttrs.forEach(processAttr);

    if (includeIncoming) {
      const incomingAttrs = db
        .query(
          "SELECT * FROM attributes WHERE datatype = 'wikibase-entityid' AND value LIKE ?",
        )
        .all(`%${id}%`) as any[];
      incomingAttrs.forEach((attr) => {
        try {
          const vals = JSON.parse(attr.value);
          const list = Array.isArray(vals) ? vals : [vals];
          const pointsToId = list.some((v: any) => {
            let tid = v?.id;
            if (tid && tid.startsWith("entity/"))
              tid = tid.replace("entity/", "");
            return tid === id;
          });
          if (pointsToId) processAttr(attr);
        } catch {}
      });
    }

    const neighborIds = new Set<string>();
    neighborIds.add(id);
    edges.forEach((e: any) => {
      neighborIds.add(e.source);
      neighborIds.add(e.target);
    });

    const nodes = db
      .query(
        `SELECT * FROM nodes WHERE id IN (${Array.from(neighborIds)
          .map(() => "?")
          .join(",")})${hasProjectScope ? ` AND ${scopedClause()}` : ""}`,
      )
      .all(
        ...Array.from(neighborIds),
        ...(hasProjectScope ? [scopedProjectId] : []),
      )
      .map(formatNode);

    const existingNodeIds = new Set(nodes.map((n: any) => n.id));
    const filteredEdges = edges.filter(
      (e: any) =>
        existingNodeIds.has(e.source) && existingNodeIds.has(e.target),
    );

    return Response.json({ nodes, edges: filteredEdges });
  }

  if (url.pathname === "/api/kb/entity_search" && method === "GET") {
    const q = url.searchParams.get("q") || "";
    const limit = parseInt(url.searchParams.get("limit") || "20");
    const offset = parseInt(url.searchParams.get("offset") || "0");
    const classId = (url.searchParams.get("class_id") || "").trim();
    const propertyId = (url.searchParams.get("property_id") || "").trim();
    const propertyValue = (url.searchParams.get("property_value") || "").trim();
    const hideEntity = (url.searchParams.get("hide_entity") || "").trim();
    const definedTypeOnly = ["1", "true"].includes(
      (url.searchParams.get("defined_type_only") || "").trim().toLowerCase(),
    );
    const definedClassOnly = ["1", "true"].includes(
      (url.searchParams.get("defined_class_only") || "").trim().toLowerCase(),
    );
    const hasImage = ["1", "true"].includes(
      (url.searchParams.get("has_image") || "").trim().toLowerCase(),
    );
    const hasMedia = ["1", "true"].includes(
      (url.searchParams.get("has_media") || "").trim().toLowerCase(),
    );

    if ((url.searchParams.get("source") || "").trim().toLowerCase() === "arangodb") {
      const project = isArangoSearchEnabled() ? currentArangoProject() : null;
      if (!isArangoSearchEnabled() || !project) {
        return Response.json(
          { error: "ArangoDB entity search is unavailable for the current application" },
          { status: 503 },
        );
      }
      let classIds: string[] | undefined;
      if (classId || definedClassOnly) {
        const availableClassIds = definedClassOnly
          ? (db.query(
              "SELECT id FROM classes WHERE project_id = ? OR project_id IS NULL",
            ).all(project.id) as any[]).map((row) => String(row.id))
          : [];
        classIds = classId
          ? (definedClassOnly && !availableClassIds.includes(classId) ? [] : [classId])
          : availableClassIds;
      }
      const result = await searchArangoEntities(project.name, {
        projectId: project.id,
        query: q,
        limit,
        offset,
        classIds,
        includeTypes: typeFilterRaw ? [typeFilterRaw.trim()] : undefined,
      });
      if (!result) {
        return Response.json({ error: "ArangoDB entity search is not configured" }, { status: 503 });
      }
      const requestUser = knowledgeContext.getStore()?.user || getKnowledgeUser(req);
      const nodes = result.documents
        .map(arangoEntityNode)
        .filter((node: any) => node && canAccessKnowledge(db, requestUser, String(node.id)));
      return Response.json({
        nodes,
        total: result.total,
        searchBackend: "arangodb_view",
      });
    }

    const params: any[] = [];
    const countParams: any[] = [];

    let joinClause = "";
    let whereClause = "WHERE 1=1";
    const tagPresence = url.searchParams.get('has_tags');
    if (tagPresence === '0' || tagPresence === '1') {
      const hasTags = "EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(n.tags) THEN n.tags ELSE '[]' END) t WHERE t.type = 'text' AND trim(t.value) <> '')";
      whereClause += ' AND ' + (tagPresence === '0' ? 'NOT ' : '') + hasTags;
    }
    let propertyKeyConditions: string[] = [];
    const propertyKeys = new Set<string>();

    if (propertyId) {
      propertyKeys.add(propertyId);
      if (propertyId.startsWith("property/")) {
        propertyKeys.add(propertyId.substring(9));
      }
      if (/^P\d+$/.test(propertyId)) {
        const numeric = propertyId.substring(1);
        propertyKeys.add(numeric);
        propertyKeys.add(`property/${numeric}`);
      }
      if (/^\d+$/.test(propertyId)) {
        propertyKeys.add(`P${propertyId}`);
        propertyKeys.add(`property/${propertyId}`);
      }

      try {
        const propRow = db
          .query(
            "SELECT id, name, alias FROM properties WHERE id = ? OR lower(name) = lower(?) LIMIT 1",
          )
          .get(propertyId, propertyId) as any;
        if (propRow?.id) {
          const resolvedId = String(propRow.id).replace(/^property\//, '');
          propertyKeys.add(String(propRow.id));
          propertyKeys.add(resolvedId);
          if (/^P\d+$/i.test(resolvedId)) propertyKeys.add(resolvedId.substring(1));
          if (/^\d+$/.test(resolvedId)) propertyKeys.add(`P${resolvedId}`);
        }
        if (propRow?.name) {
          propertyKeys.add(propRow.name);
        }
        if (propRow?.alias) {
          try {
            const parsed = JSON.parse(propRow.alias);
            if (Array.isArray(parsed)) {
              parsed.forEach((aliasItem: any) => {
                if (aliasItem) propertyKeys.add(String(aliasItem).trim());
              });
            }
          } catch {
            if (typeof propRow.alias === "string") {
              propertyKeys.add(propRow.alias);
            }
          }
        }
      } catch {}
    }

    if (propertyId || propertyValue) {
      joinClause +=
        " INNER JOIN attributes a ON (a.node_id = n.id OR REPLACE(a.node_id, 'entity/', '') = n.id)";
    }
    if (propertyKeys.size > 0) {
      const placeholders = Array.from(propertyKeys)
        .map(() => "?")
        .join(",");
      whereClause += ` AND a.key IN (${placeholders})`;
      Array.from(propertyKeys).forEach((key) => {
        params.push(key);
        countParams.push(key);
      });
    }
    if (propertyValue) {
      whereClause += " AND lower(a.value) LIKE ?";
      const valueParam = `%${propertyValue.toLowerCase()}%`;
      params.push(valueParam);
      countParams.push(valueParam);
    }

    if (classId) {
      joinClause += " INNER JOIN entity_classes ec ON ec.entity_id = n.id";
      whereClause += " AND ec.class_id = ?";
      params.push(classId);
      countParams.push(classId);
    }

    if (hideEntity === "1" || hideEntity.toLowerCase() === "true") {
      whereClause += ` AND (n.type IS NULL OR lower(trim(n.type)) <> 'entity')
        AND NOT EXISTS (
          SELECT 1 FROM ontologies hidden_default_ontology
          WHERE hidden_default_ontology.id = n.type
            AND (
              lower(trim(COALESCE(hidden_default_ontology.name, ''))) IN ('实体条目', 'wikibase item')
              OR lower(COALESCE(hidden_default_ontology.description, '')) LIKE '%wikibase-item 属性值自动创建%'
            )
        )`;
    }

    // The application home represents the ontology/type tree. Only include
    // knowledge whose type is an active ontology in the same application and
    // would therefore actually be visible in that tree.
    if (definedTypeOnly) {
      whereClause += ` AND EXISTS (
        SELECT 1 FROM ontologies defined_type
        WHERE defined_type.id = n.type
          AND defined_type.project_id IS n.project_id
          AND (defined_type.status IS NULL OR defined_type.status = 'active')
          AND lower(trim(COALESCE(defined_type.name, ''))) NOT IN ('实体条目', 'wikibase item')
          AND NOT EXISTS (
            SELECT 1
            FROM json_each(CASE WHEN json_valid(defined_type.alias) THEN defined_type.alias ELSE '[]' END) defined_type_alias
            WHERE lower(trim(COALESCE(defined_type_alias.value, ''))) = 'wikibase item'
          )
          AND lower(COALESCE(defined_type.description, '')) NOT LIKE '%wikibase-item 属性值自动创建%'
      )`;
    }

    // Application-home knowledge must belong to at least one category that is
    // still defined in this application's classification tree. Orphaned links,
    // foreign categories and uncategorized entities are intentionally omitted.
    if (definedClassOnly) {
      whereClause += ` AND ${definedClassEntityFilterSql}`;
    }

    // Grid cards require visual media. Keep the legacy image-only filter while
    // allowing the grid to request either images or videos via has_media.
    if (hasImage || hasMedia) {
      whereClause += `
        AND (
          TRIM(COALESCE(CASE WHEN json_valid(n.images) THEN json_extract(n.images, '$[0]') ELSE '' END, '')) <> ''
          OR TRIM(COALESCE(CASE WHEN json_valid(n.data) THEN json_extract(n.data, '$.images[0]') ELSE '' END, '')) <> ''
          ${
            hasMedia
              ? `OR TRIM(COALESCE(CASE WHEN json_valid(n.videos) THEN json_extract(n.videos, '$[0]') ELSE n.videos END, '')) <> ''
          OR TRIM(COALESCE(CASE WHEN json_valid(n.data) THEN json_extract(n.data, '$.videos[0]') ELSE '' END, '')) <> ''
          OR TRIM(COALESCE(CASE WHEN json_valid(n.data) THEN json_extract(n.data, '$.video') ELSE '' END, '')) <> ''`
              : ""
          }
          OR EXISTS (
            SELECT 1
            FROM attributes image_attr
            WHERE (image_attr.node_id = n.id OR REPLACE(image_attr.node_id, 'entity/', '') = n.id)
              AND TRIM(COALESCE(image_attr.value, '')) <> ''
              AND (
                image_attr.datatype = 'commonsMedia'
                OR lower(image_attr.key) IN ('image', '图像', '鍥惧儚')
                OR EXISTS (
                  SELECT 1
                  FROM properties image_property
                  WHERE image_property.id = image_attr.key
                    AND lower(image_property.name) IN ('image', '图像', '鍥惧儚')
                )
              )
          )
          ${
            hasMedia
              ? `OR EXISTS (
            SELECT 1
            FROM attributes video_attr
            WHERE (video_attr.node_id = n.id OR REPLACE(video_attr.node_id, 'entity/', '') = n.id)
              AND TRIM(COALESCE(video_attr.value, '')) <> ''
              AND (
                lower(video_attr.key) IN ('video', 'videos', '视频')
                OR lower(video_attr.value) GLOB '*.mp4*'
                OR lower(video_attr.value) GLOB '*.webm*'
                OR lower(video_attr.value) GLOB '*.mov*'
                OR lower(video_attr.value) LIKE '%/node-videos/%'
              )
          )`
              : ""
          }
        )`;
    }

    const EMPTY_TYPE_FILTER = "__EMPTY_NODE_TYPE__";
    const typeFilterRaw = url.searchParams.get("type");
    if (typeFilterRaw !== null) {
      const typeFilter = typeFilterRaw.trim();
      if (typeFilter === "" || typeFilter === EMPTY_TYPE_FILTER) {
        whereClause += " AND (n.type IS NULL OR TRIM(n.type) = '')";
        try {
          writeFileSync(
            resolve(import.meta.dir, "..", "..", "debug_empty_type.log"),
            `typeFilterRaw=${typeFilterRaw}\n` +
              `query=SELECT COUNT(*) FROM nodes WHERE type IS NULL OR TRIM(type) = ''\n` +
              `count=${JSON.stringify(
                db
                  .query(
                    "SELECT COUNT(*) AS count FROM nodes WHERE type IS NULL OR TRIM(type) = ''",
                  )
                  .get(...[]),
              )}\n`,
          );
        } catch {}
      } else {
        whereClause += ` AND ${ontologyTypeFilterSql}`;
        params.push(typeFilter);
        countParams.push(typeFilter);
      }
    }

    if (hasProjectScope) {
      whereClause += ` AND ${scopedClause("n")}`;
      params.push(scopedProjectId);
      countParams.push(scopedProjectId);
    }

    const orderBy = (url.searchParams.get("order") || "modified_desc").trim();
    let orderClause =
      " ORDER BY datetime(COALESCE(n.updated_at, n.created_at)) DESC, n.rowid DESC";
    if (orderBy === "hot") {
      const popularity = ['knowledge_likes', 'knowledge_favorites', 'knowledge_comments']
        .map((table) => `(SELECT COUNT(*) FROM ${table} h WHERE h.knowledge_id IN (n.id, 'entity/' || n.id))`).join(' + ');
      orderClause = ` ORDER BY (${popularity}) DESC, datetime(COALESCE(n.updated_at, n.created_at)) DESC, n.rowid DESC`;
    } else if (orderBy === "richness") {
      // Media takes precedence; richness combines unique tags and current interactions.
      const mediaValues = ["n.images", "n.videos", "n.pdf", ...["images", "image", "videos", "video", "pdf"].map(
        (field) => `CASE WHEN json_valid(n.data) THEN json_extract(n.data, '$.${field}') END`,
      )];
      const hasMediaValue = mediaValues.map((value) => `EXISTS (
        SELECT 1 FROM json_each(CASE WHEN json_valid(${value}) THEN ${value}
          ELSE json_quote(${value}) END) media
        WHERE trim(COALESCE(CASE WHEN media.type = 'object' THEN
          COALESCE(json_extract(media.value, '$.url'), json_extract(media.value, '$.src'))
          ELSE CAST(media.value AS TEXT) END, '')) <> ''
      )`).join(' OR ');
      const attributeMedia = `EXISTS (SELECT 1 FROM attributes a
        WHERE a.node_id IN (n.id, 'entity/' || n.id)
          AND trim(COALESCE(a.value, '')) NOT IN ('', '[]', 'null')
          AND (a.datatype = 'commonsMedia' OR lower(a.key) IN ('image','images','video','videos','pdf','??','??')
            OR lower(a.value) LIKE '%/node-images/%' OR lower(a.value) LIKE '%/node-videos/%'
            OR lower(a.value) LIKE '%.mp4%' OR lower(a.value) LIKE '%.webm%'))`;
      const tags = `(SELECT COUNT(DISTINCT trim(CAST(tag.value AS TEXT)))
        FROM json_each(CASE WHEN json_valid(n.tags) AND json_type(n.tags) = 'array' THEN n.tags ELSE '[]' END) tag
        WHERE tag.type = 'text' AND trim(tag.value) <> '')`;
      const interactions = ['knowledge_likes', 'knowledge_comments', 'knowledge_shares', 'knowledge_favorites']
        .map((table) => `(SELECT COUNT(*) FROM ${table} h WHERE h.knowledge_id IN (n.id, 'entity/' || n.id))`).join(' + ');
      orderClause = ` ORDER BY CASE WHEN ${hasMediaValue} OR ${attributeMedia} THEN 1 ELSE 0 END DESC,
        ((${tags}) * 5 + ${interactions}) DESC,
        datetime(COALESCE(n.updated_at, n.created_at)) DESC, n.rowid DESC`;
    } else if (orderBy === "popular") {
      const views = `COALESCE((SELECT v.view_count FROM knowledge_view_counts v WHERE v.node_id = replace(n.id, 'entity/', '') AND v.project_id = COALESCE(n.project_id, 0)), 0)`;
      orderClause = ` ORDER BY ${views} DESC, datetime(COALESCE(n.updated_at, n.created_at)) DESC, n.rowid DESC`;
    } else if (orderBy === "modified_desc") {
      orderClause =
        " ORDER BY datetime(COALESCE(n.updated_at, n.created_at)) DESC, n.rowid DESC";
    } else if (orderBy === "modified_asc") {
      orderClause =
        " ORDER BY datetime(COALESCE(n.updated_at, n.created_at)) ASC, n.rowid ASC";
    } else if (orderBy === "created_desc") {
      orderClause = " ORDER BY datetime(n.created_at) DESC, n.rowid DESC";
    } else if (orderBy === "created_asc") {
      orderClause = " ORDER BY datetime(n.created_at) ASC, n.rowid ASC";
    }

    const defaultElasticsearchProject = scopedProject
      ? null
      : db
          .query("SELECT id, name FROM projects WHERE is_default=1 ORDER BY id LIMIT 1")
          .get() as any;
    const elasticsearchProject = scopedProject || defaultElasticsearchProject;
    const elasticsearchProjectName = elasticsearchProject?.name;
    const elasticsearchSearchRequired =
      url.searchParams.get("backend") === "elasticsearch" ||
      process.env.KNOWLEDGE_SEARCH_BACKEND?.trim().toLowerCase() === "elasticsearch" ||
      Boolean(process.env.ARANGO_URL?.trim());
    const elasticsearchEnabled = isElasticsearchSearchEnabled();
    if (elasticsearchSearchRequired && !elasticsearchEnabled) {
      return Response.json(
        { error: "Elasticsearch search is required, but ELASTICSEARCH_URL is not configured" },
        { status: 503 },
      );
    }
    if (elasticsearchSearchRequired && !elasticsearchProjectName) {
      return Response.json(
        { error: "Elasticsearch search is required, but no application index could be resolved" },
        { status: 503 },
      );
    }
    const shouldUseElasticsearch = Boolean(elasticsearchProjectName && elasticsearchEnabled);
    const needsSqlCandidateIds = Boolean(
      propertyId || propertyValue || hasImage || hasMedia || tagPresence === '0' || tagPresence === '1' || typeFilterRaw !== null,
    );
    const elasticsearchWhereClause = hasProjectScope
      ? whereClause
      : `${whereClause} AND (n.project_id = ? OR n.project_id IS NULL)`;
    const eligibleIds = shouldUseElasticsearch && needsSqlCandidateIds
      ? db.query(`SELECT DISTINCT n.id FROM nodes n${joinClause} ${elasticsearchWhereClause}`)
        .all(...params, ...(hasProjectScope ? [] : [elasticsearchProject.id]))
        .map((row: any) => String(row.id))
      : undefined;
    const projectScopeClause = hasProjectScope
      ? "project_id = ?"
      : "(project_id = ? OR project_id IS NULL)";
    const projectScopeParams = [elasticsearchProject?.id];
    let elasticsearchClassIds: string[] | undefined;
    if (shouldUseElasticsearch && (classId || definedClassOnly)) {
      const availableClassIds = definedClassOnly
        ? (db.query(`SELECT id FROM classes WHERE ${projectScopeClause}`).all(...projectScopeParams) as any[])
            .map((row) => String(row.id))
        : [];
      elasticsearchClassIds = classId
        ? (definedClassOnly && !availableClassIds.includes(classId) ? [] : [classId])
        : availableClassIds;
    }
    let elasticsearchIncludeTypes: string[] | undefined;
    if (shouldUseElasticsearch && definedTypeOnly) {
      const definedTypes = db.query(
        `SELECT id FROM ontologies
         WHERE ${projectScopeClause}
           AND (status IS NULL OR status = 'active')
           AND lower(trim(COALESCE(name, ''))) NOT IN ('实体条目', 'wikibase item')
           AND NOT EXISTS (
             SELECT 1
             FROM json_each(CASE WHEN json_valid(alias) THEN alias ELSE '[]' END) defined_type_alias
             WHERE lower(trim(COALESCE(defined_type_alias.value, ''))) = 'wikibase item'
           )
           AND lower(COALESCE(description, '')) NOT LIKE '%wikibase-item 属性值自动创建%'`,
      ).all(...projectScopeParams) as any[];
      elasticsearchIncludeTypes = definedTypes.map((row) => String(row.id));
    }
    let elasticsearchExcludeTypes: string[] | undefined;
    if (shouldUseElasticsearch && (hideEntity === "1" || hideEntity.toLowerCase() === "true")) {
      const hiddenTypes = db.query(
        `SELECT id FROM ontologies
         WHERE ${projectScopeClause}
           AND (
             lower(trim(COALESCE(name, ''))) IN ('实体条目', 'wikibase item')
             OR lower(COALESCE(description, '')) LIKE '%wikibase-item 属性值自动创建%'
           )`,
      ).all(...projectScopeParams) as any[];
      const entityTypes = db.query(
        "SELECT DISTINCT type FROM nodes WHERE type IS NOT NULL AND lower(trim(type))='entity'",
      ).all() as any[];
      elasticsearchExcludeTypes = [
        ...new Set(["entity", ...entityTypes.map((row) => String(row.type)), ...hiddenTypes.map((row) => String(row.id))]),
      ];
    }
    // Rank all eligible local IDs before Elasticsearch applies its filters and pagination.
    const rankedIds = shouldUseElasticsearch && orderBy === "richness"
      ? db.query(`SELECT DISTINCT n.id FROM nodes n${joinClause} ${elasticsearchWhereClause}${orderClause}`)
        .all(...params, ...(hasProjectScope ? [] : [elasticsearchProject.id]))
        .map((row: any) => String(row.id))
      : undefined;
    const elasticsearchResults = shouldUseElasticsearch
      ? await searchElasticsearchEntities(elasticsearchProjectName!, {
        ids: rankedIds || eligibleIds,
        rankedIds,
        query: q,
        limit,
        offset,
        order: orderBy,
        classIds: elasticsearchClassIds,
        includeTypes: elasticsearchIncludeTypes,
        excludeTypes: elasticsearchExcludeTypes,
      })
      : null;

    let nodes: any[];
    let total: any;
    if (elasticsearchResults) {
      nodes = elasticsearchResults.documents.map(elasticsearchEntityNode);
      total = { count: elasticsearchResults.total };
    } else {
      const likeParam = `%${q}%`;
      const searchClause = ` AND (COALESCE(n.name, '') LIKE ? OR COALESCE(n.aliases, '') LIKE ? OR COALESCE(n.description, '') LIKE ? OR COALESCE(n.type, '') LIKE ? OR COALESCE(n.id, '') LIKE ?)`;
      whereClause += searchClause;
      params.push(likeParam, likeParam, likeParam, likeParam, likeParam);
      countParams.push(likeParam, likeParam, likeParam, likeParam, likeParam);
      nodes = db
        .query(
          `SELECT DISTINCT n.* FROM nodes n${joinClause} ${whereClause}${orderClause} LIMIT ? OFFSET ?`,
        )
        .all(...params, limit, offset)
        .map(formatNode);
      total = db
        .query(
          `SELECT COUNT(DISTINCT n.id) as count FROM nodes n${joinClause} ${whereClause}`,
        )
        .get(...countParams) as any;
    }

    // Attach image attributes for each returned node
    if (nodes.length > 0) {
      const nodeIds = nodes.map((n: any) => n.id || n._id).filter(Boolean);
      const placeholders = nodeIds.map(() => "?").join(",");
      const imageAttrs = db
        .query(
          `SELECT node_id, key, value, property_name_snapshot FROM attributes WHERE node_id IN (${placeholders})`,
        )
        .all(...nodeIds) as any[];

      const isImageUrl = (v: string) =>
        /\.(jpe?g|png|gif|webp|avif|bmp|svg|heic)(\?.*)?$/i.test(v) ||
        /^data:image\//i.test(v) ||
        /\/node-images\//i.test(v);
      const isVideoUrl = (v: string) =>
        /\.(mp4|webm|ogg|m4v|mov)(\?.*)?$/i.test(v) ||
        /^data:video\//i.test(v) ||
        /\/node-videos\//i.test(v);

      const attrImagesByNodeId: Record<string, string[]> = {};
      const attrVideosByNodeId: Record<string, string[]> = {};
      for (const attr of imageAttrs) {
        if (!attr.value) continue;
        const values: string[] = [];
        const raw = String(attr.value).trim();
        if (raw.startsWith("[")) {
          try {
            const arr = JSON.parse(raw);
            if (Array.isArray(arr)) {
              arr.forEach((item: any) => {
                const s =
                  typeof item === "string"
                    ? item.trim()
                    : item?.url || item?.src || "";
                if (s) values.push(s);
              });
            }
          } catch {}
        } else {
          values.push(raw);
        }
        const nid = attr.node_id;
        const imageUrls = values.filter(isImageUrl);
        const videoUrls = values.filter(isVideoUrl);
        if (imageUrls.length > 0) {
          if (!attrImagesByNodeId[nid]) attrImagesByNodeId[nid] = [];
          attrImagesByNodeId[nid].push(...imageUrls);
        }
        if (videoUrls.length > 0) {
          if (!attrVideosByNodeId[nid]) attrVideosByNodeId[nid] = [];
          attrVideosByNodeId[nid].push(...videoUrls);
        }
      }

      for (const node of nodes as any[]) {
        const nid = node.id || node._id;
        node._timeline_attributes = imageAttrs
          .filter((attr) => attr.node_id === nid)
          .map((attr) => ({
            key: attr.key,
            value: attr.value,
            property_name_snapshot: attr.property_name_snapshot || attr.key,
          }));
        const imgs = attrImagesByNodeId[nid];
        if (imgs && imgs.length > 0) {
          // deduplicate
          node._attr_images = Array.from(new Set(imgs));
        }
        const videos = attrVideosByNodeId[nid];
        if (videos && videos.length > 0) {
          node._attr_videos = Array.from(new Set(videos));
        }
      }
    }

    return Response.json({
      nodes,
      total: total?.count || 0,
      searchBackend: elasticsearchResults ? "elasticsearch" : "sqlite",
    });
  }

  if (url.pathname === "/api/kb/shorts_random" && method === "GET") {
    const limit = Math.max(
      1,
      parseInt(url.searchParams.get("limit") || "12", 10),
    );
    const parseListParam = (value: string | null) =>
      (value || "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
    let params: any[] = [];
    let whereClause =
      "WHERE TRIM(COALESCE(CASE WHEN json_valid(videos) THEN json_extract(videos, '$[0]') ELSE '' END, '')) <> ''";

    if (hasProjectScope) {
      whereClause += ` AND ${scopedClause()}`;
      params.push(scopedProjectId);
    }

    const baseWhereClause = whereClause;
    const total = db
      .query(`SELECT COUNT(*) as count FROM nodes ${baseWhereClause}`)
      .get(...params) as any;

    const excludeIdsParam = parseListParam(url.searchParams.get("exclude_ids"));
    const recentIdsParam = parseListParam(url.searchParams.get("recent_ids"));
    const recentClassesParam = parseListParam(
      url.searchParams.get("recent_classes"),
    );
    const currentId = (url.searchParams.get("current_id") || "").trim();
    if (excludeIdsParam.length) {
      const placeholders = excludeIdsParam.map(() => "?").join(",");
      whereClause += ` AND id NOT IN (${placeholders})`;
      params.push(...excludeIdsParam);
    }

    const candidateLimit = Math.max(limit * 10, 80);
    const recentRows = db
      .query(
        `SELECT * FROM nodes ${whereClause}
         ORDER BY datetime(COALESCE(updated_at, created_at)) DESC, rowid DESC
         LIMIT ?`,
      )
      .all(...params, candidateLimit) as any[];
    const randomRows = db
      .query(`SELECT * FROM nodes ${whereClause} ORDER BY RANDOM() LIMIT ?`)
      .all(...params, candidateLimit) as any[];

    const mergedRowMap = new Map<string, any>();
    [...recentRows, ...randomRows].forEach((row: any) => {
      const rowId = (row?.id || "").toString().trim();
      if (rowId && !mergedRowMap.has(rowId)) {
        mergedRowMap.set(rowId, row);
      }
    });

    const currentNode = currentId
      ? formatNode(
          db
            .query(`SELECT * FROM nodes ${baseWhereClause} AND id = ? LIMIT 1`)
            .get(...params.slice(0, hasProjectScope ? 1 : 0), currentId) as any,
        )
      : null;
    const currentClass = (currentNode?.classLabel || "").toString().trim();
    const currentTags = new Set(
      Array.isArray(currentNode?.tags)
        ? currentNode.tags
            .map((tag: any) => String(tag || "").trim())
            .filter(Boolean)
        : [],
    );
    const recentClassCounts = new Map<string, number>();
    recentClassesParam.forEach((className) => {
      recentClassCounts.set(
        className,
        (recentClassCounts.get(className) || 0) + 1,
      );
    });
    const recentIdSet = new Set(recentIdsParam);

    const daysSince = (value: any) => {
      if (!value) return 365;
      const time = new Date(value).getTime();
      if (!Number.isFinite(time)) return 365;
      return Math.max(0, (Date.now() - time) / 86400000);
    };
    const tagOverlapCount = (tags: any[]) => {
      if (!currentTags.size || !Array.isArray(tags)) return 0;
      let count = 0;
      tags.forEach((tag: any) => {
        const text = String(tag || "").trim();
        if (text && currentTags.has(text)) count += 1;
      });
      return count;
    };

    const scoredNodes = Array.from(mergedRowMap.values())
      .map((row) => formatNode(row))
      .filter(Boolean)
      .map((node: any) => {
        const classLabel = String(node.classLabel || "").trim();
        const updatedDays = Math.min(
          daysSince(node.updated_at || node.created_at),
          365,
        );
        const freshnessScore = 2.6 / (1 + updatedDays / 7);
        const overlap = tagOverlapCount(node.tags || []);
        const sameClassBoost =
          currentClass && classLabel && classLabel === currentClass ? 1.8 : 0;
        const overlapBoost = Math.min(1.6, overlap * 0.45);
        const firstImage =
          Array.isArray(node.images) && node.images.length
            ? String(node.images[0] || "").trim()
            : "";
        const richnessScore =
          (firstImage ? 0.45 : 0) +
          (node.description ? 0.35 : 0) +
          (classLabel ? 0.25 : 0) +
          (Array.isArray(node.tags) && node.tags.length ? 0.35 : 0);
        const diversityPenalty = Math.min(
          1.5,
          (recentClassCounts.get(classLabel) || 0) * 0.45,
        );
        const recentPenalty = recentIdSet.has(node.id) ? 3 : 0;
        const randomJitter = Math.random() * 0.35;
        const score =
          freshnessScore +
          sameClassBoost +
          overlapBoost +
          richnessScore -
          diversityPenalty -
          recentPenalty +
          randomJitter;
        return { node, score };
      })
      .sort((a, b) => b.score - a.score);

    const samplePool = scoredNodes.slice(0, Math.max(limit * 4, 24));
    const picked: any[] = [];
    while (samplePool.length && picked.length < limit) {
      const totalWeight = samplePool.reduce(
        (sum, item) => sum + Math.max(0.05, item.score + 0.5),
        0,
      );
      let threshold = Math.random() * totalWeight;
      let pickedIndex = 0;
      for (let i = 0; i < samplePool.length; i += 1) {
        threshold -= Math.max(0.05, samplePool[i].score + 0.5);
        if (threshold <= 0) {
          pickedIndex = i;
          break;
        }
      }
      const [nextItem] = samplePool.splice(pickedIndex, 1);
      if (nextItem?.node) picked.push(nextItem.node);
    }

    return Response.json({ nodes: picked, total: total?.count || 0 });
  }

  if (url.pathname === "/api/kb/gallery_random" && method === "GET") {
    const limit = Math.max(
      1,
      parseInt(url.searchParams.get("limit") || "12", 10),
    );
    const parseListParam = (value: string | null) =>
      (value || "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
    let params: any[] = [];
    const imageFilterClause = `
      (
        TRIM(COALESCE(CASE WHEN json_valid(n.images) THEN json_extract(n.images, '$[0]') ELSE '' END, '')) <> ''
        OR EXISTS (
          SELECT 1 FROM attributes a
          WHERE a.node_id = n.id
            AND a.key IN ('image', '图像')
            AND TRIM(a.value) <> ''
        )
        OR TRIM(COALESCE(CASE WHEN json_valid(n.data) THEN json_extract(n.data, '$.images[0]') ELSE '' END, '')) <> ''
        OR TRIM(COALESCE(CASE WHEN json_valid(n.data) THEN json_extract(n.data, '$.icon') ELSE '' END, '')) <> ''
        OR TRIM(COALESCE(CASE WHEN json_valid(n.data) THEN json_extract(n.data, '$.avatar') ELSE '' END, '')) <> ''
        OR TRIM(COALESCE(CASE WHEN json_valid(n.data) THEN json_extract(n.data, '$.img') ELSE '' END, '')) <> ''
        OR TRIM(COALESCE(CASE WHEN json_valid(n.data) THEN json_extract(n.data, '$.logo') ELSE '' END, '')) <> ''
      )
    `;
    let whereClause = `WHERE ${imageFilterClause}`;

    if (hasProjectScope) {
      whereClause += ` AND ${scopedClause("n")}`;
      params.push(scopedProjectId);
    }

    const baseWhereClause = whereClause;
    const total = db
      .query(
        `SELECT COUNT(DISTINCT n.id) as count FROM nodes n ${baseWhereClause}`,
      )
      .get(...params) as any;

    const excludeIdsParam = parseListParam(url.searchParams.get("exclude_ids"));
    const recentIdsParam = parseListParam(url.searchParams.get("recent_ids"));
    const recentClassesParam = parseListParam(
      url.searchParams.get("recent_classes"),
    );
    const currentId = (url.searchParams.get("current_id") || "").trim();
    if (excludeIdsParam.length) {
      const placeholders = excludeIdsParam.map(() => "?").join(",");
      whereClause += ` AND n.id NOT IN (${placeholders})`;
      params.push(...excludeIdsParam);
    }

    const candidateLimit = Math.max(limit * 10, 80);
    const recentRows = db
      .query(
        `SELECT DISTINCT n.* FROM nodes n ${whereClause}
         ORDER BY datetime(COALESCE(n.updated_at, n.created_at)) DESC, n.rowid DESC
         LIMIT ?`,
      )
      .all(...params, candidateLimit) as any[];
    const randomRows = db
      .query(
        `SELECT DISTINCT n.* FROM nodes n ${whereClause} ORDER BY RANDOM() LIMIT ?`,
      )
      .all(...params, candidateLimit) as any[];

    const mergedRowMap = new Map<string, any>();
    [...recentRows, ...randomRows].forEach((row: any) => {
      const rowId = (row?.id || "").toString().trim();
      if (rowId && !mergedRowMap.has(rowId)) {
        mergedRowMap.set(rowId, row);
      }
    });

    const currentNode = currentId
      ? formatNode(
          db
            .query(
              `SELECT * FROM nodes n WHERE n.id = ?` +
                (hasProjectScope ? ` AND ${scopedClause("n")}` : "") +
                ` LIMIT 1`,
            )
            .get(
              currentId,
              ...(hasProjectScope ? [scopedProjectId] : []),
            ) as any,
        )
      : null;
    const currentClass = (currentNode?.classLabel || "").toString().trim();
    const currentTags = new Set(
      Array.isArray(currentNode?.tags)
        ? currentNode.tags
            .map((tag: any) => String(tag || "").trim())
            .filter(Boolean)
        : [],
    );
    const recentClassCounts = new Map<string, number>();
    recentClassesParam.forEach((className) => {
      recentClassCounts.set(
        className,
        (recentClassCounts.get(className) || 0) + 1,
      );
    });
    const recentIdSet = new Set(recentIdsParam);

    const daysSince = (value: any) => {
      if (!value) return 365;
      const time = new Date(value).getTime();
      if (!Number.isFinite(time)) return 365;
      return Math.max(0, (Date.now() - time) / 86400000);
    };
    const tagOverlapCount = (tags: any[]) => {
      if (!currentTags.size || !Array.isArray(tags)) return 0;
      let count = 0;
      tags.forEach((tag: any) => {
        const text = String(tag || "").trim();
        if (text && currentTags.has(text)) count += 1;
      });
      return count;
    };

    const scoredNodes = Array.from(mergedRowMap.values())
      .map((row) => formatNode(row))
      .filter(
        (node) =>
          node &&
          Array.isArray(node.images) &&
          node.images.some((item: any) => String(item || "").trim()),
      )
      .map((node: any) => {
        const classLabel = String(node.classLabel || "").trim();
        const updatedDays = Math.min(
          daysSince(node.updated_at || node.created_at),
          365,
        );
        const freshnessScore = 2.4 / (1 + updatedDays / 7);
        const overlap = tagOverlapCount(node.tags || []);
        const sameClassBoost =
          currentClass && classLabel && classLabel === currentClass ? 1.7 : 0;
        const overlapBoost = Math.min(1.5, overlap * 0.45);
        const firstImage =
          Array.isArray(node.images) && node.images.length
            ? String(node.images[0] || "").trim()
            : "";
        const richnessScore =
          (firstImage ? 0.75 : 0) +
          (node.description ? 0.3 : 0) +
          (classLabel ? 0.25 : 0) +
          (Array.isArray(node.tags) && node.tags.length ? 0.3 : 0);
        const diversityPenalty = Math.min(
          1.5,
          (recentClassCounts.get(classLabel) || 0) * 0.45,
        );
        const recentPenalty = recentIdSet.has(node.id) ? 3 : 0;
        const randomJitter = Math.random() * 0.35;
        const score =
          freshnessScore +
          sameClassBoost +
          overlapBoost +
          richnessScore -
          diversityPenalty -
          recentPenalty +
          randomJitter;
        return { node, score };
      })
      .sort((a, b) => b.score - a.score);

    const samplePool = scoredNodes.slice(0, Math.max(limit * 4, 24));
    const picked: any[] = [];
    while (samplePool.length && picked.length < limit) {
      const totalWeight = samplePool.reduce(
        (sum, item) => sum + Math.max(0.05, item.score + 0.5),
        0,
      );
      let threshold = Math.random() * totalWeight;
      let pickedIndex = 0;
      for (let i = 0; i < samplePool.length; i += 1) {
        threshold -= Math.max(0.05, samplePool[i].score + 0.5);
        if (threshold <= 0) {
          pickedIndex = i;
          break;
        }
      }
      const [nextItem] = samplePool.splice(pickedIndex, 1);
      if (nextItem?.node) picked.push(nextItem.node);
    }

    return Response.json({ nodes: picked, total: total?.count || 0 });
  }

  if (url.pathname === "/api/kb/entry/single" && method === "POST") {
    try {
      const body = (await req.json()) as any;
      const targetName = (body?.targetName ?? "").toString().trim();
      if (!targetName) {
        return Response.json({ error: "缺少目标名称" }, { status: 400 });
      }

      const targetDescription = (body?.targetDescription ?? "")
        .toString()
        .trim();
      let images = normalizeMediaValues(body?.images);
      let covers = normalizeMediaValues(body?.covers);
      let videos = normalizeMediaValues(body?.videos);
      const link = (body?.link ?? "").toString().trim();
      const attributesRaw = Array.isArray(body?.attributes)
        ? body.attributes
        : [];
      const attributes = attributesRaw
        .map((attr: any) => {
          const property = (attr?.property ?? "").toString().trim();
          const values = normalizeEntryValueList(attr?.values, attr?.rawValue);
          return { property, values };
        })
        .filter((attr: { property: string; values: string[] }) => {
          return Boolean(attr.property) && attr.values.length > 0;
        });

      const summary = {
        targetId: "",
        createdNodes: 0,
        reusedNodes: 0,
        createdEdges: 0,
        reusedEdges: 0,
        createdAttributes: 0,
        updatedAttributes: 0,
        valueNodes: [] as Array<{ id: string; name: string; property: string }>,
      };

      const entityType = (body?.entityType ?? "").toString().trim();
      const targetResult = ensureNodeByName(targetName, {
        description: targetDescription,
        ...(hasProjectScope ? { projectId: scopedProjectId } : {}),
      });
      summary.targetId = targetResult.node.id;
      if (targetResult.created) summary.createdNodes += 1;
      else summary.reusedNodes += 1;
      images = await prepareImageValues(images);
      covers = await prepareImageValues(covers);
      videos = await prepareVideoValues(videos);
      let entityOntologyId: string | null = null;
      if (entityType) {
        entityOntologyId = ensureOntologyRecord(entityType);
        const entityTypeToSave = entityOntologyId || entityType;
        db.run(
          "UPDATE nodes SET type = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
          [entityTypeToSave, targetResult.node.id],
        );
        const entityClassId = ensureClassRecord(entityType);
        if (entityClassId) assignNodeClass(targetResult.node.id, entityClassId);
      }
      if (images.length || covers.length || videos.length || link) {
        const updates = [] as string[];
        const params = [] as any[];
        if (images.length) {
          updates.push("images = ?");
          params.push(JSON.stringify(images));
        }
        if (covers.length) {
          updates.push("covers = ?");
          params.push(JSON.stringify(covers));
        }
        if (videos.length) {
          updates.push("videos = ?");
          params.push(JSON.stringify(videos));
        }
        if (link) {
          updates.push("link = ?");
          params.push(link);
        }
        if (updates.length) {
          params.push(targetResult.node.id);
          db.run(
            `UPDATE nodes SET ${updates.join(", ")}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
            params,
          );
        }
      }

      const targetNameLower = targetName.toLowerCase();
      for (const attr of attributes) {
        const propertyLabel = attr.property;
        const propertyKey =
          canonicalizePropertyKey(propertyLabel) || propertyLabel;
        const propertyRecord = ensurePropertyRecord(
          propertyKey,
          propertyLabel,
          undefined,
          hasProjectScope ? { projectId: scopedProjectId } : {},
        );
        const propertyId = (propertyRecord.id || propertyKey || "")
          .toString()
          .trim();
        if (!propertyId) continue;
        if (entityOntologyId) {
          linkOntologyProperty(entityOntologyId, propertyId);
        }

        const entityAttributeValues: EntityAttributeValue[] = [];
        for (const rawValue of attr.values) {
          let normalizedValue = rawValue.toString().trim();
          let qualifier = "";
          const match = normalizedValue.match(/^(.*?)[\(（](.*?)[\)）]$/);
          if (match) {
            normalizedValue = match[1].trim();
            qualifier = match[2].trim();
          }

          if (!normalizedValue) continue;
          if (normalizedValue.toLowerCase() === targetNameLower) continue;
          const valueResult = ensureNodeByName(
            normalizedValue,
            hasProjectScope ? { projectId: scopedProjectId } : {},
          );
          if (valueResult.created) summary.createdNodes += 1;
          else summary.reusedNodes += 1;
          summary.valueNodes.push({
            id: valueResult.node.id,
            name: valueResult.node.name,
            property: propertyLabel,
          });
          const numericId = Number(valueResult.node.id);
          entityAttributeValues.push({
            "entity-type": "item",
            id: valueResult.node.id.toString(),
            ...(Number.isFinite(numericId) ? { "numeric-id": numericId } : {}),
            label_zh: valueResult.node.name,
            label: valueResult.node.name,
            name: valueResult.node.name,
            qualifier: qualifier || undefined,
          });
        }

        let attributeChanges = { created: false, updated: false };
        if (entityAttributeValues.length) {
          attributeChanges = ensureAttributeRecord(
            targetResult.node.id,
            propertyId,
            entityAttributeValues,
            { datatype: "wikibase-entityid" },
          );
        } else if (attr.values.length) {
          attributeChanges = ensureAttributeRecord(
            targetResult.node.id,
            propertyId,
            attr.values,
            {
              datatype: "string",
            },
          );
        }
        syncPropertyTypeForNode(propertyId, targetResult.node.id);
        if (attributeChanges.created) summary.createdAttributes += 1;
        if (attributeChanges.updated) summary.updatedAttributes += 1;
      }

      const formattedTarget = formatNode(
        db.query("SELECT * FROM nodes WHERE id = ?").get(summary.targetId),
      );
      return Response.json({ ok: true, target: formattedTarget, summary });
    } catch (err) {
      console.error(err);
      return new Response("Single entry import failed", { status: 500 });
    }
  }

  if (url.pathname === "/api/kb/entry/batch" && method === "POST") {
    try {
      const body = (await req.json()) as any;
      const mode = (body?.mode ?? "entity").toString().trim();
      const rows = Array.isArray(body?.rows) ? body.rows : [];
      const taskId = (body?.task_id ?? "").toString().trim();
      if (!rows.length) {
        return Response.json({ error: "没有可导入的数据" }, { status: 400 });
      }
      const total = rows.length;

      const stream = new ReadableStream({
        async start(controller) {
          const encoder = new TextEncoder();
          const send = (data: any) => {
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(data)}\n\n`),
            );
          };

          const totals = {
            imported: 0,
            createdNodes: 0,
            reusedNodes: 0,
            createdEdges: 0,
            errors: [] as string[],
          };

          for (let i = 0; i < rows.length; i++) {
            try {
              if (mode === "relation") {
                const row = rows[i];
                const headName = (row?.head ?? "").toString().trim();
                const relationType = (row?.relation ?? "").toString().trim();
                const tailName = (row?.tail ?? "").toString().trim();
                const headTypeName = (row?.head_type ?? "").toString().trim();
                const tailTypeName = (row?.tail_type ?? "").toString().trim();
                const qualifier = (row?.qualifier ?? "").toString().trim();
                if (!headName || !tailName) {
                  totals.errors.push(`第 ${i + 1} 行缺少头实体或尾实体`);
                  send({
                    type: "progress",
                    current: i + 1,
                    total,
                    errors: totals.errors.length,
                  });
                  continue;
                }
                const relation = relationType || "related";
                const headResult = ensureNodeByName(
                  headName,
                  hasProjectScope ? { projectId: scopedProjectId } : {},
                );
                if (headResult.created) totals.createdNodes += 1;
                else totals.reusedNodes += 1;
                const tailResult = ensureNodeByName(
                  tailName,
                  hasProjectScope ? { projectId: scopedProjectId } : {},
                );
                if (tailResult.created) totals.createdNodes += 1;
                else totals.reusedNodes += 1;
                const propRec = ensurePropertyRecord(
                  relation,
                  relation,
                  undefined,
                  hasProjectScope ? { projectId: scopedProjectId } : {},
                );
                const propId = propRec.id || relation;
                const entityValue: EntityAttributeValue = {
                  "entity-type": "item",
                  id: tailResult.node.id.toString(),
                  label: tailResult.node.name,
                  label_zh: tailResult.node.name,
                  ...(qualifier ? { qualifier } : {}),
                };
                const attrChanges = ensureAttributeRecord(
                  headResult.node.id,
                  propId,
                  [entityValue],
                  { datatype: "wikibase-entityid" },
                );
                ensureRelationSchema(
                  headResult.node.id,
                  headTypeName,
                  propId,
                  tailResult.node.id,
                  tailTypeName,
                );
                syncPropertyTypeForNode(propId, headResult.node.id);
                if (attrChanges.created) totals.createdEdges += 1;
                totals.imported += 1;
              } else {
                const payload = rows[i];
                const targetName = (payload?.targetName ?? "")
                  .toString()
                  .trim();
                if (!targetName) {
                  totals.errors.push(`第 ${i + 1} 行缺少名称`);
                  send({
                    type: "progress",
                    current: i + 1,
                    total,
                    errors: totals.errors.length,
                  });
                  continue;
                }
                const targetDescription = (payload?.targetDescription ?? "")
                  .toString()
                  .trim();
                const categoriesRaw = Array.isArray(payload?.categories)
                  ? payload.categories
                  : [];
                const attributesRaw = Array.isArray(payload?.attributes)
                  ? payload.attributes
                  : [];
                const attributes = attributesRaw
                  .map((attr: any) => {
                    const property = (attr?.property ?? "").toString().trim();
                    const values = normalizeEntryValueList(
                      attr?.values,
                      attr?.rawValue,
                    );
                    return { property, values };
                  })
                  .filter(
                    (attr: { property: string; values: string[] }) =>
                      Boolean(attr.property) && attr.values.length > 0,
                  );

                const targetResult = ensureNodeByName(targetName, {
                  description: targetDescription,
                  ...(hasProjectScope ? { projectId: scopedProjectId } : {}),
                });
                if (targetResult.created) totals.createdNodes += 1;
                else totals.reusedNodes += 1;

                const targetNameLower = targetName.toLowerCase();
                for (const attr of attributes) {
                  const propertyLabel = attr.property;
                  const propertyKey =
                    canonicalizePropertyKey(propertyLabel) || propertyLabel;
                  const propertyRecord = ensurePropertyRecord(
                    propertyKey,
                    propertyLabel,
                    undefined,
                    hasProjectScope ? { projectId: scopedProjectId } : {},
                  );
                  const propertyId = (propertyRecord.id || propertyKey || "")
                    .toString()
                    .trim();
                  if (!propertyId) continue;
                  const entityType = (payload?.entityType ?? "")
                    .toString()
                    .trim();
                  if (entityType) {
                    const classId = ensureClassRecord(entityType);
                    if (classId) assignNodeClass(targetResult.node.id, classId);
                    const ontologyId = ensureOntologyRecord(entityType);
                    if (ontologyId)
                      linkOntologyProperty(ontologyId, propertyId);
                  }
                  const entityAttributeValues: EntityAttributeValue[] = [];
                  for (const rawValue of attr.values) {
                    let normalizedValue = rawValue.toString().trim();
                    let qualifier = "";
                    const match = normalizedValue.match(
                      /^(.*?)[\(（](.*?)[\)）]$/,
                    );
                    if (match) {
                      normalizedValue = match[1].trim();
                      qualifier = match[2].trim();
                    }
                    if (!normalizedValue) continue;
                    if (normalizedValue.toLowerCase() === targetNameLower)
                      continue;
                    const valueResult = ensureNodeByName(
                      normalizedValue,
                      hasProjectScope ? { projectId: scopedProjectId } : {},
                    );
                    if (valueResult.created) totals.createdNodes += 1;
                    else totals.reusedNodes += 1;
                    const numericId = Number(valueResult.node.id);
                    entityAttributeValues.push({
                      "entity-type": "item",
                      id: valueResult.node.id.toString(),
                      ...(Number.isFinite(numericId)
                        ? { "numeric-id": numericId }
                        : {}),
                      label_zh: valueResult.node.name,
                      label: valueResult.node.name,
                      name: valueResult.node.name,
                      qualifier: qualifier || undefined,
                    });
                  }
                  let attributeChanges = { created: false, updated: false };
                  if (entityAttributeValues.length) {
                    attributeChanges = ensureAttributeRecord(
                      targetResult.node.id,
                      propertyId,
                      entityAttributeValues,
                      { datatype: "wikibase-entityid" },
                    );
                  } else if (attr.values.length) {
                    attributeChanges = ensureAttributeRecord(
                      targetResult.node.id,
                      propertyId,
                      attr.values,
                      { datatype: "string" },
                    );
                  }
                  syncPropertyTypeForNode(propertyId, targetResult.node.id);
                  if (attributeChanges.created) totals.createdEdges += 1;
                }

                // Update extra fields (type, description, aliases, tags, media)
                const targetId = targetResult.node.id;
                let imageValues = normalizeMediaValues(payload.images);
                let coverValues = normalizeMediaValues(payload.covers);
                let videoValues = normalizeMediaValues(payload.videos);
                const linkValue = payload.link
                  ? String(payload.link).trim()
                  : "";
                imageValues = await prepareImageValues(imageValues);
                coverValues = await prepareImageValues(coverValues);
                videoValues = await prepareVideoValues(videoValues);
                if (
                  payload.entityType ||
                  payload.targetDescription ||
                  (Array.isArray(payload.aliases) && payload.aliases.length) ||
                  (Array.isArray(payload.tags) && payload.tags.length) ||
                  imageValues.length ||
                  coverValues.length ||
                  videoValues.length ||
                  linkValue
                ) {
                  const updateFields: any = {};
                  let entityTypeToSave: string | null = null;
                  if (payload.entityType) {
                    const ontologyId = ensureOntologyRecord(payload.entityType);
                    entityTypeToSave = ontologyId || payload.entityType;
                    updateFields.type = entityTypeToSave;
                  }
                  if (payload.targetDescription)
                    updateFields.description = payload.targetDescription;
                  if (Array.isArray(payload.aliases))
                    updateFields.aliases = JSON.stringify(payload.aliases);
                  if (Array.isArray(payload.tags))
                    updateFields.tags = JSON.stringify(payload.tags);
                  if (imageValues.length)
                    updateFields.images = JSON.stringify(imageValues);
                  if (coverValues.length)
                    updateFields.covers = JSON.stringify(coverValues);
                  if (videoValues.length)
                    updateFields.videos = JSON.stringify(videoValues);
                  if (linkValue) updateFields.link = linkValue;
                  const setClauses = Object.keys(updateFields)
                    .map((k) => `${k} = ?`)
                    .join(", ");
                  if (setClauses) {
                    db.run(
                      `UPDATE nodes SET ${setClauses}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
                      [...Object.values(updateFields), targetId],
                    );
                  }
                  if (payload.entityType) {
                    const classId = ensureClassRecord(payload.entityType);
                    if (classId) assignNodeClass(targetId, classId);
                  }
                }
                if (categoriesRaw.length) {
                  for (const categoryValue of categoriesRaw) {
                    const categoryName = (categoryValue || "")
                      .toString()
                      .trim();
                    if (!categoryName) continue;
                    const classId = ensureClassRecord(categoryName);
                    if (classId) assignNodeClass(targetId, classId);
                  }
                }

                totals.imported += 1;
              }
            } catch (rowErr: any) {
              totals.errors.push(
                `第 ${i + 1} 行: ${rowErr?.message || rowErr}`,
              );
            }
            send({
              type: "progress",
              current: i + 1,
              total,
              errors: totals.errors.length,
            });
          }

          send({ type: "done", summary: totals });
          if (taskId) {
            try {
              db.run(
                `UPDATE entry_tasks
                 SET last_imported_at = CURRENT_TIMESTAMP,
                     last_import_summary = ?,
                     updated_at = CURRENT_TIMESTAMP
                 WHERE id = ?
                   AND ${entryTaskScopeClause("")}`,
                [JSON.stringify(totals), taskId, ...entryTaskScopeParams()],
              );
            } catch (taskErr) {
              console.warn("update entry task import summary failed", taskErr);
            }
          }
          controller.close();
        },
      });

      return new Response(stream, {
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        },
      });
    } catch (err) {
      console.error(err);
      return new Response("Batch import failed", { status: 500 });
    }
  }

  if (url.pathname === "/api/kb/fetch" && method === "POST") {
    try {
      const body = (await req.json()) as any;
      const targetUrl = String(body?.url || "").trim();
      if (!targetUrl) {
        return Response.json({ error: "Missing url" }, { status: 400 });
      }
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(targetUrl);
      } catch {
        return Response.json({ error: "Invalid URL" }, { status: 400 });
      }
      if (!["http:", "https:"].includes(parsedUrl.protocol)) {
        return Response.json(
          { error: "Only http(s) URLs are allowed" },
          { status: 400 },
        );
      }
      const forbiddenHosts = [
        "localhost",
        "127.0.0.1",
        "::1",
        "[::1]",
        "0.0.0.0",
      ];
      if (forbiddenHosts.includes(parsedUrl.hostname)) {
        return Response.json(
          { error: "Localhost and loopback addresses are not allowed" },
          { status: 400 },
        );
      }
      const resp = await fetch(parsedUrl.toString(), {
        method: "GET",
        headers: {
          Accept: "application/json",
        },
      });
      const contentType =
        resp.headers.get("content-type") || "application/json";
      const bodyText = await resp.text();
      return new Response(bodyText, {
        status: resp.status,
        headers: {
          "Content-Type": contentType,
        },
      });
    } catch (err) {
      console.error(err);
      return Response.json(
        { error: "Failed to fetch remote URL" },
        { status: 500 },
      );
    }
  }

  if (url.pathname === "/api/kb/wikidata/sparql" && method === "POST") {
    try {
      const body = (await req.json()) as any;
      const query = String(body?.query || "").trim();
      if (!query) {
        return Response.json(
          { error: "Missing SPARQL query" },
          { status: 400 },
        );
      }
      if (query.length > 100_000) {
        return Response.json(
          { error: "SPARQL query is too large" },
          { status: 413 },
        );
      }
      const queryWithoutComments = query
        .split(/\r?\n/)
        .filter((line) => !/^\s*#/.test(line))
        .join("\n");
      if (
        !/^\s*(?:(?:PREFIX|BASE)\s+[^\r\n]+\s*)*SELECT\b/i.test(
          queryWithoutComments,
        )
      ) {
        return Response.json({ error: "仅支持 SELECT 查询" }, { status: 400 });
      }
      const cacheKey = `${WIKIDATA_SPARQL_ENDPOINT}\n${query}`;
      const cached = wikidataQueryCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return new Response(cached.responseText, {
          status: 200,
          headers: {
            "Content-Type": "application/sparql-results+json; charset=utf-8",
            "X-Wikidata-Cache": "HIT",
          },
        });
      }
      if (cached) wikidataQueryCache.delete(cacheKey);
      const controller = new AbortController();
      const upstreamQuery = addMissingWikidataPrefixes(query);
      const timeout = setTimeout(
        () => controller.abort(),
        WIKIDATA_REQUEST_TIMEOUT_MS,
      );
      try {
        const resp = await fetch(WIKIDATA_SPARQL_ENDPOINT, {
          method: "POST",
          signal: controller.signal,
          headers: {
            "Content-Type": "application/sparql-query; charset=utf-8",
            Accept: "application/sparql-results+json",
            "User-Agent": "KnowledgeGraphEntryImporter/1.0",
          },
          body: upstreamQuery,
        });
        const responseText = await resp.text();
        if (!resp.ok) {
          return Response.json(
            {
              error: `Wikidata 查询失败（HTTP ${resp.status}）：${responseText.slice(0, 500)}`,
            },
            { status: resp.status },
          );
        }
        if (wikidataQueryCache.size >= WIKIDATA_CACHE_MAX_ENTRIES) {
          const oldestKey = wikidataQueryCache.keys().next().value;
          if (oldestKey) wikidataQueryCache.delete(oldestKey);
        }
        wikidataQueryCache.set(cacheKey, {
          expiresAt: Date.now() + WIKIDATA_CACHE_TTL_MS,
          responseText,
        });
        return new Response(responseText, {
          status: 200,
          headers: {
            "Content-Type": "application/sparql-results+json; charset=utf-8",
            "X-Wikidata-Cache": "MISS",
          },
        });
      } finally {
        clearTimeout(timeout);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err || "");
      const timedOut = /abort/i.test(message);
      return Response.json(
        {
          error: timedOut
            ? `无法在 ${Math.round(WIKIDATA_REQUEST_TIMEOUT_MS / 1000)} 秒内连接 Wikidata 查询服务，请检查服务器网络，或配置 WIKIDATA_SPARQL_ENDPOINT`
            : `Wikidata 查询失败：${message}`,
          endpoint: WIKIDATA_SPARQL_ENDPOINT,
        },
        { status: timedOut ? 504 : 500 },
      );
    }
  }

  if (url.pathname === "/api/kb/entry/relations" && method === "POST") {
    try {
      const body = (await req.json()) as any;
      const rows = Array.isArray(body?.rows) ? body.rows : [];
      if (!rows.length) {
        return Response.json(
          { error: "没有可导入的关系数据" },
          { status: 400 },
        );
      }

      const results = {
        imported: 0,
        createdNodes: 0,
        reusedNodes: 0,
        createdEdges: 0,
        errors: [] as string[],
      };

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const headName = (row?.head ?? "").toString().trim();
        const relationType = (row?.relation ?? "").toString().trim();
        const tailName = (row?.tail ?? "").toString().trim();
        const headTypeName = (row?.head_type ?? "").toString().trim();
        const tailTypeName = (row?.tail_type ?? "").toString().trim();
        const qualifier = (row?.qualifier ?? "").toString().trim();

        if (!headName || !tailName) {
          results.errors.push(`第 ${i + 1} 行缺少头实体或尾实体`);
          continue;
        }

        const relation = relationType || "related";

        const headResult = ensureNodeByName(
          headName,
          hasProjectScope ? { projectId: scopedProjectId } : {},
        );
        if (headResult.created) results.createdNodes += 1;
        else results.reusedNodes += 1;

        const tailResult = ensureNodeByName(
          tailName,
          hasProjectScope ? { projectId: scopedProjectId } : {},
        );
        if (tailResult.created) results.createdNodes += 1;
        else results.reusedNodes += 1;

        const propRec = ensurePropertyRecord(
          relation,
          relation,
          undefined,
          hasProjectScope ? { projectId: scopedProjectId } : {},
        );
        const propId = propRec.id || relation;

        const entityValue: EntityAttributeValue = {
          "entity-type": "item",
          id: tailResult.node.id.toString(),
          label: tailResult.node.name,
          label_zh: tailResult.node.name,
          ...(qualifier ? { qualifier } : {}),
        };

        const attrChanges = ensureAttributeRecord(
          headResult.node.id,
          propId,
          [entityValue],
          { datatype: "wikibase-entityid" },
        );
        ensureRelationSchema(
          headResult.node.id,
          headTypeName,
          propId,
          tailResult.node.id,
          tailTypeName,
        );
        syncPropertyTypeForNode(propId, headResult.node.id);

        if (attrChanges.created) results.createdEdges += 1;
        results.imported += 1;
      }

      return Response.json({ ok: true, summary: results });
    } catch (err) {
      console.error(err);
      return new Response("Relation batch import failed", { status: 500 });
    }
  }

  if (url.pathname === "/api/kb/upload-video" && method === "POST") {
    try {
      const formData = await req.formData();
      const file = formData.get("file") as File | null;
      if (!file) {
        return new Response("No file uploaded", { status: 400 });
      }
      const ext = file.name.split(".").pop()?.toLowerCase() || "mp4";
      const allowedExts = ["mp4", "webm", "avi", "mkv", "ogg", "mpeg"];
      if (!allowedExts.includes(ext)) {
        return new Response("Invalid video file type", { status: 400 });
      }
      const maxSize = 5000 * 1024 * 1024;
      if (typeof file.size === "number" && file.size > maxSize) {
        return new Response("视频文件过大，请上传不超过 5000MB 的视频。", {
          status: 413,
        });
      }
      const filename = `${crypto.randomUUID()}.${ext}`;
      const filePath = resolve(NODE_VIDEO_UPLOADS_DIR, filename);
      const arrayBuffer = await file.arrayBuffer();
      writeFileSync(filePath, Buffer.from(arrayBuffer));
      const fileUrl = `/static/uploads/${appFolder}/node-videos/${filename}`;
      return Response.json({ ok: true, url: fileUrl });
    } catch (e) {
      console.error(e);
      return new Response("Error uploading video", { status: 500 });
    }
  }

  if (url.pathname === "/api/kb/upload-pdf" && method === "POST") {
    try {
      const formData = await req.formData();
      const file = formData.get("file") as File | null;
      if (!file) {
        return new Response("No file uploaded", { status: 400 });
      }
      const fileUrl = await savePdfFile(file);
      return Response.json({ ok: true, url: fileUrl });
    } catch (e) {
      console.error(e);
      return new Response("Error uploading pdf", { status: 500 });
    }
  }

  if (url.pathname === "/api/kb/upload-image" && method === "POST") {
    try {
      const formData = await req.formData();
      const file = formData.get("file") as File | null;
      if (!file) {
        return new Response("No file uploaded", { status: 400 });
      }
      try {
        const asset = await saveImageAsset(file, NODE_IMAGE_UPLOADS_DIR, `/static/uploads/${appFolder}/node-images`);
        return Response.json({ ok: true, ...asset });
      } catch (error) { return Response.json({ error: String(error) }, { status: 400 }); }
    } catch (e) {
      console.error(e);
      return new Response("Error uploading image", { status: 500 });
    }
  }

  if (["/api/kb/entity/import", "/api/kb/entity/import-wikidata"].includes(url.pathname) && method === "POST") {
    let localizedFiles: string[] = [];
    try {
      const payload = await req.json();
      const input = url.pathname.endsWith("import-wikidata") ? await fetchWikidataEntity(payload.id) : payload;
      const localized = await localizeEntityImportMedia(input, scopedProjectId);
      localizedFiles = localized.files;
      const result = importEntity(db, localized.input, scopedProjectId);
      return Response.json({ ok: true, ...result, filesLocalized: localizedFiles.length });
    } catch (error) {
      cleanupLocalizedEntityImport(localizedFiles);
      if (error instanceof EntityImportError || error instanceof SyntaxError) {
        return Response.json({ error: error.message || "JSON 文件格式无效" }, { status: 400 });
      }
      console.error("entity import failed", error);
      return Response.json({ error: "实体导入失败" }, { status: 500 });
    }
  }

  if (url.pathname === "/api/kb/nodes" && method === "POST") {
    if (!getKnowledgeUser(req)) {
      return Response.json({ error: "请先登录" }, { status: 401 });
    }
    try {
      const body = (await req.json()) as any;
      if (body.mapCategoryToOntology === true) {
        if (!Array.isArray(body.categoryIds) || body.categoryIds.some((id: unknown) => typeof id !== 'string')) return Response.json({error:'分类列表无效'},{status:400});
        delete body.type; body.typeId = null;
        if (body.categoryIds.length) {
          const placeholders = body.categoryIds.map(() => '?').join(',');
          const row = db.query(`SELECT n.type, COUNT(DISTINCT n.id) AS uses FROM nodes n
            JOIN entity_classes ec ON ec.entity_id=n.id JOIN ontologies o ON o.id=n.type
            WHERE ec.class_id IN (${placeholders}) AND n.project_id IS ? AND o.project_id IS ?
            GROUP BY n.type ORDER BY uses DESC,n.type ASC LIMIT 1`).get(...body.categoryIds,scopedProjectId,scopedProjectId) as any;
          body.typeId = row?.type || null;
        }
      }
      const taxonomy = normalizeEntityTaxonomy(body);
      const taxonomyError = validateCanonicalTaxonomy(body, taxonomy);
      if (taxonomyError) return taxonomyError;
      let id = body.id;
      if (!id) id = getNextNumericNodeId();
      id = id.toString();
      const name =
        body.name !== undefined && body.name !== null
          ? String(body.name).trim()
          : "";
      const type = taxonomy.hasType ? taxonomy.typeId : null;
      const desc = body.description || "";
      const aliases = JSON.stringify(body.aliases || []);
      const tags = JSON.stringify(taxonomy.tags);
      const mentions =
        body.mentions && typeof body.mentions === "object" ? body.mentions : {};
      const dataJson = JSON.stringify({ mentions });
      let images = normalizeMediaValues(body?.images);
      let covers = normalizeMediaValues(body?.covers);
      let link = body.link != null ? String(body.link).trim() : "";
      let pdf = normalizePdfValue(body.pdf);
      let videos = normalizeMediaValues(body?.videos);

      images = await prepareImageValues(images);
      covers = await prepareImageValues(covers);
      videos = await prepareVideoValues(videos);

      db.run(
        "INSERT INTO nodes (id, name, type, description, aliases, tags, data, images, covers, link, pdf, videos, project_id, visibility) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
          id,
          name,
          type,
          desc,
          aliases,
          tags,
          dataJson,
          JSON.stringify(images),
          JSON.stringify(covers),
          link,
          pdf,
          JSON.stringify(videos),
          scopedProjectId,
          body.visibility === 'private' ? 'private' : 'public',
        ],
      );

      const publishingUser = knowledgeContext.getStore()?.user;
      if (publishingUser?.id) db.run('UPDATE nodes SET publisher_user_id=? WHERE id=?', [publishingUser.id, id]);

      if (taxonomy.hasCategories) {
        for (const categoryValue of taxonomy.categoryIds) {
          const classId = ensureClassRecord(categoryValue);
          if (classId) {
            assignNodeClass(id, classId);
          }
        }
      }

      let autoMentionSummary: any = null;
      try {
        const mentionText = [name, desc].filter(Boolean).join("\n");
        autoMentionSummary = autoCreateRelationsFromMentions(
          id,
          mentionText,
          mentions as Record<string, any>,
          [],
        );
      } catch (err) {
        console.warn("autoCreateRelationsFromMentions(create) failed", err);
      }

      const newNode = hasProjectScope
        ? db
            .query(`SELECT * FROM nodes WHERE id = ? AND ${scopedClause()}`)
            .get(id, scopedProjectId)
        : db.query("SELECT * FROM nodes WHERE id = ?").get(id);
      return Response.json({
        ok: true,
        node: formatNode(newNode),
        autoMentionSummary,
      });
    } catch (e) {
      console.error(e);
      if (e instanceof TypeError || e instanceof RangeError) {
        return Response.json({ error: e.message }, { status: 400 });
      }
      return new Response("Error creating node", { status: 500 });
    }
  }

  if (url.pathname === "/api/kb/nodes/update" && method === "POST") {
    if (!getKnowledgeUser(req)) {
      return Response.json({ error: "请先登录" }, { status: 401 });
    }
    try {
      const body = (await req.json()) as any;
      const taxonomy = normalizeEntityTaxonomy(body);
      const taxonomyError = validateCanonicalTaxonomy(body, taxonomy);
      if (taxonomyError) return taxonomyError;
      let id = body.id;
      if (!id) return new Response("Missing id", { status: 400 });
      if (typeof id === "string" && id.startsWith("entity/")) {
        id = id.slice("entity/".length);
      }

      const updates: string[] = ['updated_by_user_id = ?'];
      const params: any[] = [getKnowledgeUser(req).id];
      if (body.visibility !== undefined) {
        updates.push('visibility = ?');
        params.push(body.visibility === 'private' ? 'private' : 'public');
      }

      if (body.name !== undefined) {
        updates.push("name = ?");
        params.push(body.name);
      }
      if (body.description !== undefined) {
        updates.push("description = ?");
        params.push(body.description);
      }
      if (body.aliases !== undefined) {
        updates.push("aliases = ?");
        params.push(JSON.stringify(body.aliases));
      }
      if (taxonomy.hasTags) {
        updates.push("tags = ?");
        params.push(JSON.stringify(taxonomy.tags));
      }
      if (body.key_points !== undefined) {
        const points = body.key_points;
        if (!points || typeof points !== 'object' || Array.isArray(points) || Object.entries(points).some(([lang,items]) => !['zh','en'].includes(lang) || !Array.isArray(items) || items.length > 30 || items.some(item => typeof item !== 'string' || item.length > 2000))) return Response.json({error:'要点格式无效'},{status:400});
        const existing = db.query(`SELECT data FROM nodes WHERE id = ?${hasProjectScope ? ' AND project_id = ?' : ''}`).get(...(hasProjectScope ? [id,scopedProjectId] : [id])) as any;
        let data: any = {}; try { data = JSON.parse(existing?.data || '{}'); } catch {}
        updates.push('data = ?'); params.push(JSON.stringify({...data,key_points:{...data.key_points,...points}}));
      }
      if (body.mentions !== undefined) {
        let existingData: Record<string, any> = {};
        try {
          const existingNode = hasProjectScope
            ? db
                .query(
                  `SELECT data FROM nodes WHERE id = ? AND ${scopedClause()}`,
                )
                .get(id, scopedProjectId)
            : db.query("SELECT data FROM nodes WHERE id = ?").get(id);
          existingData = existingNode?.data
            ? JSON.parse(existingNode.data)
            : {};
        } catch {}
        const mentionPayload =
          body.mentions && typeof body.mentions === "object"
            ? body.mentions
            : {};
        updates.push("data = ?");
        params.push(
          JSON.stringify({ ...existingData, mentions: mentionPayload }),
        );
      }
      if (body.relationGraphSnapshot !== undefined) {
        let existingData: Record<string, any> = {};
        try {
          const existingNode = hasProjectScope
            ? db
                .query(
                  `SELECT data FROM nodes WHERE id = ? AND ${scopedClause()}`,
                )
                .get(id, scopedProjectId)
            : db.query("SELECT data FROM nodes WHERE id = ?").get(id);
          existingData = existingNode?.data
            ? JSON.parse(existingNode.data)
            : {};
        } catch {}
        const nextSnapshot =
          body.relationGraphSnapshot &&
          typeof body.relationGraphSnapshot === "object"
            ? body.relationGraphSnapshot
            : null;
        updates.push("data = ?");
        params.push(
          JSON.stringify({
            ...existingData,
            _relationGraphSnapshot: nextSnapshot,
          }),
        );
      }
      if (taxonomy.hasCategories) {
        db.run("DELETE FROM entity_classes WHERE entity_id = ?", [id]);
        for (const categoryValue of taxonomy.categoryIds) {
          const classId = ensureClassRecord(categoryValue);
          if (classId) {
            assignNodeClass(id, classId);
          }
        }
      }
      if (taxonomy.hasType) {
        updates.push("type = ?");
        params.push(taxonomy.typeId);
      }
      let pairedVideoCoverAppendHandled = false;
      if (
        body.appendVideos === true &&
        body.appendCovers === true &&
        body.videos !== undefined &&
        body.covers !== undefined
      ) {
        const incomingVideos = await prepareVideoValues(
          normalizeMediaValues(body.videos, {
            preserveEmptySlots: true,
            dedupe: false,
          }),
          { preserveEmptySlots: true },
        );
        const incomingCovers = await prepareImageValues(
          normalizeMediaValues(body.covers, {
            preserveEmptySlots: true,
            dedupe: false,
          }),
          { preserveEmptySlots: true },
        );
        // Read both columns after async media preparation, then merge and write
        // them together so their positional relationship cannot drift.
        const existingRow = hasProjectScope
          ? (db
              .query(
                `SELECT videos, covers FROM nodes WHERE id = ? AND ${scopedClause()}`,
              )
              .get(id, scopedProjectId) as any)
          : (db
              .query("SELECT videos, covers FROM nodes WHERE id = ?")
              .get(id) as any);
        const paired = appendVideoCoverPairs(
          normalizeMediaValues(existingRow?.videos, {
            preserveEmptySlots: true,
            dedupe: false,
          }),
          normalizeMediaValues(existingRow?.covers, {
            preserveEmptySlots: true,
            dedupe: false,
          }),
          incomingVideos,
          incomingCovers,
        );
        updates.push("covers = ?", "videos = ?");
        params.push(JSON.stringify(paired.covers), JSON.stringify(paired.videos));
        pairedVideoCoverAppendHandled = true;
      }
      if (body.images !== undefined) {
        let imageValues = await prepareImageValues(
          normalizeMediaValues(body.images),
        );
        if (body.appendImages === true) {
          const existingRow = hasProjectScope
            ? (db.query(`SELECT images FROM nodes WHERE id = ? AND ${scopedClause()}`).get(id, scopedProjectId) as any)
            : (db.query("SELECT images FROM nodes WHERE id = ?").get(id) as any);
          imageValues = Array.from(new Set([...normalizeMediaValues(existingRow?.images), ...imageValues]));
        }
        updates.push("images = ?");
        params.push(JSON.stringify(imageValues));
      }
      if (body.covers !== undefined && !pairedVideoCoverAppendHandled) {
        let incomingCoverValues = Array.isArray(body.covers)
          ? normalizeMediaValues(body.covers, {
              preserveEmptySlots: true,
              dedupe: false,
            })
          : normalizeMediaValues(body.covers);
        if (body.appendCovers === true) {
          const existingRow = hasProjectScope
            ? (db
                .query(
                  `SELECT covers FROM nodes WHERE id = ? AND ${scopedClause()}`,
                )
                .get(id, scopedProjectId) as any)
            : (db
                .query("SELECT covers FROM nodes WHERE id = ?")
                .get(id) as any);
          const existingCoverValues = normalizeMediaValues(
            existingRow?.covers,
            {
              preserveEmptySlots: true,
              dedupe: false,
            },
          );
          incomingCoverValues = mergeMediaValues(
            existingCoverValues,
            incomingCoverValues,
            {
              preserveEmptySlots: true,
            },
          );
        }
        const coverValues = await prepareImageValues(incomingCoverValues, {
          preserveEmptySlots: true,
        });
        updates.push("covers = ?");
        params.push(JSON.stringify(coverValues));
      }
      if (body.link !== undefined && body.link !== null) {
        updates.push("link = ?");
        params.push(body.link ? String(body.link).trim() : "");
      }
      if (body.pdf !== undefined) {
        updates.push("pdf = ?");
        params.push(normalizePdfValue(body.pdf));
      }
      if (body.videos !== undefined && !pairedVideoCoverAppendHandled) {
        let incomingVideoValues = Array.isArray(body.videos)
          ? normalizeMediaValues(body.videos, {
              preserveEmptySlots: true,
              dedupe: false,
            })
          : normalizeMediaValues(body.videos);
        if (body.appendVideos === true) {
          const existingRow = hasProjectScope
            ? (db
                .query(
                  `SELECT videos FROM nodes WHERE id = ? AND ${scopedClause()}`,
                )
                .get(id, scopedProjectId) as any)
            : (db
                .query("SELECT videos FROM nodes WHERE id = ?")
                .get(id) as any);
          const existingVideoValues = normalizeMediaValues(
            existingRow?.videos,
            {
              preserveEmptySlots: true,
              dedupe: false,
            },
          );
          incomingVideoValues = mergeMediaValues(
            existingVideoValues,
            incomingVideoValues,
            {
              preserveEmptySlots: true,
            },
          );
        }
        const videoValues = await prepareVideoValues(incomingVideoValues, {
          preserveEmptySlots: true,
        });
        updates.push("videos = ?");
        params.push(JSON.stringify(videoValues));
      }

      if (updates.length > 0) {
        params.push(id);
        const scopeSql = hasProjectScope ? ` AND ${scopedClause()}` : "";
        const setClauses = [...updates, "updated_at = CURRENT_TIMESTAMP"];
        const runUpdate = () =>
          db.run(
            `UPDATE nodes SET ${setClauses.join(", ")} WHERE id = ?${scopeSql}`,
            hasProjectScope ? [...params, scopedProjectId] : params,
          );
        try {
          runUpdate();
        } catch (err: any) {
          const msg = String(err?.message || err || "");
          if (
            updates.some((item) => item.startsWith("covers")) &&
            /no such column:\s*covers/i.test(msg)
          ) {
            try {
              db.run("ALTER TABLE nodes ADD COLUMN covers TEXT");
              runUpdate();
            } catch (retryErr) {
              throw retryErr;
            }
          } else {
            throw err;
          }
        }
      }

      const updatedNode = hasProjectScope
        ? db
            .query(`SELECT * FROM nodes WHERE id = ? AND ${scopedClause()}`)
            .get(id, scopedProjectId)
        : db.query("SELECT * FROM nodes WHERE id = ?").get(id);
      if (!updatedNode) {
        return new Response("Node not found", { status: 404 });
      }
      if (taxonomy.hasType) {
        syncAllPropertyTypesForNode(id);
      }

      let autoMentionSummary: any = null;
      try {
        const latestName = String(
          body.name !== undefined ? body.name : updatedNode?.name || "",
        ).trim();
        const latestDesc = String(
          body.description !== undefined
            ? body.description
            : updatedNode?.description || "",
        ).trim();
        const latestMentions =
          body.mentions !== undefined
            ? (body.mentions as Record<string, any>)
            : parseMentionsFromNodeData(updatedNode?.data);
        const mentionText = [latestName, latestDesc].filter(Boolean).join("\n");
        autoMentionSummary = autoCreateRelationsFromMentions(
          id,
          mentionText,
          latestMentions,
          [],
        );
      } catch (err) {
        console.warn("autoCreateRelationsFromMentions(update) failed", err);
      }

      return Response.json({
        ok: true,
        node: formatNode(updatedNode),
        autoMentionSummary,
      });
    } catch (e) {
      console.error(e);
      if (e instanceof TypeError || e instanceof RangeError) {
        return Response.json({ error: e.message }, { status: 400 });
      }
      return new Response("Error updating node", { status: 500 });
    }
  }

  if (url.pathname === "/api/kb/nodes/engagement" && method === "POST") {
    try {
      const body = (await req.json()) as any;
      let id = (body?.id || "").toString().trim();
      if (!id) return new Response("Missing id", { status: 400 });
      if (id.startsWith("entity/")) {
        id = id.slice("entity/".length);
      }
      const action = (body?.action || "").toString().trim();

      const nodeRow = hasProjectScope
        ? (db
            .query(`SELECT * FROM nodes WHERE id = ? AND ${scopedClause()}`)
            .get(id, scopedProjectId) as any)
        : (db.query("SELECT * FROM nodes WHERE id = ?").get(id) as any);
      if (!nodeRow) {
        return new Response("Node not found", { status: 404 });
      }

      let dataObj: Record<string, any> = {};
      try {
        dataObj = nodeRow?.data ? JSON.parse(nodeRow.data) : {};
      } catch {
        dataObj = {};
      }
      if (!dataObj || typeof dataObj !== "object") dataObj = {};

      const toNonNegativeInt = (value: any) => {
        const num = Number(value);
        if (!Number.isFinite(num)) return 0;
        return Math.max(0, Math.floor(num));
      };
      const normalizeCommentList = (value: any): string[] => {
        if (Array.isArray(value)) {
          return value.map((item) => String(item || "").trim()).filter(Boolean);
        }
        if (typeof value === "string") {
          const trimmed = value.trim();
          if (!trimmed) return [];
          try {
            const parsed = JSON.parse(trimmed);
            if (Array.isArray(parsed)) {
              return parsed
                .map((item) => String(item || "").trim())
                .filter(Boolean);
            }
          } catch {}
          return trimmed
            .split(/[\n,，;；、|]+/)
            .map((item) => item.trim())
            .filter(Boolean);
        }
        return [];
      };

      const existingEngagement =
        dataObj.engagement && typeof dataObj.engagement === "object"
          ? dataObj.engagement
          : {};
      const comments = normalizeCommentList(dataObj.comments);
      const nextEngagement = {
        likes: toNonNegativeInt(existingEngagement.likes),
        comments: Math.max(
          toNonNegativeInt(existingEngagement.comments),
          comments.length,
        ),
        shares: toNonNegativeInt(existingEngagement.shares),
        commentViews: toNonNegativeInt(existingEngagement.commentViews),
      };

      if (action === "like") {
        nextEngagement.likes += 1;
      } else if (action === "share") {
        nextEngagement.shares += 1;
      } else if (action === "comment_view") {
        nextEngagement.commentViews += 1;
      } else if (action && action !== "get") {
        return Response.json({ error: "Unsupported action" }, { status: 400 });
      }

      dataObj.engagement = nextEngagement;

      const scopeSql = hasProjectScope ? ` AND ${scopedClause()}` : "";
      db.run(
        `UPDATE nodes SET data = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?${scopeSql}`,
        hasProjectScope
          ? [JSON.stringify(dataObj), id, scopedProjectId]
          : [JSON.stringify(dataObj), id],
      );

      const updatedNode = hasProjectScope
        ? (db
            .query(`SELECT * FROM nodes WHERE id = ? AND ${scopedClause()}`)
            .get(id, scopedProjectId) as any)
        : (db.query("SELECT * FROM nodes WHERE id = ?").get(id) as any);

      return Response.json({
        ok: true,
        id,
        engagement: nextEngagement,
        comments,
        node: formatNode(updatedNode),
      });
    } catch (e) {
      console.error(e);
      return new Response("Error updating engagement", { status: 500 });
    }
  }

  if (url.pathname === "/api/kb/nodes" && method === "DELETE") {
    if (!getKnowledgeUser(req)) {
      return Response.json({ error: "请先登录" }, { status: 401 });
    }
    let idParam = url.searchParams.get("id");
    if (!idParam) return new Response("Missing id", { status: 400 });
    idParam = idParam.trim();
    if (!idParam) return new Response("Missing id", { status: 400 });

    const normalizedId = idParam.startsWith("entity/")
      ? idParam.replace("entity/", "")
      : idParam;
    const prefixedId = normalizedId.startsWith("entity/")
      ? normalizedId
      : `entity/${normalizedId}`;
    const candidateIds = Array.from(
      new Set(
        [normalizedId, idParam, prefixedId].filter(
          (value) => typeof value === "string" && value.trim(),
        ),
      ),
    );

    if (!candidateIds.length) {
      return new Response("Missing id", { status: 400 });
    }

    const placeholders = candidateIds.map(() => "?").join(",");
    const scopedIds = hasProjectScope
      ? (
          db
            .query(
              `SELECT id FROM nodes WHERE id IN (${placeholders}) AND ${scopedClause()}`,
            )
            .all(...candidateIds, scopedProjectId) as any[]
        ).map((row) => row.id)
      : candidateIds;
    if (!scopedIds.length) return Response.json({ success: true });
    const scopedPlaceholders = scopedIds.map(() => "?").join(",");
    db.run(
      `DELETE FROM attributes WHERE node_id IN (${scopedPlaceholders})`,
      scopedIds,
    );
    db.run(
      `DELETE FROM entity_classes WHERE entity_id IN (${scopedPlaceholders})`,
      scopedIds,
    );
    db.run(`DELETE FROM nodes WHERE id IN (${scopedPlaceholders})`, scopedIds);

    return Response.json({ success: true });
  }

  if (url.pathname === "/api/kb/nodes/clear" && method === "DELETE") {
    const nodeCount = hasProjectScope
      ? (db
          .query(`SELECT COUNT(*) as count FROM nodes WHERE ${scopedClause()}`)
          .get(scopedProjectId) as any)
      : (db.query("SELECT COUNT(*) as count FROM nodes").get() as any);
    const total = nodeCount?.count || 0;

    if (hasProjectScope) {
      db.run(
        `DELETE FROM attributes WHERE node_id IN (SELECT id FROM nodes WHERE ${scopedClause()})`,
        [scopedProjectId],
      );
      db.run(
        `DELETE FROM entity_classes WHERE entity_id IN (SELECT id FROM nodes WHERE ${scopedClause()})`,
        [scopedProjectId],
      );
      db.run(`DELETE FROM nodes WHERE ${scopedClause()}`, [scopedProjectId]);
    } else {
      db.run("DELETE FROM attributes");
      db.run("DELETE FROM entity_classes");
      db.run("DELETE FROM nodes");
    }

    return Response.json({ success: true, deleted: total });
  }

  if (url.pathname === "/api/kb/relations/clear" && method === "DELETE") {
    let deleted = 0;
    if (hasProjectScope) {
      const result = db
        .query(
          `SELECT COUNT(*) as count FROM attributes WHERE datatype = 'wikibase-entityid' AND node_id IN (SELECT id FROM nodes WHERE ${scopedClause()})`,
        )
        .get(scopedProjectId) as any;
      deleted = result?.count || 0;
      db.run(
        `DELETE FROM attributes WHERE datatype = 'wikibase-entityid' AND node_id IN (SELECT id FROM nodes WHERE ${scopedClause()})`,
        [scopedProjectId],
      );
    } else {
      const result = db
        .query(
          "SELECT COUNT(*) as count FROM attributes WHERE datatype = 'wikibase-entityid'",
        )
        .get() as any;
      deleted = result?.count || 0;
      db.run("DELETE FROM attributes WHERE datatype = 'wikibase-entityid'");
    }

    return Response.json({ success: true, deleted });
  }

  // ── 数据清洗：属性值提取到别名 ──────────────────────────────────────────
  if (url.pathname === "/api/kb/clean/attr-to-alias" && method === "POST") {
    try {
      const body = (await req.json()) as any;
      const propertyId = body.property_id;
      if (!propertyId)
        return new Response("Missing property_id", { status: 400 });
      const targetField = String(body.target_field || "aliases").trim();
      const removeAfter = body.remove === true;
      const deleteTargets = body.delete_targets === true;
      const allowedTargetFields = new Set([
        "aliases",
        "tags",
        "description",
        "name",
      ]);
      if (!allowedTargetFields.has(targetField)) {
        return new Response("Invalid target_field", { status: 400 });
      }

      const normalizeStoredArray = (raw: any): string[] => {
        if (Array.isArray(raw)) {
          return raw.map((item) => String(item || "").trim()).filter(Boolean);
        }
        if (typeof raw === "string") {
          try {
            const parsed = JSON.parse(raw || "[]");
            if (Array.isArray(parsed)) {
              return parsed
                .map((item) => String(item || "").trim())
                .filter(Boolean);
            }
          } catch {
            return raw
              .split(/[\n,，;、]+/)
              .map((item) => item.trim())
              .filter(Boolean);
          }
        }
        return [];
      };

      const appendTextValues = (current: string, values: string[]) => {
        const deduped = values.filter(
          (value) => value && !current.includes(value),
        );
        if (!deduped.length) return current;
        if (!current) return deduped.join("；");
        return `${current}\n${deduped.join("；")}`;
      };

      // 查找所有拥有该属性的节点
      const attrs = hasProjectScope
        ? (db
            .query(
              `SELECT a.id, a.node_id, a.value, a.datatype FROM attributes a
             JOIN nodes n ON a.node_id = n.id
             WHERE a.key = ? AND ${scopedClause().replace("project_id", "n.project_id")}`,
            )
            .all(propertyId, scopedProjectId) as any[])
        : (db
            .query(
              "SELECT id, node_id, value, datatype FROM attributes WHERE key = ?",
            )
            .all(propertyId) as any[]);

      let updatedCount = 0;
      let removedCount = 0;
      const targetNodeIds = new Set<string>();

      for (const attr of attrs) {
        // 解析属性值
        const values = parseStoredAttributeValues(
          attr.value,
          attr.datatype || "string",
        );
        if (!values.length) continue;

        // 提取字符串值作为别名
        const newAliases: string[] = [];
        for (const v of values) {
          if (typeof v === "string" && v.trim()) {
            newAliases.push(v.trim());
          } else if (v && typeof v === "object") {
            // 实体引用类型，提取 label
            const label = v.label_zh || v.label || v.name || "";
            if (label.trim()) newAliases.push(label.trim());
            // 收集目标节点 ID，跳过自引用属性（node 指向自身）
            if (deleteTargets) {
              const eid = v.id || v["entity-id"] || "";
              const targetId = typeof eid === "string" ? eid.trim() : "";
              const sourceId = String(attr.node_id || "").trim();
              if (targetId && targetId !== sourceId) {
                targetNodeIds.add(targetId);
              }
            }
          }
        }
        if (!newAliases.length) continue;

        // 获取当前节点的别名
        const nodeRow = db
          .query(
            "SELECT name, description, aliases, tags FROM nodes WHERE id = ?",
          )
          .get(attr.node_id) as any;
        if (!nodeRow) continue;

        let updated = false;
        const updates: string[] = [];
        const params: any[] = [];

        if (targetField === "aliases" || targetField === "tags") {
          const existing = normalizeStoredArray(nodeRow[targetField]);
          const merged = Array.from(new Set([...existing, ...newAliases]));
          updates.push(`${targetField} = ?`);
          params.push(JSON.stringify(merged));
          updated = merged.length > existing.length;
        } else if (targetField === "description") {
          const currentDescription = String(nodeRow.description || "").trim();
          const nextDescription = appendTextValues(
            currentDescription,
            newAliases,
          );
          if (nextDescription !== currentDescription) {
            updates.push("description = ?");
            params.push(nextDescription);
            updated = true;
          }
        } else if (targetField === "name") {
          const currentName = String(nodeRow.name || "").trim();
          const extraNames = newAliases.filter(
            (value) => value && value !== currentName,
          );
          if (extraNames.length) {
            const nextName = currentName
              ? `${currentName} / ${extraNames.join(" / ")}`
              : extraNames.join(" / ");
            updates.push("name = ?");
            params.push(nextName);
            updated = true;
          }
        }

        if (updated) {
          params.push(attr.node_id);
          db.run(
            `UPDATE nodes SET ${updates.join(", ")}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
            params,
          );
          updatedCount++;
        }

        // 删除属性
        if (removeAfter) {
          db.run("DELETE FROM attributes WHERE id = ?", [attr.id]);
          removedCount++;
        }
      }

      // 删除目标节点及其关联数据
      let deletedNodes = 0;
      if (deleteTargets && targetNodeIds.size > 0) {
        for (const nodeId of targetNodeIds) {
          const exists = db
            .query("SELECT id FROM nodes WHERE id = ?")
            .get(nodeId) as any;
          if (!exists) continue;
          // 删除该节点自身的属性
          db.run("DELETE FROM attributes WHERE node_id = ?", [nodeId]);
          // 删除其他节点引用该节点的关系属性（清理入边）
          const incomingAttrs = db
            .query(
              "SELECT id, value, datatype FROM attributes WHERE datatype = 'wikibase-entityid' AND value LIKE ?",
            )
            .all(`%"${nodeId}"%`) as any[];
          for (const incoming of incomingAttrs) {
            if (
              attributeValuesContainEntityId(
                incoming.value,
                incoming.datatype,
                nodeId,
              )
            ) {
              db.run("DELETE FROM attributes WHERE id = ?", [incoming.id]);
            }
          }
          db.run("DELETE FROM entity_classes WHERE entity_id = ?", [nodeId]);
          db.run("DELETE FROM nodes WHERE id = ?", [nodeId]);
          deletedNodes++;
        }
      }

      let propertyDeleted = false;
      if (removeAfter) {
        try {
          db.run("DELETE FROM ontology_properties WHERE property_id = ?", [
            propertyId,
          ]);
          db.run("DELETE FROM class_properties WHERE property_id = ?", [
            propertyId,
          ]);
          db.run(
            "DELETE FROM property_properties WHERE parent_property_id = ? OR child_property_id = ?",
            [propertyId, propertyId],
          );
          if (hasProjectScope) {
            db.run("DELETE FROM properties WHERE id = ? AND project_id = ?", [
              propertyId,
              scopedProjectId,
            ]);
          } else {
            db.run(
              "DELETE FROM properties WHERE id = ? AND project_id IS NULL",
              [propertyId],
            );
          }
          propertyDeleted = true;
        } catch (err) {
          console.warn("delete extracted property failed", err);
        }
      }

      return Response.json({
        success: true,
        matched: attrs.length,
        updated: updatedCount,
        removed: removedCount,
        deletedNodes,
        propertyDeleted,
      });
    } catch (e) {
      console.error(e);
      return new Response("Error extracting attr to alias", { status: 500 });
    }
  }

  // ── 数据清洗：删除属性和目标节点 ─────────────────────────────────
  if (
    url.pathname === "/api/kb/clean/delete-attr-and-targets" &&
    method === "POST"
  ) {
    try {
      const body = (await req.json()) as any;
      const propertyId = body.property_id;
      if (!propertyId)
        return new Response("Missing property_id", { status: 400 });
      const deleteTargets = body.delete_targets !== false;

      const attrs = hasProjectScope
        ? (db
            .query(
              `SELECT a.id, a.node_id, a.value, a.datatype FROM attributes a
             JOIN nodes n ON a.node_id = n.id
             WHERE a.key = ? AND ${scopedClause().replace("project_id", "n.project_id")}`,
            )
            .all(propertyId, scopedProjectId) as any[])
        : (db
            .query(
              "SELECT id, node_id, value, datatype FROM attributes WHERE key = ?",
            )
            .all(propertyId) as any[]);

      let deletedAttrs = 0;
      let deletedNodes = 0;
      const targetNodeIds = new Set<string>();

      // 收集目标节点 ID（仅对实体引用类型属性）
      if (deleteTargets) {
        for (const attr of attrs) {
          if (attr.datatype !== "wikibase-entityid") continue;
          const values = parseStoredAttributeValues(attr.value, attr.datatype);
          for (const v of values) {
            const eid =
              typeof v === "string"
                ? v
                : v && typeof v === "object"
                  ? v.id || v["entity-id"] || ""
                  : "";
            if (eid && typeof eid === "string" && eid.trim()) {
              targetNodeIds.add(eid.trim());
            }
          }
        }
      }

      // 删除属性记录
      for (const attr of attrs) {
        db.run("DELETE FROM attributes WHERE id = ?", [attr.id]);
        deletedAttrs++;
      }

      // 删除目标节点及其关联数据
      for (const nodeId of targetNodeIds) {
        const exists = db
          .query("SELECT id FROM nodes WHERE id = ?")
          .get(nodeId) as any;
        if (!exists) continue;
        // 删除该节点自身的属性
        db.run("DELETE FROM attributes WHERE node_id = ?", [nodeId]);
        // 删除其他节点引用该节点的关系属性（清理入边）
        const incomingAttrs = db
          .query(
            "SELECT id, value, datatype FROM attributes WHERE datatype = 'wikibase-entityid' AND value LIKE ?",
          )
          .all(`%"${nodeId}"%`) as any[];
        for (const incoming of incomingAttrs) {
          if (
            attributeValuesContainEntityId(
              incoming.value,
              incoming.datatype,
              nodeId,
            )
          ) {
            db.run("DELETE FROM attributes WHERE id = ?", [incoming.id]);
          }
        }
        db.run("DELETE FROM entity_classes WHERE entity_id = ?", [nodeId]);
        db.run("DELETE FROM nodes WHERE id = ?", [nodeId]);
        deletedNodes++;
      }

      return Response.json({
        success: true,
        matched: attrs.length,
        deletedAttrs,
        deletedNodes,
      });
    } catch (e) {
      console.error(e);
      return new Response("Error deleting attr and targets", { status: 500 });
    }
  }

  if (
    url.pathname === "/api/kb/clean/assign-target-node-type" &&
    method === "POST"
  ) {
    try {
      const body = (await req.json()) as any;
      const propertyId = body.property_id;
      const targetType = (body.target_type || "").toString().trim();
      if (!propertyId)
        return new Response("Missing property_id", { status: 400 });
      if (!targetType)
        return new Response("Missing target_type", { status: 400 });

      const attrs = hasProjectScope
        ? (db
            .query(
              `SELECT a.id, a.node_id, a.value, a.datatype FROM attributes a
             JOIN nodes n ON a.node_id = n.id
             WHERE a.key = ? AND ${scopedClause().replace("project_id", "n.project_id")}`,
            )
            .all(propertyId, scopedProjectId) as any[])
        : (db
            .query(
              "SELECT id, node_id, value, datatype FROM attributes WHERE key = ?",
            )
            .all(propertyId) as any[]);

      const targetNodeIds = new Set<string>();
      for (const attr of attrs) {
        const values = parseStoredAttributeValues(
          attr.value,
          attr.datatype || "string",
        );
        for (const value of values) {
          const targetId = extractEntityId(value);
          if (targetId) targetNodeIds.add(targetId);
        }
      }

      let updatedNodes = 0;
      const classId = ensureClassRecord(targetType);
      const ontologyId = ensureOntologyRecord(targetType);

      for (const targetId of targetNodeIds) {
        const node = hasProjectScope
          ? (db
              .query(
                `SELECT id, type FROM nodes WHERE id = ? AND ${scopedClause()}`,
              )
              .get(targetId, scopedProjectId) as any)
          : (db
              .query("SELECT id, type FROM nodes WHERE id = ?")
              .get(targetId) as any);
        if (!node?.id) continue;
        const currentType = (node.type || "").toString().trim();
        if (currentType !== targetType) {
          db.run(
            "UPDATE nodes SET type = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            [targetType, targetId],
          );
          updatedNodes++;
        }
        if (classId) assignNodeClass(targetId, classId);
      }

      if (ontologyId) linkOntologyProperty(ontologyId, propertyId);
      syncRelationPropertyModel(propertyId, "", targetType);

      return Response.json({
        success: true,
        matched: attrs.length,
        targetNodes: targetNodeIds.size,
        updatedNodes,
      });
    } catch (e) {
      console.error(e);
      return new Response("Error assigning target node type", { status: 500 });
    }
  }

  if (
    url.pathname === "/api/kb/clean/normalize-node-types" &&
    method === "POST"
  ) {
    try {
      const body = (await req.json()) as any;
      const ontologyIds = Array.isArray(body.ontology_ids)
        ? body.ontology_ids.map((id: any) => (id || "").toString().trim())
        : [];
      const selectedIds = Array.from(new Set(ontologyIds)).filter(Boolean);
      if (!selectedIds.length)
        return new Response("Missing ontology_ids", { status: 400 });

      const placeholders = selectedIds.map(() => "?").join(",");
      const rows = hasProjectScope
        ? (db
            .query(
              `SELECT id, name FROM ontologies WHERE project_id = ? AND id IN (${placeholders})`,
            )
            .all(scopedProjectId, ...selectedIds) as any[])
        : (db
            .query(
              `SELECT id, name FROM ontologies WHERE project_id IS NULL AND id IN (${placeholders})`,
            )
            .all(...selectedIds) as any[]);

      let matched = 0;
      let updated = 0;
      for (const ontology of rows) {
        const ontologyId = (ontology?.id || "").toString().trim();
        const ontologyName = (ontology?.name || "").toString().trim();
        if (!ontologyId) continue;

        const whereClause = hasProjectScope
          ? `${scopedClause()} AND (lower(trim(type)) = lower(?) OR lower(trim(type)) = lower(?))`
          : `(lower(trim(type)) = lower(?) OR lower(trim(type)) = lower(?))`;
        const countSql = `SELECT COUNT(*) AS count FROM nodes WHERE ${whereClause}`;
        const countRow = hasProjectScope
          ? (db
              .query(countSql)
              .get(scopedProjectId, ontologyId, ontologyName) as any)
          : (db.query(countSql).get(ontologyId, ontologyName) as any);
        const count = countRow?.count || 0;
        if (count <= 0) continue;

        matched += count;
        const updateSql = `UPDATE nodes SET type = ?, updated_at = CURRENT_TIMESTAMP WHERE ${whereClause}`;
        if (hasProjectScope) {
          db.run(
            updateSql,
            ontologyId,
            scopedProjectId,
            ontologyId,
            ontologyName,
          );
        } else {
          db.run(updateSql, ontologyId, ontologyId, ontologyName);
        }
        updated += count;
      }

      return Response.json({
        success: true,
        matched,
        updated,
      });
    } catch (e) {
      console.error(e);
      return new Response("Error normalizing node types", { status: 500 });
    }
  }

  if (
    url.pathname === "/api/kb/clean/change-property-type" &&
    method === "POST"
  ) {
    try {
      const body = (await req.json()) as any;
      const propertyId = (body?.property_id || "").toString().trim();
      const newDatatype = (body?.datatype || "").toString().trim();
      const deleteTargets = body?.delete_targets === true;
      if (!propertyId)
        return new Response("Missing property_id", { status: 400 });
      if (!newDatatype)
        return new Response("Missing datatype", { status: 400 });
      if (!["string", "wikibase-entityid"].includes(newDatatype)) {
        return new Response("Unsupported datatype", { status: 400 });
      }

      const property = hasProjectScope
        ? (db
            .query(
              `SELECT * FROM properties WHERE id = ? AND project_id = ? LIMIT 1`,
            )
            .get(propertyId, scopedProjectId) as any)
        : (db
            .query(
              "SELECT * FROM properties WHERE id = ? AND project_id IS NULL LIMIT 1",
            )
            .get(propertyId) as any);
      if (!property?.id)
        return new Response("Property not found", { status: 404 });

      const oldDatatype =
        uiDatatype(property.datatype, property.valuetype);
      if (oldDatatype === newDatatype) {
        return Response.json({
          success: true,
          matched: 0,
          updated: 0,
          deletedNodes: 0,
          message: "类型未变化",
        });
      }

      const newValuetype =
        valueTypeFor(newDatatype);
      if (hasProjectScope) {
        db.run(
          "UPDATE properties SET datatype = ?, valuetype = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND project_id = ?",
          [normalizeDatatype(newDatatype), newValuetype, propertyId, scopedProjectId],
        );
      } else {
        db.run(
          "UPDATE properties SET datatype = ?, valuetype = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND project_id IS NULL",
          [normalizeDatatype(newDatatype), newValuetype, propertyId],
        );
      }

      const attrs = hasProjectScope
        ? (db
            .query(
              `SELECT a.id, a.node_id, a.value, a.datatype FROM attributes a JOIN nodes n ON a.node_id = n.id WHERE a.key = ? AND n.project_id = ?`,
            )
            .all(propertyId, scopedProjectId) as any[])
        : (db
            .query(
              "SELECT id, node_id, value, datatype FROM attributes WHERE key = ?",
            )
            .all(propertyId) as any[]);

      let updatedCount = 0;
      const targetNodeIds = new Set<string>();

      for (const attr of attrs) {
        const values = parseStoredAttributeValues(attr.value, oldDatatype);
        if (!values.length) {
          db.run("DELETE FROM attributes WHERE id = ?", [attr.id]);
          continue;
        }

        if (oldDatatype === "string" && newDatatype === "wikibase-entityid") {
          const entityValues: any[] = [];
          for (const rawValue of values) {
            const text = rawValue?.toString?.().trim?.() || "";
            if (!text) continue;
            let targetId = extractEntityId(rawValue);
            let targetNode: any = null;
            if (targetId) {
              targetNode = hasProjectScope
                ? (db
                    .query(
                      "SELECT id, name FROM nodes WHERE id = ? AND project_id = ?",
                    )
                    .get(targetId, scopedProjectId) as any)
                : (db
                    .query("SELECT id, name FROM nodes WHERE id = ?")
                    .get(targetId) as any);
            }
            if (!targetNode) {
              const normalizedName = text;
              const nodeResult = ensureNodeByName(normalizedName, {
                ...(hasProjectScope ? { projectId: scopedProjectId } : {}),
              });
              targetNode = nodeResult.node;
            }
            if (!targetNode?.id) continue;
            const label =
              (targetNode.name || "").toString().trim() || targetNode.id;
            entityValues.push({
              "entity-type": "item",
              id: targetNode.id.toString(),
              label_zh: label,
              label,
              name: label,
            });
          }
          if (!entityValues.length) {
            db.run("DELETE FROM attributes WHERE id = ?", [attr.id]);
            continue;
          }
          const normalizedEntityValues =
            normalizeEntityAttributeValues(entityValues);
          if (!normalizedEntityValues.length) {
            db.run("DELETE FROM attributes WHERE id = ?", [attr.id]);
            continue;
          }
          const serialized = serializeAttributeValues(
            normalizedEntityValues,
            "wikibase-entityid",
          );
          db.run(
            "UPDATE attributes SET value = ?, datatype = ?, property_name_snapshot = ? WHERE id = ?",
            [serialized, "wikibase-entityid", property.name || null, attr.id],
          );
          updatedCount++;
          continue;
        }

        if (oldDatatype === "wikibase-entityid" && newDatatype === "string") {
          const stringValues: string[] = [];
          for (const rawValue of values) {
            const targetId = extractEntityId(rawValue);
            if (targetId) {
              targetNodeIds.add(targetId);
            }
            if (rawValue && typeof rawValue === "object") {
              const label =
                rawValue.label_zh ||
                rawValue.label ||
                rawValue.name ||
                rawValue.id ||
                rawValue["entity-id"] ||
                "";
              if (label && label.toString().trim()) {
                stringValues.push(label.toString().trim());
              }
            } else if (
              typeof rawValue === "string" ||
              typeof rawValue === "number"
            ) {
              const valueText = rawValue.toString().trim();
              if (valueText) stringValues.push(valueText);
            }
          }

          const normalized = Array.from(
            new Set(
              stringValues.map((v) => v.toString().trim()).filter(Boolean),
            ),
          );
          if (!normalized.length) {
            db.run("DELETE FROM attributes WHERE id = ?", [attr.id]);
            continue;
          }
          const serialized = serializeAttributeValues(normalized, "string");
          db.run(
            "UPDATE attributes SET value = ?, datatype = ?, property_name_snapshot = ? WHERE id = ?",
            [serialized, "string", property.name || null, attr.id],
          );
          updatedCount++;
          continue;
        }

        db.run(
          "UPDATE attributes SET datatype = ?, property_name_snapshot = ? WHERE id = ?",
          [newDatatype, property.name || null, attr.id],
        );
        updatedCount++;
      }

      let deletedNodes = 0;
      if (deleteTargets && targetNodeIds.size > 0) {
        const deleteNodeSql = hasProjectScope
          ? `DELETE FROM nodes WHERE id = ? AND ${scopedClause()}`
          : "DELETE FROM nodes WHERE id = ?";
        for (const targetId of targetNodeIds) {
          const exists = hasProjectScope
            ? (db
                .query(
                  `SELECT id FROM nodes WHERE id = ? AND ${scopedClause()}`,
                )
                .get(targetId, scopedProjectId) as any)
            : (db
                .query("SELECT id FROM nodes WHERE id = ?")
                .get(targetId) as any);
          if (!exists?.id) continue;
          db.run("DELETE FROM attributes WHERE node_id = ?", [targetId]);
          const incomingAttrs = db
            .query(
              "SELECT id, value, datatype FROM attributes WHERE datatype = 'wikibase-entityid' AND value LIKE ?",
            )
            .all(`%"${targetId}"%`) as any[];
          for (const incoming of incomingAttrs) {
            if (
              attributeValuesContainEntityId(
                incoming.value,
                incoming.datatype,
                targetId,
              )
            ) {
              db.run("DELETE FROM attributes WHERE id = ?", [incoming.id]);
            }
          }
          db.run("DELETE FROM entity_classes WHERE entity_id = ?", [targetId]);
          if (hasProjectScope) {
            db.run(deleteNodeSql, [targetId, scopedProjectId]);
          } else {
            db.run(deleteNodeSql, [targetId]);
          }
          deletedNodes++;
        }
      }

      return Response.json({
        success: true,
        matched: attrs.length,
        updated: updatedCount,
        deletedNodes,
      });
    } catch (e) {
      console.error(e);
      return new Response("Error changing property type", { status: 500 });
    }
  }

  if (url.pathname === "/api/kb/node-types" && method === "GET") {
    try {
      const rows = hasProjectScope
        ? (db
            .query(`SELECT DISTINCT type FROM nodes WHERE ${scopedClause()}`)
            .all(scopedProjectId) as any[])
        : (db.query("SELECT DISTINCT type FROM nodes").all() as any[]);
      const types = rows
        .map((row) => row?.type || row?.TYPE || "")
        .filter((type) => typeof type === "string" && type.toString().trim())
        .map((type) => type.toString().trim());
      return Response.json(Array.from(new Set(types)));
    } catch (e) {
      console.error(e);
      return new Response("Error loading node types", { status: 500 });
    }
  }

  if (url.pathname === '/api/kb/node/random' && method === 'GET') {
    const recent = (url.searchParams.get('recent') || '').split(',').filter(Boolean).slice(0, 50);
    const node = randomKnowledge(db, hasProjectScope ? scopedProjectId : null, url.searchParams.get('current_id') || '', recent);
    return Response.json({ node: node ? withCreatorAvatar(formatNode(node)) : null });
  }

  if (url.pathname === "/api/kb/node" && method === "GET") {
    let id = url.searchParams.get("id");
    if (!id) return new Response("Missing id", { status: 400 });

    const project = isArangoSearchEnabled() ? currentArangoProject() : null;
    if (project && isArangoSearchEnabled()) {
      const nodeId = id.replace(/^entity\//, "");
      const document = await queryArangoEntity(project.name, nodeId);
      if (document) {
        const requestUser = knowledgeContext.getStore()?.user || getKnowledgeUser(req);
        if (!canAccessKnowledge(db, requestUser, nodeId)) {
          return new Response("Not found", { status: 404 });
        }
        const node = withCreatorAvatar(arangoEntityNode(document));
        const outgoing = await queryArangoNodeGraph(project.name, nodeId, "OUTBOUND");
        const neighbors: any[] = [];
        for (const result of outgoing?.neighbors || []) {
          const target = arangoEntityNode(result.vertex);
          if (!target || !canAccessKnowledge(db, requestUser, String(target.id))) continue;
          neighbors.push({ node: target, edge: arangoEntityEdge(result.edge) });
        }
        const arangoRelations = await queryArangoIncomingRelations(project.name, nodeId);
        const incomingRelations: any[] = [];
        if (arangoRelations && !Array.isArray(arangoRelations)) {
          const relationSources = new Map<string, any>();
          for (const relation of arangoRelations.relations) {
            const source = arangoEntityNode(relation.source);
            if (!source || !canAccessKnowledge(db, requestUser, String(source.id))) continue;
            const relationItem = {
              source,
              propertyId: String(relation.propertyId || ""),
              propertyName: String(relation.propertyName || relation.propertyId || "关联"),
            };
            incomingRelations.push(relationItem);
            relationSources.set(String(source.id), relationItem);
          }
          const secondLevelByTarget = new Map<string, any[]>();
          for (const relation of arangoRelations.secondLevel) {
            const targetId = String(relation.targetId || "").replace(/^entity\//, "");
            const source = arangoEntityNode(relation.source);
            if (!targetId || !source || source.id === nodeId || !canAccessKnowledge(db, requestUser, String(source.id))) continue;
            const children = secondLevelByTarget.get(targetId) || [];
            children.push({
              source,
              propertyId: String(relation.propertyId || ""),
              propertyName: String(relation.propertyName || relation.propertyId || "关联"),
            });
            secondLevelByTarget.set(targetId, children);
          }
          for (const [sourceId, relation] of relationSources) {
            const secondLevel = secondLevelByTarget.get(sourceId);
            if (secondLevel?.length) relation.secondLevel = secondLevel;
          }
        }
        return Response.json({
          node,
          neighbors,
          incomingRelations,
          source: "arangodb_graph",
        });
      }
      return new Response("Not found", { status: 404 });
    }

    let node = hasProjectScope
      ? db
          .query(`SELECT * FROM nodes WHERE id = ? AND ${scopedClause()}`)
          .get(id, scopedProjectId)
      : db.query("SELECT * FROM nodes WHERE id = ?").get(id);
    if (!node && id.startsWith("entity/")) {
      const strippedId = id.replace("entity/", "");
      node = hasProjectScope
        ? db
            .query(`SELECT * FROM nodes WHERE id = ? AND ${scopedClause()}`)
            .get(strippedId, scopedProjectId)
        : db.query("SELECT * FROM nodes WHERE id = ?").get(strippedId);
      if (node) id = strippedId;
    }

    if (!node) return new Response("Not found", { status: 404 });

    const neighborIds = new Set<string>();
    const outgoingAttrs = db
      .query(
        "SELECT value FROM attributes WHERE node_id = ? AND datatype = 'wikibase-entityid'",
      )
      .all(id) as any[];
    outgoingAttrs.forEach((attr) => {
      try {
        const vals = JSON.parse(attr.value);
        const list = Array.isArray(vals) ? vals : [vals];
        list.forEach((v: any) => {
          if (v?.id) {
            let tid = v.id;
            if (tid.startsWith("entity/")) tid = tid.replace("entity/", "");
            neighborIds.add(tid);
          }
        });
      } catch {}
    });

    const incomingAttrs = db
      .query(
        "SELECT node_id, key, value, property_name_snapshot FROM attributes WHERE datatype IN ('wikibase-entityid', 'wikibase-item') AND value LIKE ?",
      )
      .all(`%${id}%`) as any[];
    const matchingIncomingAttrs: any[] = [];
    incomingAttrs.forEach((attr) => {
      try {
        const vals = JSON.parse(attr.value);
        const list = Array.isArray(vals) ? vals : [vals];
        const pointsToId = list.some((v: any) => {
          let tid = v?.id;
          if (tid && tid.startsWith("entity/"))
            tid = tid.replace("entity/", "");
          return tid === id;
        });
        if (pointsToId) {
          neighborIds.add(attr.node_id);
          matchingIncomingAttrs.push(attr);
        }
      } catch {}
    });

    const neighbors = [];
    const incomingRelations: any[] = [];
    if (neighborIds.size > 0) {
      const requestUser = knowledgeContext.getStore()?.user || getKnowledgeUser(req);
      const neighborRows = db
        .query(
          `SELECT * FROM nodes WHERE id IN (${Array.from(neighborIds)
            .map(() => "?")
            .join(",")})${hasProjectScope ? ` AND ${scopedClause()}` : ""}`,
        )
        .all(
          ...Array.from(neighborIds),
          ...(hasProjectScope ? [scopedProjectId] : []),
        ) as any[];
      const accessibleRows = neighborRows.filter((row) =>
        canAccessKnowledge(db, requestUser, row.id),
      );
      const neighborNodes = accessibleRows.map(formatNode);
      neighbors.push(...neighborNodes);
      const nodeById = new Map(neighborNodes.map((item: any) => [String(item?.id || item?._id || '').replace(/^entity\//, ''), item]));
      const propertyNames = new Map<string, string>();
      const resolvePropertyName = (propertyId: string, snapshot?: string) => {
        const snapshotName = String(snapshot || '').trim();
        if (snapshotName) return snapshotName;
        if (!propertyId) return '关联';
        if (!propertyNames.has(propertyId)) {
          const property = db.query('SELECT name FROM properties WHERE id = ? LIMIT 1').get(propertyId) as any;
          propertyNames.set(propertyId, String(property?.name || propertyId));
        }
        return propertyNames.get(propertyId) || propertyId;
      };
      for (const attr of matchingIncomingAttrs) {
        const sourceId = String(attr.node_id || '').replace(/^entity\//, '');
        const source = nodeById.get(sourceId);
        if (!source) continue;
        const propertyId = String(attr.key || '').trim();
        incomingRelations.push({ source, propertyId, propertyName: resolvePropertyName(propertyId, attr.property_name_snapshot) });
      }

      // 关联信息展示两层关系：为每个一级关联实体补充指向它的实体（入边关联，排除当前知识本身）。
      const levelOneIds = new Set(
        incomingRelations
          .map((relation: any) => String(relation.source?.id || relation.source?._id || '').replace(/^entity\//, ''))
          .filter(Boolean),
      );
      if (levelOneIds.size) {
        const secondLevelByTarget = new Map<string, Map<string, { sourceId: string; propertyId: string; propertyName: string }>>();
        const secondLevelIds = new Set<string>();
        const relationAttrs = db
          .query(
            `SELECT node_id, key, value, property_name_snapshot, datatype
             FROM attributes
             WHERE datatype IN ('wikibase-entityid', 'wikibase-item')
               AND EXISTS (
                 SELECT 1
                 FROM json_each(?) AS target
                 WHERE instr(attributes.value, target.value) > 0
               )`,
          )
          .all(JSON.stringify(Array.from(levelOneIds))) as any[];
        for (const attr of relationAttrs) {
          const relatedId = String(attr.node_id || '').replace(/^entity\//, '');
          if (!relatedId || relatedId === id) continue;
          const rawValue = String(attr.value || '');
          let referencesLevelOne = false;
          for (const targetId of levelOneIds) {
            if (rawValue.includes(targetId)) {
              referencesLevelOne = true;
              break;
            }
          }
          if (!referencesLevelOne) continue;
          const targets = parseStoredAttributeValues(attr.value, attr.datatype)
            .map((value: any) => extractEntityId(value))
            .filter((targetId: string) => targetId && levelOneIds.has(targetId));
          if (!targets.length) continue;
          const propertyId = String(attr.key || '').trim();
          const propertyName = resolvePropertyName(propertyId, attr.property_name_snapshot);
          for (const targetId of targets) {
            if (!secondLevelByTarget.has(targetId)) secondLevelByTarget.set(targetId, new Map());
            secondLevelByTarget.get(targetId)!.set(relatedId, { sourceId: relatedId, propertyId, propertyName });
            secondLevelIds.add(relatedId);
          }
        }
        const secondLevelNodes = new Map<string, any>();
        if (secondLevelIds.size) {
          const secondLevelRows = db
            .query(
              `SELECT * FROM nodes WHERE id IN (${Array.from(secondLevelIds)
                .map(() => "?")
                .join(",")})${hasProjectScope ? ` AND ${scopedClause()}` : ""}`,
            )
            .all(
              ...Array.from(secondLevelIds),
              ...(hasProjectScope ? [scopedProjectId] : []),
            ) as any[];
          secondLevelRows
            .filter((row) => canAccessKnowledge(db, requestUser, row.id))
            .forEach((row) => {
              const formatted = formatNode(row);
              secondLevelNodes.set(
                String(formatted?.id || formatted?._id || '').replace(/^entity\//, ''),
                formatted,
              );
            });
        }
        for (const relation of incomingRelations) {
          const sourceId = String(relation.source?.id || relation.source?._id || '').replace(/^entity\//, '');
          const matches = secondLevelByTarget.get(sourceId);
          if (!matches) continue;
          const secondLevel: any[] = [];
          matches.forEach(({ sourceId: relatedId, propertyId, propertyName }) => {
            const related = secondLevelNodes.get(relatedId);
            if (!related) return;
            secondLevel.push({ source: related, propertyId, propertyName });
          });
          secondLevel.sort((left, right) =>
            String(left.source?.name || left.source?.label_zh || left.source?.id || '').localeCompare(
              String(right.source?.name || right.source?.label_zh || right.source?.id || ''),
              'zh-CN',
            ),
          );
          if (secondLevel.length) relation.secondLevel = secondLevel;
        }
      }
    }

    const relationProjectName = scopedProject?.name
      || (db.query("SELECT name FROM projects WHERE is_default=1 ORDER BY id LIMIT 1").get() as any)?.name;
    if (relationProjectName) {
      const arangoRelations = await queryArangoIncomingRelations(relationProjectName, String(id));
      if (arangoRelations) {
        const requestUser = knowledgeContext.getStore()?.user || getKnowledgeUser(req);
        const toApiNode = (document: Record<string, any>) => {
          const entityId = String(document.sqlite_id || document.id || "").replace(/^entity\//, "");
          if (!entityId || !canAccessKnowledge(db, requestUser, entityId)) return null;
          return elasticsearchEntityNode({ ...document, sqlite_id: entityId });
        };
        const arangoIncomingRelations: any[] = [];
        for (const relation of arangoRelations.relations) {
          const source = toApiNode(relation.source);
          if (!source) continue;
          arangoIncomingRelations.push({
            source,
            propertyId: String(relation.propertyId || ""),
            propertyName: String(relation.propertyName || relation.propertyId || "关联"),
          });
        }
        const secondLevelByTarget = new Map<string, any[]>();
        for (const relation of arangoRelations.secondLevel) {
          const targetId = String(relation.targetId || "").replace(/^entity\//, "");
          const source = toApiNode(relation.source);
          if (!targetId || !source || source.id === id) continue;
          const list = secondLevelByTarget.get(targetId) || [];
          list.push({
            source,
            propertyId: String(relation.propertyId || ""),
            propertyName: String(relation.propertyName || relation.propertyId || "关联"),
          });
          secondLevelByTarget.set(targetId, list);
        }
        for (const relation of arangoIncomingRelations) {
          const sourceId = String(relation.source?.id || "");
          const secondLevel = secondLevelByTarget.get(sourceId);
          if (secondLevel?.length) relation.secondLevel = secondLevel;
        }
        incomingRelations.splice(0, incomingRelations.length, ...arangoIncomingRelations);
      }
    }

    return Response.json({ node: withCreatorAvatar(formatNode(node)), neighbors, incomingRelations });
  }

  if (url.pathname === '/api/kb/node/relation-order' && method === 'POST') {
    const body = await req.json().catch(() => null);
    return saveRelationOrder(db, knowledgeContext.getStore()?.user || null, body, formatAttribute);
  }
  if (url.pathname === "/api/kb/node/attributes" && method === "GET") {
    let id = url.searchParams.get("id");
    if (!id) return new Response("Missing id", { status: 400 });

    const includeDeprecated =
      String(url.searchParams.get("show_deprecated") || "").toLowerCase() ===
        "1" ||
      String(url.searchParams.get("status") || "").toLowerCase() === "all";

    const project = isArangoSearchEnabled() ? currentArangoProject() : null;
    if (project && isArangoSearchEnabled()) {
      const nodeId = id.replace(/^entity\//, "");
      const document = await queryArangoEntity(project.name, nodeId);
      if (!document) return new Response("Not found", { status: 404 });
      const arangoEdges = await queryArangoNodeAttributes(project.name, nodeId);
      if (arangoEdges) {
        const requestUser = knowledgeContext.getStore()?.user || getKnowledgeUser(req);
        if (!canAccessKnowledge(db, requestUser, nodeId)) return new Response("Not found", { status: 404 });
        const deprecatedPropertyIds = includeDeprecated
          ? new Set<string>()
          : new Set(
              (db.query(
                `SELECT id FROM properties
                 WHERE status IS NOT NULL AND status <> 'active'
                   AND (project_id = ? OR project_id IS NULL)`,
              ).all(project.id) as any[]).map((row) => String(row.id)),
            );
        const attributes = new Map<string, any>();
        for (const edge of arangoEdges) {
          const attribute = edge.attribute;
          if (!attribute?.id || deprecatedPropertyIds.has(String(attribute.key || ""))) continue;
          attributes.set(String(attribute.id), formatAttribute(attribute));
        }
        return Response.json(
          relationAttributeResponse(
            [...attributes.values()],
            document.relation_order,
          ),
        );
      }
    }

    if (id.startsWith("entity/")) {
      const stripped = id.replace("entity/", "");
      const nodeExists = hasProjectScope
        ? db
            .query(`SELECT 1 FROM nodes WHERE id = ? AND ${scopedClause()}`)
            .get(stripped, scopedProjectId)
        : db.query("SELECT 1 FROM nodes WHERE id = ?").get(stripped);
      if (nodeExists) id = stripped;
    }

    const attrs = db
      .query(
        `SELECT a.*
         FROM attributes a
         LEFT JOIN properties p ON p.id = a.key
         WHERE a.node_id = ? ${includeDeprecated ? "" : "AND (p.id IS NULL OR p.status = 'active')"}`,
      )
      .all(id)
      .map(formatAttribute);
    const node = db.query('SELECT relation_order FROM nodes WHERE id=?').get(id) as any;
    return Response.json(relationAttributeResponse(attrs, node?.relation_order));
  }

  if (url.pathname === "/api/kb/entity/resolve" && method === "POST") {
    try {
      const body = (await req.json()) as any;
      const name = String(body.name || "").trim();
      const property = String(body.property || "").trim();
      if (!name || !property) return Response.json({ error: "缺少实体名称或属性" }, { status: 400 });
      const prop = db.query("SELECT tail_ontology_id, datatype, valuetype FROM properties WHERE id = ? OR name = ? LIMIT 1").get(property, property) as any;
      if (normalizeDatatype(prop?.datatype, prop?.valuetype) !== 'wikibase-item') return Response.json({ error: '只有实体条目类型可自动创建尾实体' }, { status: 400 });
      const tailType = String(prop?.tail_ontology_id || "").trim();
      if (!tailType) return Response.json({ error: "该属性未配置尾实体本体类型，请先在属性管理中设置。" }, { status: 400 });
      const existing = hasProjectScope
        ? db.query("SELECT id,name FROM nodes WHERE name = ? AND type = ? AND project_id = ? LIMIT 1").get(name, tailType, scopedProjectId) as any
        : db.query("SELECT id,name FROM nodes WHERE name = ? AND type = ? AND project_id IS NULL LIMIT 1").get(name, tailType) as any;
      if (existing) return Response.json({ id: String(existing.id), label: existing.name, created: false });
      const id = getNextNumericNodeId().toString();
      db.run("INSERT INTO nodes (id, name, type, description, project_id) VALUES (?, ?, ?, '', ?)", [id, name, tailType, hasProjectScope ? scopedProjectId : null]);
      return Response.json({ id, label: name, created: true });
    } catch (e) {
      console.error(e);
      return Response.json({ error: "自动创建尾实体失败" }, { status: 500 });
    }
  }

  if (url.pathname === "/api/kb/attributes/save" && method === "POST") {
    try {
      const body = (await req.json()) as any;
      const nodeId = body.node_id || body.entity_id;
      const prop = body.property || body.prop;
      let value = body.datavalue?.value ?? body.value;
      const propertyDefinition = db.query('SELECT datatype, valuetype FROM properties WHERE id = ?').get(prop) as any;
      const configuredDatatype = propertyDefinition ? normalizeDatatype(propertyDefinition.datatype, propertyDefinition.valuetype) : '';
      const canonicalDatatype = configuredDatatype && uiDatatype(configuredDatatype) === uiDatatype(body.datatype || configuredDatatype)
        ? configuredDatatype : normalizeDatatype(body.datatype || configuredDatatype);
      // Keep the legacy storage discriminator for existing graph queries; the
      // canonical Wikibase statement is stored intact alongside it.
      const datatype = uiDatatype(canonicalDatatype);
      const id = body.id || `attr/${crypto.randomUUID()}`;
      const previous = db.query('SELECT statement_json FROM attributes WHERE id = ?').get(id) as any;
      let previousStatement: any = {};
      try { previousStatement = JSON.parse(previous?.statement_json || '{}'); } catch {}
      const snaktype = body.snaktype || previousStatement.snaktype || 'value';
      if (!['value', 'somevalue', 'novalue'].includes(snaktype)) return new Response('Invalid snaktype', { status: 400 });
      if (body.datavalue?.type && body.datavalue.type !== valueTypeFor(canonicalDatatype)) return new Response('Value type does not match datatype', { status: 400 });
      try {
        value = snaktype === 'value' ? normalizeValue(canonicalDatatype, value) : null;
      } catch (error) {
        return new Response(error instanceof Error ? error.message : 'Invalid value', { status: 400 });
      }

      if (datatype === "commonsMedia") {
        if (typeof value === "string" && value.startsWith("data:image/")) {
          value = await saveDataUrlImageToLocal(value);
        } else if (Array.isArray(value)) {
          const converted = [];
          for (const item of value) {
            if (typeof item === "string" && item.startsWith("data:image/")) {
              converted.push(await saveDataUrlImageToLocal(item));
            } else {
              converted.push(item);
            }
          }
          value = converted;
        }
      }

      const existing = db
        .query("SELECT * FROM attributes WHERE id = ?")
        .get(id);
      const valueStr =
        typeof value === "object" ? JSON.stringify(value) : String(value);

      let snapshot = null;
      if (prop) {
        const propRow = db
          .query("SELECT name, status FROM properties WHERE id = ?")
          .get(prop) as any;
        if (propRow) {
          if (propRow.status === "deprecated") {
            return new Response(
              "Cannot add or edit values for deprecated properties",
              { status: 400 },
            );
          }
          snapshot = propRow.name;
        }
      }

      let statementJson: string;
      try {
        statementJson = JSON.stringify(normalizeStatement({ ...body, property: prop, datatype: canonicalDatatype, snaktype, datavalue: undefined, value }, previousStatement));
      } catch (error) {
        return new Response(error instanceof Error ? error.message : 'Invalid statement', { status: 400 });
      }
      if (existing) {
        db.run(
          "UPDATE attributes SET key = ?, value = ?, datatype = ?, property_name_snapshot = ?, statement_json = ? WHERE id = ?",
          [prop, valueStr, datatype, snapshot, statementJson, id],
        );
      } else {
        db.run(
          "INSERT INTO attributes (id, node_id, key, value, datatype, property_name_snapshot, statement_json) VALUES (?, ?, ?, ?, ?, ?, ?)",
          [id, nodeId, prop, valueStr, datatype, snapshot, statementJson],
        );
      }
      syncPropertyTypeForNode(prop, nodeId);
      // Only sync images to node when this is an image-type attribute
      if (
        datatype === "commonsMedia" ||
        (typeof prop === "string" && prop.toLowerCase().includes("image"))
      ) {
        syncAttrImagesToNode(nodeId);
      }

      const saved = db.query("SELECT * FROM attributes WHERE id = ?").get(id);
      return Response.json(formatAttribute(saved));
    } catch (e) {
      console.error(e);
      return new Response("Error saving attribute", { status: 500 });
    }
  }

  if (url.pathname.startsWith("/api/kb/attributes/") && method === "DELETE") {
    const prefix = "/api/kb/attributes/";
    let id = url.pathname.substring(prefix.length);
    if (id && id !== "blacklist") {
      id = decodeURIComponent(id);
      const attrRow = db
        .query("SELECT node_id, datatype, key FROM attributes WHERE id = ?")
        .get(id) as any;
      db.run("DELETE FROM attributes WHERE id = ?", [id]);
      if (attrRow?.node_id) {
        const isMedia = attrRow.datatype === "commonsMedia";
        const isImgKey =
          typeof attrRow.key === "string" &&
          (attrRow.key.toLowerCase() === "image" ||
            attrRow.key.toLowerCase().includes("image"));
        if (isMedia || isImgKey) {
          syncAttrImagesToNode(attrRow.node_id);
        }
      }
      return Response.json({ success: true });
    }
  }

  if (url.pathname === "/api/kb/node/relations" && method === "GET") {
    let id = url.searchParams.get("id");
    if (!id) return new Response("Missing id", { status: 400 });

    const project = isArangoSearchEnabled() ? currentArangoProject() : null;
    if (project && isArangoSearchEnabled()) {
      const nodeId = id.replace(/^entity\//, "");
      const arangoEdges = await queryArangoNodeRelations(project.name, nodeId);
      if (arangoEdges) {
        const requestUser = knowledgeContext.getStore()?.user || getKnowledgeUser(req);
        if (!canAccessKnowledge(db, requestUser, nodeId)) return new Response("Not found", { status: 404 });
        const items = arangoEdges
          .filter((edge: any) => {
            const sourceId = String(edge.source_id || "").replace(/^entity\//, "");
            const targetId = String(edge.target_id || "").replace(/^entity\//, "");
            return canAccessKnowledge(db, requestUser, sourceId)
              && canAccessKnowledge(db, requestUser, targetId);
          })
          .map(arangoEntityEdge);
        return Response.json({ items, source: "arangodb_graph" });
      }
    }

    if (id.startsWith("entity/")) {
      const stripped = id.replace("entity/", "");
      const nodeExists = hasProjectScope
        ? db
            .query(`SELECT 1 FROM nodes WHERE id = ? AND ${scopedClause()}`)
            .get(stripped, scopedProjectId)
        : db.query("SELECT 1 FROM nodes WHERE id = ?").get(stripped);
      if (nodeExists) id = stripped;
    }

    const edges: any[] = [];
    const outgoingAttrs = db
      .query(
        "SELECT * FROM attributes WHERE node_id = ? AND datatype = 'wikibase-entityid'",
      )
      .all(id) as any[];
    const processAttr = (attr: any) => {
      try {
        const vals = JSON.parse(attr.value);
        const list = Array.isArray(vals) ? vals : [vals];
        for (const val of list) {
          if (val && val.id) {
            let targetId = val.id;
            if (targetId.startsWith("entity/"))
              targetId = targetId.replace("entity/", "");
            edges.push(
              formatEdge({
                id: attr.id + ":" + targetId,
                source: attr.node_id,
                target: targetId,
                type: attr.key,
                data: JSON.stringify({ isAttribute: true }),
              }),
            );
          }
        }
      } catch {}
    };
    outgoingAttrs.forEach(processAttr);

    const incomingAttrs = db
      .query(
        "SELECT * FROM attributes WHERE datatype = 'wikibase-entityid' AND value LIKE ?",
      )
      .all(`%${id}%`) as any[];
    incomingAttrs.forEach((attr) => {
      try {
        const vals = JSON.parse(attr.value);
        const list = Array.isArray(vals) ? vals : [vals];
        const pointsToId = list.some((v: any) => {
          let tid = v?.id;
          if (tid && tid.startsWith("entity/"))
            tid = tid.replace("entity/", "");
          return tid === id;
        });
        if (pointsToId) processAttr(attr);
      } catch {}
    });

    return Response.json({ items: edges });
  }

  if (url.pathname === "/api/kb/edge" && method === "GET") {
    const id = url.searchParams.get("id");
    if (!id) return new Response("Missing id", { status: 400 });

    const parts = id.split(":");
    if (parts.length < 2)
      return new Response("Invalid edge id", { status: 400 });

    const attrId = parts[0] as string;
    const targetId = parts.slice(1).join(":");
    const project = isArangoSearchEnabled() ? currentArangoProject() : null;
    if (project && isArangoSearchEnabled()) {
      const edge = await queryArangoEdge(project.name, attrId, targetId);
      if (edge) {
        const requestUser = knowledgeContext.getStore()?.user || getKnowledgeUser(req);
        const sourceId = String(edge.source_id || "").replace(/^entity\//, "");
        const normalizedTargetId = String(edge.target_id || "").replace(/^entity\//, "");
        if (!canAccessKnowledge(db, requestUser, sourceId)
          || !canAccessKnowledge(db, requestUser, normalizedTargetId)) {
          return new Response("Not found", { status: 404 });
        }
        return Response.json(arangoEntityEdge(edge));
      }
      return new Response("Not found", { status: 404 });
    }

    const attr = db
      .query("SELECT * FROM attributes WHERE id = ?")
      .get(attrId) as any;
    if (!attr) return new Response("Not found", { status: 404 });

    try {
      const vals = JSON.parse(attr.value);
      const list = Array.isArray(vals) ? vals : [vals];
      const found = list.find((v: any) => {
        let tid = v?.id;
        if (tid && tid.startsWith("entity/")) tid = tid.replace("entity/", "");
        return tid === targetId;
      });

      if (found) {
        return Response.json(
          formatEdge({
            id,
            source: attr.node_id,
            target: targetId,
            type: attr.key,
            data: JSON.stringify({ isAttribute: true }),
          }),
        );
      }
    } catch {}

    return new Response("Not found", { status: 404 });
  }

  if (url.pathname === "/api/kb/relations/create" && method === "POST") {
    try {
      const body = (await req.json()) as any;
      const source = normalizeNodeId(body.source);
      const target = normalizeNodeId(body.target);
      const type = body.type || "related";
      const label = body.label || type;
      const isCustomProperty =
        body.custom === true || body.custom === "true";

      if (!source || !target) {
        return new Response("Missing source or target", { status: 400 });
      }

      const sourceNode = getNodeById(source);
      const targetNodeScoped = getNodeById(target);
      if (!sourceNode?.id || !targetNodeScoped?.id) {
        return new Response("Source or target node not found", { status: 404 });
      }

      const targetId = target;
      const targetName = targetNodeScoped?.name || targetId;

      const explicitExisting = resolveExistingRelationProperty(type, label);
      const picked = pickRelationPropertyByTypes(
        String(sourceNode?.type || "").trim(),
        String(targetNodeScoped?.type || "").trim(),
      );

      let propId = String(explicitExisting?.id || "").trim();
      let propName = String(explicitExisting?.name || "").trim();

      if (!propId && !isCustomProperty && picked.propertyId) {
        propId = String(picked.propertyId || "").trim();
        propName = String(
          picked.propertyName || picked.propertyId || "",
        ).trim();
      }

      if (!propId) {
        const customLabel = String(label || type || "").trim();
        const fallbackLabel = isCustomProperty
          ? customLabel || "related"
          : picked.headTypeName && picked.tailTypeName
            ? `${picked.headTypeName}关联${picked.tailTypeName}`
            : customLabel || "related";
        const fallbackKey =
          canonicalizePropertyKey(
            isCustomProperty ? customLabel : String(type || "").trim(),
          ) ||
          canonicalizePropertyKey(fallbackLabel) ||
          "related";
        const propRec = ensurePropertyRecord(
          fallbackKey,
          fallbackLabel,
          undefined,
          hasProjectScope ? { projectId: scopedProjectId } : {},
        );
        propId = String(propRec?.id || fallbackKey || "related").trim();
        propName = String(propRec?.name || fallbackLabel || propId).trim();
      }

      const entityValue: EntityAttributeValue = {
        "entity-type": "item",
        id: targetId,
        label: targetName,
        label_zh: targetName,
      };

      ensureAttributeRecord(source, propId, [entityValue], {
        datatype: "wikibase-entityid",
      });
      syncPropertyTypeForNode(propId, source);

      ensureRelationSchema(
        source,
        picked.headTypeName,
        propId,
        targetId,
        picked.tailTypeName,
      );

      const attr = db
        .query("SELECT * FROM attributes WHERE node_id = ? AND key = ?")
        .get(source, propId) as any;

      const displayLabel = propName || propId;

      return Response.json(
        formatEdge({
          id: attr.id + ":" + targetId,
          source,
          target: targetId,
          type: propId,
          label: displayLabel,
          data: JSON.stringify({ isAttribute: true }),
        }),
      );
    } catch (e) {
      console.error(e);
      return new Response("Error creating edge", { status: 500 });
    }
  }

  if (url.pathname.startsWith("/api/kb/relations/") && method === "DELETE") {
    const prefix = "/api/kb/relations/";
    let id = url.pathname.substring(prefix.length);

    if (id) {
      id = decodeURIComponent(id);
      const parts = id.split(":");
      if (parts.length >= 2) {
        const attrId = parts[0] as string;
        const targetId = parts.slice(1).join(":");

        const attr = db
          .query("SELECT * FROM attributes WHERE id = ?")
          .get(attrId) as any;
        if (attr) {
          try {
            const vals = JSON.parse(attr.value);
            let list = Array.isArray(vals) ? vals : [vals];
            const initialLen = list.length;
            list = list.filter((v: any) => {
              let tid = v?.id;
              if (tid && tid.startsWith("entity/"))
                tid = tid.replace("entity/", "");
              return tid !== targetId;
            });

            if (list.length !== initialLen) {
              if (list.length === 0) {
                db.run("DELETE FROM attributes WHERE id = ?", [attrId]);
              } else {
                db.run("UPDATE attributes SET value = ? WHERE id = ?", [
                  JSON.stringify(list),
                  attrId,
                ]);
              }
            }
          } catch {}
        }
      }
      return Response.json({ success: true });
    }
  }

  if (url.pathname === "/api/kb/stats" && method === "GET") {
    const nodeCount = hasProjectScope
      ? (db
          .query(`SELECT COUNT(*) as count FROM nodes WHERE ${scopedClause()}`)
          .get(scopedProjectId) as any)
      : (db.query("SELECT COUNT(*) as count FROM nodes").get() as any);
    const classCount = hasProjectScope
      ? (db
          .query("SELECT COUNT(*) as count FROM classes WHERE project_id = ?")
          .get(scopedProjectId) as any)
      : (db
          .query(
            "SELECT COUNT(*) as count FROM classes WHERE project_id IS NULL",
          )
          .get() as any);
    const propertyCount = hasProjectScope
      ? (db
          .query(
            "SELECT COUNT(*) as count FROM properties WHERE project_id = ?",
          )
          .get(scopedProjectId) as any)
      : (db
          .query(
            "SELECT COUNT(*) as count FROM properties WHERE project_id IS NULL",
          )
          .get() as any);
    const attributeCount = hasProjectScope
      ? (db
          .query(
            `SELECT COUNT(*) as count
             FROM attributes
             WHERE node_id IN (SELECT id FROM nodes WHERE ${scopedClause()})`,
          )
          .get(scopedProjectId) as any)
      : (db.query("SELECT COUNT(*) as count FROM attributes").get() as any);

    return Response.json({
      counts: {
        entity: nodeCount.count,
        link: attributeCount.count,
        instance: classCount.count,
        property: propertyCount.count,
      },
    });
  }

  return null;
}
