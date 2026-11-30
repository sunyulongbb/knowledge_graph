// public/assets/scripts/target-profile.js
(() => {
  const $ = (id2) => document.getElementById(id2);
  const params = new URLSearchParams(location.search);
  const id = params.get("id");
  const db = params.get("db") || "default";
  const stringify = (value) => typeof value === "string" ? value : value == null ? "" : JSON.stringify(value, null, 2);
  const label = (value) => {
    if (typeof value === "string")
      return value;
    if (Array.isArray(value))
      return value.map(label).filter(Boolean).join("、");
    return value ? label(value.zh || value["zh-cn"] || value.en || value.value || Object.values(value)[0]) : "";
  };
  const element = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text != null)
      node.textContent = text;
    if (className)
      node.className = className;
    return node;
  };
  const empty = (host) => host.append(element("p", "暂无记录", "empty"));
  const row = (host, key, value) => {
    const item = element("div", null, "row");
    item.append(element("b", key), element("span", stringify(value)));
    host.append(item);
  };
  const profileUrl = (target) => {
    const url = new URL("/target-profile", location.origin);
    url.searchParams.set("db", db);
    url.searchParams.set("id", target);
    return url.href;
  };
  const back = new URL("/" + encodeURIComponent(db) + "/detail", location.origin);
  back.searchParams.set("id", id || "");
  $("back").href = back.href;
  async function api(path) {
    const url = new URL(path, location.origin);
    url.searchParams.set("db", db);
    url.searchParams.set("id", id);
    const response = await fetch(url, { credentials: "same-origin" });
    if (!response.ok)
      throw new Error(`请求失败 (${response.status})`);
    return response.json();
  }
  let attributes = [];
  function renderAttributes() {
    $("attributes").replaceChildren();
    const query = $("search").value.toLowerCase();
    attributes.filter((item) => stringify(item).toLowerCase().includes(query)).forEach((item) => row($("attributes"), label(item.property_label_zh || item.property_label || item.property || item.name || item.key) || "属性", item.value ?? item.val ?? item.text ?? item));
    if (!$("attributes").children.length)
      empty($("attributes"));
  }
  async function load() {
    if (!id) {
      $("status").textContent = "缺少目标 ID，请从知识详情页进入。";
      return;
    }
    $("refresh").disabled = true;
    $("status").textContent = "正在同步目标档案…";
    try {
      const results = await Promise.allSettled([api("/api/kb/node"), api("/api/kb/node/attributes"), api("/api/kb/node/relation-insights")]);
      if (results[0].status !== "fulfilled")
        throw results[0].reason;
      const data = results[0].value;
      const doc = data.node || data.doc;
      if (!doc)
        throw new Error("未找到目标或无访问权限");
      const insights = results[2].status === "fulfilled" ? results[2].value : {};
      const neighbors = insights.neighbors || data.neighbors || [];
      attributes = results[1].status === "fulfilled" ? results[1].value.items || [] : [];
      ["images", "identity", "metrics", "network", "relations", "metadata"].forEach((key) => $(key).replaceChildren());
      const name = label(doc.label_zh || doc.name || doc.label || doc.labels) || id;
      $("name").textContent = name;
      document.title = name + " · 目标画像";
      $("description").textContent = label(doc.description || doc.descriptions || doc.summary) || "暂无描述";
      row($("identity"), "目标标识", doc._id || doc.id || id);
      row($("identity"), "所属知识库", db);
      row($("identity"), "别名", label(doc.aliases_by_language || doc.aliases) || "暂无记录");
      const imageValues = doc.images || doc.image || [];
      let images = imageValues;
      if (typeof images === "string") {
        try {
          images = JSON.parse(images);
        } catch {
          images = [images];
        }
      }
      for (const value of Array.isArray(images) ? images : [images]) {
        try {
          const url = new URL(typeof value === "string" ? value : value.url || value.src, location.origin);
          if (url.origin !== location.origin || !url.pathname.startsWith("/static/uploads/"))
            continue;
          const img = element("img");
          img.src = url.href;
          img.alt = name;
          img.loading = "lazy";
          $("images").append(img);
        } catch {}
      }
      for (const [title, count] of [["属性记录", attributes.length], ["关联记录", neighbors.length], ["档案字段", Object.keys(doc).length]]) {
        const card = element("div", title, "metric");
        card.append(element("strong", count));
        $("metrics").append(card);
      }
      $("network").append(element("div", name, "node core"));
      for (const item of neighbors) {
        const target = item.node || item;
        const edge = item.edge || {};
        const targetId = target._id || target.id || target._key;
        const title = label(target.label_zh || target.name || target.label || target.labels) || targetId || "关联目标";
        const relation = label(edge.property_label_zh || edge.property_label || edge.label || edge.property || item.relation) || "关联关系";
        const card = element(targetId ? "a" : "div", title, "node");
        if (targetId)
          card.href = profileUrl(targetId);
        card.append(element("small", relation));
        $("network").append(card);
        const detail = element("div", null, "row");
        const link = element(targetId ? "a" : "span", title);
        if (targetId)
          link.href = profileUrl(targetId);
        detail.append(link, element("p", relation));
        $("relations").append(detail);
      }
      if (!neighbors.length)
        empty($("relations"));
      const source = data.page?.html || doc.html || data.page?.content || doc.content || doc.text || "";
      const parsed = new DOMParser().parseFromString(stringify(source), "text/html");
      parsed.querySelectorAll("script,style,iframe,object").forEach((node) => node.remove());
      $("article").textContent = parsed.body.textContent.trim() || "暂无正文";
      Object.entries(doc).forEach(([key, value]) => row($("metadata"), key, value));
      $("attributeCount").textContent = `(${attributes.length})`;
      renderAttributes();
      const failures = results.slice(1).filter((result) => result.status === "rejected").length;
      $("status").textContent = `档案快照 · 更新于 ${new Date().toLocaleString("zh-CN")} · ${failures ? "部分数据加载失败，可刷新重试" : "数据加载完成"}`;
    } catch (error) {
      $("status").textContent = "加载失败：" + error.message;
    } finally {
      $("refresh").disabled = false;
    }
  }
  $("search").addEventListener("input", renderAttributes);
  $("refresh").onclick = load;
  $("fullscreen").onclick = async () => {
    try {
      if (document.fullscreenElement)
        await document.exitFullscreen();
      else
        await document.documentElement.requestFullscreen();
    } catch {
      $("status").textContent = "浏览器未允许全屏，请使用浏览器全屏功能。";
    }
  };
  const tick = () => $("clock").textContent = new Date().toLocaleString("zh-CN");
  tick();
  setInterval(tick, 1000);
  load();
})();
