import { db } from "../db.ts";
import { getKnowledgeUser, isAdmin } from "../auth-context.ts";
import { marked } from "marked";
import { knowledgeText } from '../../shared/knowledge-text.ts';

marked.setOptions({
  gfm: true,
  breaks: false,
});

function normalizeMarkdownTables(md: string) {
  const source = String(md || "");
  if (!source) return "";
  const lines = source.split(/\r?\n/);
  const out: string[] = [];

  const normalizeTableLine = (line: string) =>
    String(line || "")
      .replace(/\uFF5C/g, "|")
      .replace(/[\uFF0D\u2014\u2013]/g, "-");

  const isTableLine = (line: string) => {
    const normalized = normalizeTableLine(line).trim();
    return normalized.includes("|");
  };

  const isDelimiterLine = (line: string) => {
    const normalized = normalizeTableLine(line).trim();
    if (!normalized.includes("|")) return false;
    const cells = normalized
      .split("|")
      .map((part) => part.trim())
      .filter(Boolean);
    if (!cells.length) return false;
    return cells.every((cell) => /^:?-{3,}:?$/.test(cell));
  };

  for (let i = 0; i < lines.length; i += 1) {
    const current = lines[i] ?? "";
    const next = i + 1 < lines.length ? (lines[i + 1] ?? "") : "";
    const isTableStart = isTableLine(current) && isDelimiterLine(next);
    if (isTableStart) {
      if (out.length && (out[out.length - 1] ?? "").trim() !== "") {
        out.push("");
      }
      out.push(normalizeTableLine(current));
      out.push(normalizeTableLine(next));
      i += 2;
      while (i < lines.length && isTableLine(lines[i] ?? "")) {
        out.push(normalizeTableLine(lines[i] ?? ""));
        i += 1;
      }
      if (out.length && (out[out.length - 1] ?? "").trim() !== "") {
        out.push("");
      }
      i -= 1;
      continue;
    }
    out.push(current);
  }

  return out.join("\n");
}

export async function handleWikiRoutes(req: Request, url: URL, method: string) {
  if (url.pathname === "/api/wiki/page/save" && method === "POST") {
    if (!getKnowledgeUser(req)) {
      return Response.json({ error: "请先登录" }, { status: 401 });
    }
    try {
      const body = (await req.json()) as any;
      const entityId = body.entityId || body.entity_id;
      const content = body.md ?? body.content ?? '';
      if (typeof content !== 'string') throw new TypeError('正文必须为文本');

      if (!entityId) {
        return new Response("Missing entity_id", { status: 400 });
      }

      const dbId = entityId.replace("entity/", "");
      const saved = db.transaction(() => {
        const node = db.query('SELECT wiki_md, data FROM nodes WHERE id = ?').get(dbId) as any;
        if (!node) return false;
        db.run('UPDATE nodes SET wiki_md = ?, updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [content, getKnowledgeUser(req).id, dbId]);
        return true;
      })();
      if (!saved) return Response.json({ error: '知识不存在' }, { status: 404 });

      return Response.json({ ok: true });
    } catch (e) {
      if (e instanceof TypeError) return Response.json({ error: e.message }, { status: 400 });
      console.error(e);
      return new Response("Error saving wiki", { status: 500 });
    }
  }

  if (url.pathname === "/api/wiki/page" && method === "GET") {
    const entityId =
      url.searchParams.get("entityId") || url.searchParams.get("entity_id");
    if (!entityId) {
      return new Response("Missing entity_id", { status: 400 });
    }

    const dbId = entityId.replace("entity/", "");
    const node = db
      .query("SELECT wiki_md, data FROM nodes WHERE id = ?")
      .get(dbId) as any;

    if (!node) return Response.json({ error: '知识不存在' }, { status: 404 });
    const md = knowledgeText(node);
    const normalizedMd = normalizeMarkdownTables(md);
    const html = md ? await marked.parse(normalizedMd) : "";

    return Response.json({
      page: {
        md,
        html,
      },
    });
  }

  if (url.pathname === "/api/wiki/page/revisions") {
    return Response.json([]);
  }

  if (url.pathname === "/api/wiki/backlinks") {
    return Response.json([]);
  }

  if (url.pathname === "/api/wiki/page/mentions") {
    return Response.json([]);
  }

  return null;
}
