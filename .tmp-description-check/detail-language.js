// public/assets/scripts/detail-language.js
(function() {
  const modes = ["zh", "en", "bilingual"];
  let mode = "zh";
  try {
    const saved = localStorage.getItem("kb:knowledge-body-mode") || localStorage.getItem("kb:detail-language");
    if (modes.includes(saved))
      mode = saved;
  } catch {}
  let current = null;
  const parse = (value) => {
    if (typeof value !== "string")
      return value;
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" ? parsed : value;
    } catch {
      return value;
    }
  };
  const text = (value) => typeof value === "string" ? value : typeof value?.value === "string" ? value.value : "";
  function localized(doc, field, language) {
    const map = parse(doc[field]);
    const keys = language === "zh" ? ["zh", "zh-cn", "zh-hans", "zh-hant", "zh-tw"] : ["en", "en-gb", "en-us"];
    let value;
    if (map && typeof map === "object") {
      const key = keys.map((preferred) => Object.keys(map).find((key2) => key2.toLowerCase() === preferred)).find(Boolean);
      if (key)
        value = map[key];
    }
    if (value !== undefined)
      return field === "aliases_by_language" ? (Array.isArray(value) ? value : [value]).map(text).filter(Boolean).join(language === "en" ? ", " : "、") : text(value);
    if (map && typeof map === "object" && Object.keys(map).length)
      return "";
    const legacy = field === "labels" ? [doc[`label_${language}`], doc[`name_${language}`], ...language === "zh" ? [doc.name, doc.label] : []] : field === "descriptions" ? [doc[`desc_${language}`], doc[`description_${language}`], ...language === "zh" ? [doc.description, doc.summary] : []] : [doc[`aliases_${language}`], ...language === "zh" ? [doc.aliases, doc.alias] : []];
    const found = legacy.map(parse).find((value2) => value2 && (typeof value2 === "string" || Array.isArray(value2)));
    return Array.isArray(found) ? found.map(text).filter(Boolean).join(language === "en" ? ", " : "、") : text(found);
  }
  function renderField(id, field, missing) {
    const host = document.getElementById(id);
    if (!host)
      return;
    const link = id === "wikiTopTitle" ? document.getElementById("wikiTopLink") : null;
    host.replaceChildren();
    host.classList.toggle("detail-language-pair", mode === "bilingual");
    const languages = mode === "bilingual" ? ["en", "zh"] : [mode];
    for (const language of languages) {
      const column = document.createElement("span");
      column.dataset.detailFieldLanguage = language;
      column.className = "detail-language-value";
      column.lang = language;
      const value = document.createElement("span");
      const content = localized(current, field, language);
      value.textContent = content || (language === "zh" ? `暂无中文${missing}` : `No English ${field === "labels" ? "name" : field === "descriptions" ? "description" : "aliases"}`);
      if (field === "descriptions" && content) {
        value.replaceChildren();
        let offset = 0;
        for (const match of content.matchAll(/(?:^|[\s*])#([\p{L}\p{N}_?\-]+)/gu)) {
          const start = match.index + match[0].indexOf("#");
          value.append(document.createTextNode(content.slice(offset, start)));
          const chip = document.createElement("span");
          chip.className = "detail-alias-chip";
          chip.textContent = "#" + match[1];
          value.append(chip);
          offset = start + match[1].length + 1;
        }
        value.append(document.createTextNode(content.slice(offset)));
      }
      if (field === "aliases_by_language" && content) {
        value.className = "detail-alias-chips";
        value.replaceChildren();
        const raw = parse(current.aliases_by_language);
        const languageKeys = language === "zh" ? ["zh", "zh-cn", "zh-hans", "zh-hant", "zh-tw"] : ["en", "en-gb", "en-us"];
        const matchingKey = raw && typeof raw === "object" ? Object.keys(raw).find((key) => languageKeys.includes(key.toLowerCase())) : null;
        const entries = matchingKey ? (Array.isArray(raw[matchingKey]) ? raw[matchingKey] : [raw[matchingKey]]).map(text).filter(Boolean) : [content];
        entries.forEach((alias) => {
          const chip = document.createElement("span");
          chip.className = "detail-alias-chip";
          chip.textContent = alias;
          value.appendChild(chip);
        });
      }
      if (!content)
        value.className = "detail-language-missing";
      column.appendChild(value);
      host.appendChild(column);
    }
    if (link)
      host.appendChild(link);
    host.style.display = "";
  }
  function render() {
    if (!current)
      return;
    renderField("wikiTopTitle", "labels", "名称");
    renderField("wikiTopDesc", "descriptions", "描述");
    renderField("wikiAliases", "aliases_by_language", "别名");
    const tagLabel = document.querySelector("#wikiTags .detail-meta-label");
    if (tagLabel)
      tagLabel.textContent = mode === "en" ? "Tags" : mode === "bilingual" ? "Tags / 标签" : "标签";
    document.querySelectorAll("[data-detail-language]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.detailLanguage === mode));
    });
    const note = document.getElementById("detailLanguageNote");
    if (note)
      note.textContent = mode === "en" ? "Names, descriptions and aliases use stored language values. Use the article controls to choose its reading language." : "名称、描述和别名按语言显示；正文可独立选择中文、英文或段落对照。";
  }
  window.kbDetailLanguage = { localized, getMode() {
    return mode;
  }, setMode(value) {
    if (!modes.includes(value))
      return;
    mode = value;
    try {
      localStorage.setItem("kb:detail-language", mode);
    } catch {}
    render();
  }, show(doc) {
    current = doc;
    render();
  } };
  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-detail-language]");
    if (!button || !modes.includes(button.dataset.detailLanguage))
      return;
    mode = button.dataset.detailLanguage;
    try {
      localStorage.setItem("kb:detail-language", mode);
    } catch {}
    render();
  });
})();
