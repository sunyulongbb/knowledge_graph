// public/assets/scripts/detail-editor.js
(function() {
  let context = null;
  let active = null;
  const fields = { wikiTopTitle: ["labels", "name", "名称"], wikiTopDesc: ["descriptions", "description", "描述"], wikiAliases: ["aliases_by_language", "aliases", "别名"] };
  const lines = (value) => [...new Set(value.split(/\r?\n/).map((text) => text.trim()).filter(Boolean))];
  function cancel() {
    if (!active || active.saving)
      return;
    const item = active;
    active = null;
    item.host.replaceChildren(...item.original);
    item.host.classList.remove("detail-field-editing");
  }
  function begin(host, language) {
    if (!context?.doc.can_edit || active)
      return;
    const snapshot = context;
    const [field, legacy, title] = fields[host.id];
    const lang = language || (window.kbDetailLanguage.getMode() === "en" ? "en" : "zh");
    const multilingual = Boolean(snapshot.doc.labels && typeof snapshot.doc.labels === "object");
    const raw = snapshot.doc[field]?.[lang];
    const value = field === "aliases_by_language" && Array.isArray(raw) ? raw.map((item2) => typeof item2 === "string" ? item2 : item2.value).join(`
`) : window.kbDetailLanguage.localized(snapshot.doc, field, lang);
    const original = Array.from(host.childNodes);
    const editor = document.createElement(host.id === "wikiTopTitle" ? "input" : "textarea");
    editor.className = "detail-field-input";
    editor.value = value;
    editor.setAttribute("aria-label", title);
    if (editor.tagName === "TEXTAREA")
      editor.rows = 3;
    if (field === "descriptions")
      editor.placeholder = "#?? #?????";
    const tools = document.createElement("span");
    tools.className = "detail-field-tools";
    const saveButton = document.createElement("button");
    saveButton.type = "button";
    saveButton.className = "btn";
    saveButton.textContent = "保存";
    const cancelButton = document.createElement("button");
    cancelButton.type = "button";
    cancelButton.className = "btn";
    cancelButton.textContent = "取消";
    const status = document.createElement("span");
    status.setAttribute("role", "status");
    tools.append(saveButton, cancelButton, status);
    host.replaceChildren(editor, tools);
    host.classList.add("detail-field-editing");
    const item = { host, original, saving: false };
    active = item;
    cancelButton.onclick = cancel;
    async function save() {
      if (item.saving || active !== item)
        return;
      const text = editor.value.trim();
      if (field === "labels" && !text) {
        status.textContent = "请填写名称";
        editor.focus();
        return;
      }
      if (editor.value === value) {
        cancel();
        return;
      }
      const body = { id: snapshot.doc.id || snapshot.doc._id };
      if (multilingual)
        body[field] = { ...snapshot.doc[field], [lang]: field === "aliases_by_language" ? lines(text) : text };
      else
        body[legacy] = field === "aliases_by_language" ? lines(text) : text;
      if (field === "descriptions") {
        const hashtags = [...text.matchAll(/(?:^|[\s*])#([\p{L}\p{N}_?\-]+)/gu)].map((match) => match[1]);
        let existing = snapshot.doc.tags || [];
        if (typeof existing === "string") {
          try {
            existing = JSON.parse(existing);
          } catch {
            existing = [];
          }
        }
        body.tags = [...new Set([...Array.isArray(existing) ? existing : [], ...hashtags])];
      }
      item.saving = true;
      editor.disabled = saveButton.disabled = cancelButton.disabled = true;
      status.textContent = "正在保存…";
      try {
        const url = new URL("/api/kb/nodes/update", location.origin);
        url.searchParams.set("db", snapshot.database);
        const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.ok)
          throw new Error(result.error || result.message || "保存失败，请重试");
        item.saving = false;
        cancel();
        if (context === snapshot)
          await snapshot.refresh();
        window.dispatchEvent(new CustomEvent("kb:knowledge-updated", { detail: { id: body.id, node: result.node, db: snapshot.database } }));
      } catch (error) {
        status.textContent = error.message;
      } finally {
        item.saving = false;
        editor.disabled = saveButton.disabled = cancelButton.disabled = false;
      }
    }
    saveButton.onclick = save;
    editor.addEventListener("keydown", (event) => {
      if (event.isComposing)
        return;
      if (event.key === "Escape") {
        event.preventDefault();
        cancel();
      }
      if (event.key === "Enter" && (editor.tagName === "INPUT" || event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        save();
      }
    });
    editor.focus();
    editor.select();
  }
  document.addEventListener("dblclick", (event) => {
    if (event.target.closest("a,button,input,textarea"))
      return;
    const host = event.target.closest("#wikiTopTitle,#wikiTopDesc,#wikiAliases");
    if (!host)
      return;
    const column = event.target.closest("[data-detail-field-language]");
    begin(host, column?.dataset.detailFieldLanguage);
  });
  window.kbDetailEditor = {
    reset() {
      cancel();
      context = null;
    },
    show(doc, refresh) {
      context = { doc, refresh, database: window.getCurrentDbParam() || "default" };
      const button = document.getElementById("btnDetailEditKnowledge");
      if (button)
        button.hidden = true;
      for (const id of Object.keys(fields)) {
        const host = document.getElementById(id);
        if (!host)
          continue;
        host.classList.toggle("detail-field-editable", Boolean(doc.can_edit));
        if (doc.can_edit)
          host.title = "双击编辑";
        else
          host.removeAttribute("title");
      }
    }
  };
})();
