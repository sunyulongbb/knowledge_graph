// @bun
// src/server/index.ts
import { createTopicsHandler } from "./topics.ts";
import { withSearchIndexRecovery } from "./search-index-recovery.ts";
import { createKnowledgeRecommendations } from "./knowledge-recommendations.ts";
import { categoryScope } from "./category-scope.ts";
import { createKnowledgeViews } from "./knowledge-views.ts";
import { apiErrorResponse } from "./api-error.ts";
import { EnterpriseKnowledgeSearch } from "./enterprise-search.ts";
import { createLearningHandler } from "./learning.ts";
import { createAccountActivity } from "./account-activity.ts";
import { createSqliteKnowledgeSync } from "./sqlite-knowledge-sync.ts";
import { EnterpriseSqliteBackup } from "./enterprise-sqlite-backup.ts";
import { createGraphCanvasHandler } from "./graph-canvases.ts";
import { enterpriseKnowledgeEnabled } from "./knowledge-mode.ts";
import { EnterpriseKnowledgeStore, ArangoElasticsearchSync, arangoNodeResponse } from "./enterprise-knowledge.ts";
import { ElasticsearchClient, ensureApplicationDatabase } from "./arangodb.ts";
import { createEnterpriseKnowledgeHandler } from "./routes/enterprise-knowledge.ts";
import { importEnterpriseOntologies } from "./enterprise-ontology-import.ts";
import { applicationPermissions } from "./application-access.ts";
import { networkInterfaces } from "os";
import { switchDatabase, adminDb, hashPassword, getProjectByIdentifier } from "./db.ts";
import { ensureInitialAdminAccount } from "./initial-admin.ts";
import { arangoUserDatabaseGrants, initializeArangoKnowledgeSync, syncArangoNativeUser } from "./arangodb.ts";
import { createApplicationHandler } from "./application-access.ts";
import { createUserProfileHandler } from "./user-profile.ts";
import { handleCoreKbRoutes } from "./routes/core-kb.ts";
import { handleReportRoutes } from "./routes/reports.ts";
import { handleAuthRoutes } from "./routes/auth.ts";
import { handleProjectRoutes } from "./routes/projects.ts";
import { handleSchemaRoutes } from "./routes/schema.ts";
import { serveStaticRoute } from "./static.ts";
import { handleWikiRoutes } from "./routes/wiki.ts";
import { handleChatRoutes } from "./routes/chat.ts";
import { handleSemanticMapRoutes } from "./routes/semantic-map.ts";
import { handleSparqlRoutes } from "./routes/sparql.ts";
import { handleInteractionRoutes } from "./routes/interactions.ts";
import { handleSystemAdminRoutes } from "./routes/system-admin.ts";
import { handlePipelineRoutes } from "./routes/pipeline.ts";
import { getCurrentUser, getKnowledgeUser } from "./auth-context.ts";
import { knowledgeContext } from "./knowledge-access.ts";
import { guardKnowledgeRequest, handleKnowledgeAccessRoutes } from "./routes/knowledge-access.ts";
import { handleJevRoutes } from "./routes/jev.ts";
var port = parseInt(process.env.PORT || "8080");
var hostname = process.env.HOST?.trim() || "0.0.0.0";
var initialAdmin = await ensureInitialAdminAccount(adminDb, hashPassword);
if (process.env.KNOWLEDGE_LEGACY_SQLITE_SYNC === "true" && !enterpriseKnowledgeEnabled()) {
  await initializeArangoKnowledgeSync(adminDb);
}
if (initialAdmin) {
  console.log(`
============================================================`);
  console.log("\u9996\u6B21\u8FD0\u884C\uFF1A\u5DF2\u81EA\u52A8\u521B\u5EFA\u7CFB\u7EDF\u7BA1\u7406\u5458\u8D26\u53F7");
  console.log(`\u7BA1\u7406\u5458\u8D26\u53F7: ${initialAdmin.username}`);
  console.log(`\u7BA1\u7406\u5458\u5BC6\u7801: ${initialAdmin.password}`);
  console.log("\u8BF7\u767B\u5F55\u540E\u7ACB\u5373\u4FEE\u6539\u5BC6\u7801\uFF0C\u5E76\u59A5\u5584\u4FDD\u5B58\u8BE5\u51ED\u636E\u3002");
  console.log(`\u6B64\u5BC6\u7801\u53EA\u4F1A\u5728\u672C\u6B21\u521B\u5EFA\u65F6\u663E\u793A\u3002
============================================================
`);
  const adminUser = adminDb.query("SELECT id, display_name FROM users WHERE username=?").get(initialAdmin.username);
  if (adminUser) {
    await syncArangoNativeUser(initialAdmin.username, initialAdmin.password, {
      id: Number(adminUser.id),
      displayName: String(adminUser.display_name || initialAdmin.username),
      role: "admin",
      active: true
    }, arangoUserDatabaseGrants(adminDb, Number(adminUser.id), "admin", true));
  }
}
var handleGraphCanvases = createGraphCanvasHandler(adminDb, getKnowledgeUser, getProjectByIdentifier);
console.log(`[Knowledge storage] ${enterpriseKnowledgeEnabled() ? "arangodb (Enterprise)" : "sqlite (Lite)"}`);
var enterpriseStore = enterpriseKnowledgeEnabled() ? EnterpriseKnowledgeStore.configured() : null;
var knowledgeViews = createKnowledgeViews({ db: adminDb, store: enterpriseStore, getUser: getKnowledgeUser, getProject: getProjectByIdentifier });
var accountActivity = createAccountActivity({ db: adminDb, store: enterpriseStore, getUser: getCurrentUser, getProject: getProjectByIdentifier });
var handleUserProfile = createUserProfileHandler(adminDb, getCurrentUser, accountActivity);
var handleTopics = createTopicsHandler({ db: adminDb, store: enterpriseStore, getUser: getCurrentUser, getProject: getProjectByIdentifier });
var handleLearning = createLearningHandler({ db: adminDb, store: enterpriseStore, getUser: getCurrentUser, getKnowledgeUser, getProject: getProjectByIdentifier });
var enterpriseBackup = enterpriseStore ? EnterpriseSqliteBackup.open(enterpriseStore, adminDb.filename) : undefined;
var handleApplications = createApplicationHandler(adminDb, getCurrentUser, {
  provisionKnowledge: enterpriseStore ? (name) => ensureApplicationDatabase(enterpriseStore.client, name) : undefined,
  initializeOntology: enterpriseStore ? (name, projectId, input) => importEnterpriseOntologies(enterpriseStore, name, projectId, input) : undefined
});
var enterpriseSync = enterpriseStore && process.env.ELASTICSEARCH_URL?.trim() ? new ArangoElasticsearchSync(enterpriseStore, new ElasticsearchClient({ url: process.env.ELASTICSEARCH_URL.trim().replace(/\/+$/, "") })) : undefined;
var handleEnterpriseKnowledge = enterpriseStore ? createEnterpriseKnowledgeHandler({
  store: enterpriseStore,
  sync: enterpriseSync,
  backup: enterpriseBackup,
  search: enterpriseSync ? new EnterpriseKnowledgeSearch(enterpriseStore, enterpriseSync.elasticsearch, () => {
    const counts = {};
    for (const table of ["knowledge_likes", "knowledge_comments", "knowledge_shares", "knowledge_favorites"]) {
      const rows = adminDb.query(`SELECT replace(knowledge_id, 'entity/', '') AS id, COUNT(*) AS total FROM ${table} GROUP BY 1`).all();
      for (const row of rows)
        counts[row.id] = (counts[row.id] || 0) + row.total;
    }
    return counts;
  }, (database) => {
    const project = getProjectByIdentifier(database);
    if (!project)
      return {};
    const rows = adminDb.query("SELECT node_id, view_count FROM knowledge_view_counts WHERE project_id=?").all(project.id);
    return Object.fromEntries(rows.map((row) => [row.node_id, Number(row.view_count) || 0]));
  }) : undefined,
  getUser: getKnowledgeUser,
  getProject: getProjectByIdentifier,
  canCreate: (user, project) => user.role === "admin" || applicationPermissions(adminDb, user, project).member,
  listProjects: () => adminDb.query("SELECT id,name FROM projects ORDER BY id").all(),
  serveMedia: serveStaticRoute,
  getSchema: (project) => ({
    classes: adminDb.query("SELECT * FROM classes WHERE project_id=? ORDER BY COALESCE(sort_order,rowid),name").all(project.id),
    ontologies: adminDb.query("SELECT * FROM ontologies WHERE project_id=?").all(project.id),
    properties: adminDb.query("SELECT * FROM properties WHERE project_id=?").all(project.id),
    ontology_properties: adminDb.query("SELECT op.* FROM ontology_properties op JOIN ontologies o ON o.id=op.ontology_id WHERE o.project_id=?").all(project.id)
  })
}) : null;
var recommendations = createKnowledgeRecommendations({
  db: adminDb,
  store: enterpriseStore,
  getUser: getKnowledgeUser,
  getProject: getProjectByIdentifier,
  search: async (req, url, contextUser) => {
    if (!enterpriseSync || !enterpriseStore)
      return Response.json({ error: "Elasticsearch recommendations are not configured" }, { status: 503 });
    const project = getProjectByIdentifier(url.searchParams.get("db") || "default");
    if (!project)
      return Response.json({ error: "\u5E94\u7528\u4E0D\u5B58\u5728" }, { status: 404 });
    const database = project.name;
    const definitions = await enterpriseStore.query(database, "RETURN DOCUMENT('knowledge_schema/definitions')");
    const categories = definitions[0]?.classes || [];
    const definedClasses = categories.map((row) => String(row.id));
    const selectedClasses = categoryScope(categories, url.searchParams.get("class_id"));
    if (!definedClasses.length)
      return Response.json({ nodes: [], total: 0 });
    const user = contextUser === undefined ? getKnowledgeUser(req) : contextUser;
    const search = new EnterpriseKnowledgeSearch(enterpriseStore, enterpriseSync.elasticsearch);
    const result = await withSearchIndexRecovery(() => search.search(database, user, {
      esOnly: true,
      definedClasses,
      hasMedia: url.searchParams.get("has_media") === "1",
      limit: Number(url.searchParams.get("limit") || 200),
      offset: Number(url.searchParams.get("offset") || 0),
      order: url.searchParams.get("order"),
      classIds: selectedClasses,
      ids: url.searchParams.has("ids") ? JSON.parse(url.searchParams.get("ids")) : undefined
    }), () => enterpriseSync.flush(database));
    return Response.json({ ...result, nodes: result.nodes.map((node) => arangoNodeResponse(node, user)) });
  }
});
var handleSqliteKnowledgeSync = createSqliteKnowledgeSync({
  db: adminDb,
  getUser: getCurrentUser,
  getProject: getProjectByIdentifier,
  store: enterpriseStore,
  sync: enterpriseSync
});
enterpriseSync?.start(async () => {
  const { body } = await enterpriseStore.client.system("/_api/database");
  const existing = new Set(body.result);
  return adminDb.query("SELECT name FROM projects ORDER BY id").all().map((project) => project.name).filter((name) => existing.has(name));
});
var server = Bun.serve({
  port,
  hostname,
  idleTimeout: 255,
  maxRequestBodySize: 5000 * 1024 * 1024,
  async fetch(req) {
    const method = req.method;
    let url = null;
    try {
      const host = req.headers.get("host") || "localhost";
      url = new URL(req.url, `http://${host}`);
    } catch (e) {
      const safePath = typeof req.url === "string" ? req.url.split("?")[0] : String(req.url);
      console.warn(`${method} - ${safePath} failed to parse URL:`, e);
      return new Response("Bad Request", { status: 400 });
    }
    try {
      const dbParam = url.searchParams.get("db");
      const skipSwitch = ["/api/kb/list_projects", "/api/kb/create_project"];
      if (!enterpriseKnowledgeEnabled() && dbParam && !skipSwitch.includes(url.pathname)) {
        try {
          switchDatabase(`${dbParam}.sqlite`);
        } catch (e) {}
      }
      const requestUrl = url;
      const response = await knowledgeContext.run({ user: getKnowledgeUser(req) }, async () => {
        const url2 = requestUrl;
        if (url2.pathname === "/api/kb/default-ontology") {
          const project = getProjectByIdentifier(url2.searchParams.get("db") || "default");
          if (!project)
            return Response.json({ error: "\u5E94\u7528\u4E0D\u5B58\u5728" }, { status: 404 });
          const user = getKnowledgeUser(req);
          if (!user || !(user.role === "admin" || applicationPermissions(adminDb, user, project).member))
            return Response.json({ error: "\u65E0\u6743\u8BBE\u7F6E\u6B64\u5E94\u7528" }, { status: 403 });
          const key = "default_ontology:" + project.id;
          if (method === "GET")
            return Response.json({ id: adminDb.query("SELECT value FROM settings WHERE key=?").get(key)?.value || "" });
          if (method === "PUT") {
            const body = await req.json();
            const id = String(body.id || "");
            if (id && !adminDb.query("SELECT id FROM ontologies WHERE id=? AND project_id=?").get(id, project.id))
              return Response.json({ error: "\u672C\u4F53\u4E0D\u5B58\u5728" }, { status: 400 });
            adminDb.run("INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)", [key, id]);
            return Response.json({ id });
          }
          return new Response("Method not allowed", { status: 405 });
        }
        const recommendationResponse = await recommendations.handle(req, url2);
        if (recommendationResponse)
          return recommendationResponse;
        const viewResponse = await knowledgeViews.handle(req, url2);
        if (viewResponse)
          return viewResponse;
        const activityResponse = await accountActivity.handle(req, url2);
        if (activityResponse)
          return activityResponse;
        const topicsResponse = await handleTopics(req, url2);
        if (topicsResponse)
          return topicsResponse;
        const learningResponse = await handleLearning(req, url2);
        if (learningResponse)
          return learningResponse;
        const sqliteSyncResponse = await handleSqliteKnowledgeSync(req, url2);
        if (sqliteSyncResponse)
          return sqliteSyncResponse;
        const enterpriseResponse = await handleEnterpriseKnowledge?.(req, url2, method);
        if (enterpriseResponse) {
          enterpriseResponse.headers.set("X-Knowledge-Storage", "arangodb");
          return enterpriseResponse;
        }
        const canvasResponse = await handleGraphCanvases(req, url2);
        if (canvasResponse)
          return canvasResponse;
        const profileResponse = await handleUserProfile(req, url2, method);
        if (profileResponse)
          return profileResponse;
        const applicationResponse = await handleApplications(req, url2, method);
        if (applicationResponse)
          return applicationResponse;
        const guardResponse = await guardKnowledgeRequest(req, url2, method);
        if (guardResponse)
          return guardResponse;
        const accessResponse = await handleKnowledgeAccessRoutes(req, url2, method);
        if (accessResponse)
          return accessResponse;
        const jevResponse = await handleJevRoutes(req, url2, method);
        if (jevResponse)
          return jevResponse;
        const projectRes = await handleProjectRoutes(req, url2, method);
        if (projectRes)
          return projectRes;
        const authRes = await handleAuthRoutes(req, url2, method);
        if (authRes)
          return authRes;
        const interactionRes = await handleInteractionRoutes(req, url2, method);
        if (interactionRes)
          return interactionRes;
        const systemAdminRes = await handleSystemAdminRoutes(req, url2, method);
        if (systemAdminRes)
          return systemAdminRes;
        const pipelineRes = await handlePipelineRoutes(req, url2, method);
        if (pipelineRes)
          return pipelineRes;
        const chatRes = await handleChatRoutes(req, url2, method);
        if (chatRes)
          return chatRes;
        const semanticMapRes = await handleSemanticMapRoutes(req, url2, method);
        if (semanticMapRes)
          return semanticMapRes;
        const sparqlRes = await handleSparqlRoutes(req, url2, method);
        if (sparqlRes)
          return sparqlRes;
        const reportRes = await handleReportRoutes(req, url2, method);
        if (reportRes)
          return reportRes;
        const staticResponse = await serveStaticRoute(req, url2.pathname);
        if (staticResponse)
          return staticResponse;
        const coreKbRes = await handleCoreKbRoutes(req, url2, method);
        if (coreKbRes)
          return coreKbRes;
        const schemaRes = await handleSchemaRoutes(req, url2, method);
        if (schemaRes)
          return schemaRes;
        const wikiRes = await handleWikiRoutes(req, url2, method);
        if (wikiRes)
          return wikiRes;
        return new Response("Not Found", { status: 404 });
      });
      const countedResponse = await knowledgeViews.decorate(response, requestUrl);
      if (requestUrl.pathname.startsWith("/api/"))
        countedResponse.headers.set("Cache-Control", "private, no-store");
      return countedResponse;
    } catch (e) {
      console.warn(`${method} - ${url && url.pathname ? url.pathname : "unknown"} failed`, e);
      if (url.pathname.startsWith("/api/"))
        return apiErrorResponse(e);
      return new Response("Internal Server Error", { status: 500 });
    }
  }
});
console.log("Listening on " + hostname + ":" + server.port);
console.log("\u672C\u673A\u8BBF\u95EE\uFF1Ahttp://localhost:" + server.port);
if (hostname === "0.0.0.0" || hostname === "::") {
  const addresses = new Set(Object.values(networkInterfaces()).flatMap((items) => (items || []).filter((item) => !item.internal && item.family === "IPv4").map((item) => item.address)));
  for (const address of addresses)
    console.log("\u5C40\u57DF\u7F51\u8BBF\u95EE\uFF1Ahttp://" + address + ":" + server.port);
}
