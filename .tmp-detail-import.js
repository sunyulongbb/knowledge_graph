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
        const hashtags = [...text.matchAll(/(?:^|[\s*])#([\p{L}\p{M}\p{N}_\u00B7\u2027\u30FB\u0387\-]+)/gu)].map((match) => match[1]);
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
  function splitImportValues(text) {
    const result = [];
    let main = "", qualifier = "", stack = [], notes = [];
    const push = () => {
      if (!main.trim())
        throw Error("Empty attribute value");
      result.push({ value: main.trim(), qualifier: notes.join("; ") });
      main = "";
      notes = [];
    };
    for (const char of text) {
      if (char === "(" || char === "（") {
        if (stack.length)
          qualifier += char;
        stack.push(char);
        continue;
      }
      if (char === ")" || char === "）") {
        const expected = char === ")" ? "(" : "（";
        if (stack.pop() !== expected)
          throw Error("Mismatched parentheses");
        if (stack.length)
          qualifier += char;
        else {
          if (qualifier.trim())
            notes.push(qualifier.trim());
          qualifier = "";
        }
        continue;
      }
      if (stack.length)
        qualifier += char;
      else if (char === "、")
        push();
      else
        main += char;
    }
    if (stack.length)
      throw Error("Unclosed parentheses");
    push();
    return result;
  }
  function parseImportTimeRange(text) {
    const date = String.raw`\d{4}(?:(?:\u5e74|[-/])\d{1,2}(?:(?:\u6708|[-/])\d{1,2}\u65e5?)?\u6708?)?\u5e74?`;
    const match = text.trim().match(new RegExp("^(" + date + ")\\s*(?:-|–|—|~|～|至)\\s*(" + date + ")$"));
    if (!match)
      return null;
    const parse = (raw) => {
      const parts = raw.match(/\d+/g).map(Number), [year, month, day] = parts;
      if (month !== undefined && (month < 1 || month > 12))
        throw Error("Invalid range month");
      if (day !== undefined && (day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()))
        throw Error("Invalid range day");
      const pad = (value) => String(value).padStart(2, "0");
      return { time: "+" + year + "-" + (month ? pad(month) : "00") + "-" + (day ? pad(day) : "00") + "T00:00:00Z", precision: day ? 11 : month ? 10 : 9, timezone: 0, before: 0, after: 0, calendarmodel: "http://www.wikidata.org/entity/Q1985727" };
    };
    const start = parse(match[1]), end = parse(match[2]);
    const bound = (value, upper) => {
      const [year, month, day] = value.time.slice(1, 11).split("-").map(Number);
      const m = month || (upper ? 12 : 1);
      const d = day || (upper ? new Date(Date.UTC(year, m, 0)).getUTCDate() : 1);
      return year * 1e4 + m * 100 + d;
    };
    if (bound(start, false) > bound(end, true))
      throw Error("Range start must not follow end");
    return { start, end };
  }
  function parseImportDimensions(text) {
    const cleaned = text.trim().replace(/\\+$/, "").trim();
    const dimension = String.raw`(\u5bbd|\u9ad8|\u957f|\u6df1|\u539a)`;
    const number = String.raw`(\d+(?:\.\d+)?)`;
    const unit = String.raw`(\u6beb\u7c73|\u5398\u7c73|\u7c73|mm|cm|m)`;
    const match = cleaned.match(new RegExp("^" + dimension + "\\s*" + number + "\\s*" + unit + "?\\s*[xX×*]\\s*" + dimension + "\\s*" + number + "\\s*" + unit + "?$", "i"));
    if (!match) {
      const plain = cleaned.match(new RegExp("^" + number + "\\s*" + unit + "?\\s*[xX×*]\\s*" + number + "\\s*" + unit + "?$", "i"));
      if (!plain)
        return null;
      const [, firstAmount2, firstUnit2, secondAmount2, secondUnit2] = plain;
      if (!firstUnit2 && !secondUnit2)
        return null;
      const units2 = { "毫米": "Q174789", mm: "Q174789", "厘米": "Q174728", cm: "Q174728", "米": "Q11573", m: "Q11573" };
      return [[firstAmount2, firstUnit2 || secondUnit2], [secondAmount2, secondUnit2 || firstUnit2]].map(([amount, label], index) => ({ dimension: "尺寸 " + (index + 1), amount, unit: "http://www.wikidata.org/entity/" + units2[label.toLowerCase()], unitLabel: label }));
    }
    const [, first, firstAmount, firstUnit, second, secondAmount, secondUnit] = match;
    if (!firstUnit && !secondUnit)
      return null;
    if (first === second)
      throw Error("Duplicate dimension");
    const units = { "毫米": "Q174789", mm: "Q174789", "厘米": "Q174728", cm: "Q174728", "米": "Q11573", m: "Q11573" };
    return [[first, firstAmount, firstUnit || secondUnit], [second, secondAmount, secondUnit || firstUnit]].map(([dimension2, amount, label]) => ({ dimension: dimension2, amount, unit: "http://www.wikidata.org/entity/" + units[label.toLowerCase()], unitLabel: label }));
  }
  function showTextImport(doc) {
    const section = document.getElementById("detailAttrSection");
    if (!section)
      return;
    section.querySelector(".detail-text-import")?.remove();
    if (!doc.can_edit)
      return;
    const wrap = document.createElement("details");
    wrap.className = "detail-text-import";
    const summary = document.createElement("summary");
    summary.textContent = "粘贴文本导入属性";
    const input = document.createElement("textarea");
    input.rows = 8;
    input.style.cssText = "width:100%;box-sizing:border-box;margin:12px 0";
    input.placeholder = "每行一项：属性名：属性值";
    const preview = document.createElement("div");
    preview.style.cssText = "display:grid;gap:8px;margin-top:12px";
    const parse = () => input.value.split(/\r?\n/).filter((line) => line.trim()).map((line, index) => {
      const match = line.match(/^\s*([^:\uFF1A]+)[:\uFF1A]\s*(.+?)\s*$/);
      if (!match)
        throw Error("Line " + (index + 1) + ": expected name: value");
      return { name: match[1].trim(), value: match[2].trim() };
    });
    const inspect = document.createElement("button");
    inspect.type = "button";
    inspect.className = "btn";
    inspect.textContent = "解析预览";
    const save = document.createElement("button");
    save.type = "button";
    save.className = "btn";
    save.textContent = "导入属性";
    save.disabled = true;
    const status = document.createElement("span");
    status.setAttribute("role", "status");
    let rows = [];
    input.oninput = () => {
      save.disabled = true;
    };
    const snapshot = context;
    const api = async (path, body) => {
      const url = new URL(path, location.origin);
      url.searchParams.set("db", snapshot.database);
      const response = await fetch(url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {});
      const result = await response.json();
      if (!response.ok)
        throw Error(result.error || "Import failed");
      return result;
    };
    async function recognize(row) {
      const raw = row.value;
      if (row.dimension)
        return { ...row, datatype: "quantity", parsed: { amount: row.amount, unit: row.unit, unit_label: row.unitLabel }, note: "quantity" };
      const range = parseImportTimeRange(raw);
      if (range)
        return { ...row, datatype: "time-range", parsed: range, note: "time range" };
      const normalize = (value) => String(value || "").normalize("NFKC").replace(/[\s\u00b7\u2027\u30fb\u0387\u2022\-\u2010-\u2015]/gu, "").toLocaleLowerCase();
      const strings = (value) => {
        if (typeof value === "string") {
          try {
            const parsed = JSON.parse(value);
            if (parsed && typeof parsed === "object")
              return strings(parsed);
          } catch {}
          return [value];
        }
        if (Array.isArray(value))
          return value.flatMap(strings);
        if (value && typeof value === "object")
          return Object.values(value).flatMap(strings);
        return [];
      };
      const candidates = new Map;
      const queries = [raw, ...raw.split(/[\s\u00b7\u2027\u30fb\u0387\u2022\-\u2010-\u2015]+/u).filter((part) => part.length >= 2).sort((a, b) => b.length - a.length)];
      for (const query of [...new Set(queries)].slice(0, 4)) {
        const result = await api("/api/kb/entity_search?limit=100&q=" + encodeURIComponent(query));
        for (const node of result.nodes || result.items || [])
          candidates.set(node.id || node._id, node);
      }
      const names = (node) => [node.name, node.label, node.label_zh, ...strings(node.labels), ...strings(node.aliases), ...strings(node.aliases_by_language)];
      const exact = [...candidates.values()].filter((node) => names(node).some((value) => String(value || "").normalize("NFKC").trim().toLocaleLowerCase() === raw.normalize("NFKC").trim().toLocaleLowerCase()));
      const matches = exact.length ? exact : [...candidates.values()].filter((node) => names(node).some((value) => normalize(value) === normalize(raw)));
      if (matches.length === 1) {
        const node = matches[0];
        return { ...row, datatype: "wikibase-item", parsed: { id: node.id || node._id, "entity-type": "item", label: node.name || node.label_zh || raw }, note: "object" };
      }
      if (matches.length > 1)
        return { ...row, datatype: "string", parsed: raw, note: "ambiguous: text" };
      const coordinate = raw.match(/^\s*([+-]?\d+(?:\.\d+)?)\s*[,\uff0c]\s*([+-]?\d+(?:\.\d+)?)\s*$/);
      if (coordinate && Math.abs(+coordinate[1]) <= 90 && Math.abs(+coordinate[2]) <= 180)
        return { ...row, datatype: "globe-coordinate", parsed: { latitude: +coordinate[1], longitude: +coordinate[2] }, note: "latitude, longitude" };
      if (/^[12]\d{3}(?:[-/\u5e74]\d{1,2}(?:[-/\u6708]\d{1,2}\u65e5?)?\u6708?)?$/.test(raw))
        return { ...row, datatype: "time", parsed: { date: raw }, note: "time" };
      if (/^https?:\/\/\S+$/i.test(raw))
        return { ...row, datatype: "url", parsed: raw, note: "URL" };
      if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw))
        return { ...row, datatype: "quantity", parsed: { amount: raw, unit: "1" }, note: "quantity" };
      return { ...row, datatype: "string", parsed: raw, note: "text" };
    }
    let changingTypes = 0;
    async function convertType(row, datatype) {
      const raw = row.value;
      if (datatype === "time-range") {
        const range = parseImportTimeRange(raw);
        if (!range)
          throw Error("Invalid time range");
        return range;
      }
      if (datatype === "string")
        return raw;
      if (datatype === "wikibase-item") {
        const recognized = await recognize(row);
        if (recognized.datatype !== "wikibase-item")
          throw Error("未找到唯一匹配的知识对象，请检查知识名称或别名");
        return recognized.parsed;
      }
      if (datatype === "quantity") {
        if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw))
          throw Error("Invalid quantity");
        return { amount: raw, unit: row.unit || "1", ...row.unitLabel ? { unit_label: row.unitLabel } : {} };
      }
      if (datatype === "globe-coordinate") {
        const parts = raw.split(/[,\uff0c]/).map((value) => Number(value.trim()));
        if (parts.length !== 2 || raw.split(/[,\uff0c]/).some((value) => !value.trim()) || !parts.every(Number.isFinite) || Math.abs(parts[0]) > 90 || Math.abs(parts[1]) > 180)
          throw Error("Invalid latitude, longitude");
        return { latitude: parts[0], longitude: parts[1] };
      }
      if (datatype === "url") {
        const url = new URL(raw);
        if (!["http:", "https:"].includes(url.protocol))
          throw Error("Invalid URL");
        return raw;
      }
      if (datatype === "time") {
        if (!/^[12]\d{3}(?:[-/\u5e74]\d{1,2}(?:[-/\u6708]\d{1,2}\u65e5?)?\u6708?)?$/.test(raw))
          throw Error("Invalid date");
        return { date: raw };
      }
      throw Error("Unsupported datatype");
    }
    function renderPreview() {
      preview.replaceChildren();
      for (const row of rows) {
        const line = document.createElement("div");
        line.style.cssText = "display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:8px;border-bottom:1px solid var(--border)";
        const text = document.createElement("span");
        text.style.flex = "1";
        text.textContent = row.name + " : " + (row.dimension ? row.dimension + " " : "") + row.value + (row.unitLabel ? " " + row.unitLabel : "") + (row.qualifier ? " (" + row.qualifier + ")" : "");
        const select = document.createElement("select");
        select.className = "kb-select";
        select.setAttribute("aria-label", row.name + " datatype");
        for (const [value, label] of [["wikibase-item", "知识对象"], ["string", "文本"], ["time", "时间"], ["time-range", "时间范围"], ["globe-coordinate", "地理坐标"], ["quantity", "数值"], ["url", "网址"]]) {
          const option = document.createElement("option");
          option.value = value;
          option.textContent = label;
          select.append(option);
        }
        select.value = row.datatype;
        const message = document.createElement("span");
        message.setAttribute("role", "status");
        select.onchange = async () => {
          const previous = row.datatype;
          select.disabled = true;
          changingTypes++;
          save.disabled = inspect.disabled = true;
          try {
            const parsed = await convertType(row, select.value);
            row.datatype = select.value;
            row.parsed = parsed;
            message.textContent = "";
          } catch (error) {
            select.value = previous;
            message.textContent = error.message;
          } finally {
            select.disabled = false;
            changingTypes--;
            save.disabled = inspect.disabled = changingTypes > 0;
          }
        };
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "btn";
        remove.textContent = "删除";
        remove.setAttribute("aria-label", "删除 " + row.name + " : " + row.value);
        remove.onclick = () => {
          if (changingTypes)
            return;
          rows = rows.filter((item) => item !== row);
          renderPreview();
          save.disabled = rows.length === 0;
        };
        line.append(text, select, remove, message);
        preview.append(line);
      }
    }
    inspect.onclick = async () => {
      inspect.disabled = save.disabled = true;
      input.disabled = true;
      try {
        const parsed = parse();
        if (!parsed.length)
          throw Error("Empty input");
        rows = [];
        for (const row of parsed) {
          status.textContent = rows.length + 1 + " / " + parsed.length;
          for (const part of splitImportValues(row.value)) {
            const dimensions = parseImportDimensions(part.value);
            if (dimensions)
              for (const dimension of dimensions)
                rows.push(await recognize({ ...row, ...part, ...dimension, value: dimension.amount }));
            else
              rows.push(await recognize({ ...row, ...part }));
          }
        }
        renderPreview();
        save.disabled = false;
        status.textContent = "";
      } catch (error) {
        status.textContent = error.message;
        save.disabled = true;
      } finally {
        inspect.disabled = false;
        input.disabled = false;
      }
    };
    save.onclick = async () => {
      preview.querySelectorAll("select,button").forEach((control) => {
        control.disabled = true;
      });
      save.disabled = inspect.disabled = true;
      input.disabled = true;
      let completed = 0;
      try {
        const nodeId = doc.id || doc._id;
        const definitions = await api("/api/kb/properties");
        const properties = Array.isArray(definitions) ? definitions : definitions.items || definitions.properties || [];
        const existingResult = await api("/api/kb/node/attributes?id=" + encodeURIComponent(nodeId));
        const existing = Array.isArray(existingResult) ? existingResult : existingResult.items || existingResult.attributes || [];
        for (const row of rows) {
          const storageDatatype = row.datatype === "time-range" ? "time" : row.datatype;
          let property = properties.find((item) => item.name === row.name || item.label === row.name || item.property_label_zh === row.name);
          if (!property) {
            const result = await api("/api/kb/property_create", { name: row.name, datatype: storageDatatype });
            property = { id: result.id, name: row.name, datatype: storageDatatype };
            properties.push(property);
          }
          if (property.datatype !== storageDatatype && property.datatype !== "string")
            throw Error(row.name + ": existing datatype conflicts with detected " + row.datatype);
          if (property.datatype === "string" && storageDatatype !== "string")
            await api("/api/kb/property_update", { id: property.id, datatype: storageDatatype });
          if (doc.type)
            await api("/api/kb/ontology/property", { ontology_id: doc.type, property_id: property.id });
          const old = existing.find((item) => item.property === property.id && JSON.stringify(item.value) === JSON.stringify(row.parsed));
          const qualifiers = row.qualifier ? { description: [{ snaktype: "value", property: "description", datatype: "string", datavalue: { type: "string", value: row.qualifier } }] } : {};
          if (row.dimension && row.datatype === "quantity")
            qualifiers.dimension = [{ snaktype: "value", property: "dimension", datatype: "string", datavalue: { type: "string", value: row.dimension } }];
          if (row.datatype === "time-range")
            qualifiers.P582 = [{ snaktype: "value", property: "P582", datatype: "time", datavalue: { type: "time", value: row.parsed.end } }];
          await api("/api/kb/attributes/save", { id: old?.id, node_id: nodeId, property: property.id, property_name_snapshot: row.name, datatype: storageDatatype, value: row.datatype === "time-range" ? row.parsed.start : row.parsed, qualifiers });
          completed++;
          status.textContent = completed + " / " + rows.length;
        }
        await snapshot.refresh();
      } catch (error) {
        status.textContent = completed + " / " + rows.length + " : " + error.message;
      } finally {
        save.disabled = inspect.disabled = false;
        input.disabled = false;
        preview.querySelectorAll("select,button").forEach((control) => {
          control.disabled = false;
        });
      }
    };
    wrap.append(summary, input, inspect, save, status, preview);
    section.prepend(wrap);
  }
  window.kbDetailEditor = {
    reset() {
      cancel();
      context = null;
    },
    show(doc, refresh) {
      context = { doc, refresh, database: window.getCurrentDbParam() || "default" };
      showTextImport(doc);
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
