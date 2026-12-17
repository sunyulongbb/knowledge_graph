// 关系面板重展示轻编辑模式
const byId =
  (window.kbApp &&
    kbApp.dom &&
    typeof kbApp.dom.byId === "function" &&
    kbApp.dom.byId) ||
  ((id) => document.getElementById(id));
const attrForm = byId("attrForm");
const btnShowAttrForm = byId("btnShowAttrForm");
const attrFormBody = byId("attrFormBody");
function resetEditingRow() {
  if (typeof window.kbResetAttrEditingRow === "function") {
    window.kbResetAttrEditingRow();
    return;
  }
  const hiddenRow = document.querySelector("#attrList .attr-editing-hidden");
  if (hiddenRow) hiddenRow.classList.remove("attr-editing-hidden");
  if (attrFormBody) attrFormBody.classList.remove("inline-editing");
}
// 默认只展示关系列表，隐藏表单
if (attrFormBody) attrFormBody.style.display = "none";
if (btnShowAttrForm) {
  btnShowAttrForm.addEventListener("click", function () {
    resetEditingRow();
    if (typeof resetAttrForm === "function") {
      resetAttrForm();
    }
    if (attrFormBody) {
      attrFormBody.style.display = "";
      attrFormBody.classList.remove("collapsed");
    }
    const attrList = byId("attrList");
    if (attrList && attrFormBody && attrList.parentNode) {
      attrList.parentNode.insertBefore(attrFormBody, attrList);
    }
    const header = btnShowAttrForm.closest(".wd-section-header");
    const collapseBtn = header
      ? header.querySelector(".wd-collapse-btn")
      : null;
    if (collapseBtn) collapseBtn.classList.remove("collapsed");
  });
}
if (attrForm) {
  attrForm.addEventListener("submit", function () {
    setTimeout(() => {
      if (attrFormBody) attrFormBody.style.display = "none";
      resetEditingRow();
    }, 200);
  });
}
// 取消编辑时也隐藏表单，显示新增按钮
const btnAttrReset = byId("btnAttrReset");
if (btnAttrReset) {
  btnAttrReset.addEventListener("click", function () {
    if (attrFormBody) attrFormBody.style.display = "none";
    resetEditingRow();
  });
}
(function () {
  // 展示/编辑模式切换逻辑
  const entityHeader = document.getElementById("entityHeader");
  const nodeFormSection = document.getElementById("nodeFormSection");
  const btnEntityEdit = document.getElementById("btnEntityEdit");
  const btnCancelEdit = document.getElementById("btnCancelEdit");
  const nodeForm = document.getElementById("nodeForm");
  let entityEditMode = false;

  function localMediaHtml(html) {
    const template = document.createElement('template'); template.innerHTML = String(html || '');
    template.content.querySelectorAll('img,video,audio,source,iframe').forEach(element => {
      const src = element.getAttribute('src'); let local = false;
      try { const url = new URL(src || '', location.origin); local = Boolean(src) && url.origin === location.origin && url.pathname.startsWith('/static/uploads/'); } catch {}
      if (!local) { element.remove(); return; }
      element.removeAttribute('srcset'); element.removeAttribute('poster');
    });
    template.content.querySelectorAll('[style]').forEach(element => { if (/url\s*\(/i.test(element.getAttribute('style'))) element.removeAttribute('style'); });
    return template.innerHTML;
  }
  function setEntityEditMode(edit) {
    entityEditMode = !!edit;
    // 社媒式创建卡片统一常驻显示，不再进行头部/表单二选一切换。
    if (entityHeader) entityHeader.style.display = "";
    if (nodeFormSection) nodeFormSection.style.display = "";
    if (btnCancelEdit) btnCancelEdit.style.display = entityEditMode ? "" : "none";
    if (entityEditMode) {
      const composer = document.getElementById("entityDisplayName");
      if (composer) setTimeout(() => composer.focus(), 100);
    }
  }

  if (btnEntityEdit) {
    btnEntityEdit.addEventListener("click", function () {
      setEntityEditMode(true);
    });
  }
  if (btnCancelEdit) {
    btnCancelEdit.addEventListener("click", function (e) {
      e.preventDefault();
      // 只切换回只读模式，并强制刷新展示区为当前节点数据（不是表单内容）
      setEntityEditMode(false);
      if (typeof window.renderEntityHeader === "function") {
        window.renderEntityHeader();
      } else if (window.kbCurrentNodeData) {
        // 兼容：手动刷新展示区为当前节点数据
        var node = window.kbCurrentNodeData;
        var name = node?.label_zh || node?.label || node?.name || "新建实体";
        var desc =
          node?.desc_zh ||
          node?.description ||
          node?.desc ||
          "点击此处添加描述";
        var aliases = node?.aliases_zh || node?.aliases || node?.alias || [];
        var displayName = document.getElementById("entityDisplayName");
        var displayDesc = document.getElementById("entityDisplayDesc");
        var displayAliases = document.getElementById("entityDisplayAliases");
        var aliasValues = document.getElementById("entityAliasValues");
        if (displayName) displayName.textContent = name;
        if (displayDesc) displayDesc.textContent = desc;
        if (displayAliases && aliasValues) {
          var arr = Array.isArray(aliases)
            ? aliases
            : typeof aliases === "string"
              ? aliases.split(",")
              : [];
          arr = arr
            .map(function (a) {
              return a.trim();
            })
            .filter(Boolean);
          aliasValues.innerHTML = arr
            .map(function (a) {
              return '<span class="wd-alias-item">' + a + "</span>";
            })
            .join("");
          displayAliases.style.display = arr.length ? "" : "none";
        }
      }
    });
  }
  if (nodeForm) {
    nodeForm.addEventListener("submit", function () {
      setTimeout(() => setEntityEditMode(false), 200); // 提交后延迟切回展示
    });
  }

  // 默认进入展示模式
  setEntityEditMode(false);
})();
(function () {
  // Attribute Manager JS
  // ----------------------
  const shared = window.kbApp || {};
  const state = shared.state || {};
  const dom = shared.dom || {};
  const byId = dom.byId || ((id) => document.getElementById(id));
  const attrPanel = byId("attrPanel");
  const attrForm = byId("attrForm");
  const attrId = byId("attrId");
  const attrProp = byId("attrProp");
  const attrPropLabel = byId("attrPropLabel");
  const attrType = byId("attrType");
  const attrValue = byId("attrValue");
  // New datatype-specific inputs
  const attrValueUrl = byId("attrValueUrl");
  const attrValueDate = byId("attrValueDate");
  const attrValueAmount = byId("attrValueAmount");
  const attrValueUnit = byId("attrValueUnit");
  const attrValueLat = byId("attrValueLat");
  const attrValueLon = byId("attrValueLon");
  const attrValueMonoText = byId("attrValueMonoText");
  const attrValueMonoLang = byId("attrValueMonoLang");
  // wikibase-entityid inputs
  const attrEntitySearchInput = byId("attrEntitySearchInput");
  const attrEntitySearchResults = byId("attrEntitySearchResults");
  const attrEntitySearchResultsWrap = byId("attrEntitySearchResultsWrap");
  const attrEntitySearchStatus = byId("attrEntitySearchStatus");
  const attrEntitySelectedPreview = byId("attrEntitySelectedPreview");
  const attrValueEntityType = byId("attrValueEntityType");
  const attrValueEntityId = byId("attrValueEntityId");
  const attrValueEntityNumericId = byId("attrValueEntityNumericId");
  const attrValueQualifier = byId("attrValueQualifier");
  const btnAttrQualifierToggle = byId("btnAttrQualifierToggle");
  const attrPropSearchInput = byId("attrPropSearch");
  const attrDatatypeHint = byId("attrDatatypeHint");
  const attrDatatypeGroups = byId("attrDatatypeGroups");
  const attrMsg = byId("attrMsg");
  const attrList = byId("attrList");
  const btnAttrSave = byId("btnAttrSave");
  byId("attrSnaktype")?.addEventListener("change", () => {
    updateDatatypeUI(attrType.value);
  });
  const btnAttrReset = byId("btnAttrReset");
  const btnAttrEditSelected = byId("btnAttrEditSelected");
  const btnAttrDeleteSelected = byId("btnAttrDeleteSelected");
  let currentAttrEditingRow = null;
  let currentAttrEditingValueCell = null;
  let currentAttrEditingValueHtml = "";
  let currentAttrEditingPreserveRow = false;

  function ensureAttrInlineEditorLayout() {
    if (!attrForm) return;
    const editRow = attrForm.querySelector(".wd-attr-edit-row");
    const valueWrap = byId("attrValueWrap");
    const propPicker = byId("attrPropPicker");
    if (!editRow || !valueWrap || !propPicker) return;

    let propCell = editRow.querySelector(".wd-prop-cell");
    if (!propCell) {
      propCell = document.createElement("div");
      propCell.className = "wd-prop-cell";
    }

    let currentProp = byId("attrCurrentProp");
    if (!currentProp) {
      currentProp = document.createElement("div");
      currentProp.id = "attrCurrentProp";
      currentProp.className = "wd-current-prop";
      currentProp.textContent = "";
    }
    if (propCell.firstElementChild !== currentProp) {
      propCell.insertBefore(currentProp, propCell.firstChild || null);
    }
    if (propCell.lastElementChild !== propPicker) {
      propCell.appendChild(propPicker);
    }
    if (editRow.firstElementChild !== propCell) {
      editRow.insertBefore(propCell, valueWrap);
    }
  }

  function resetEditingRow() {
    if (
      currentAttrEditingPreserveRow &&
      currentAttrEditingValueCell &&
      attrFormBody
    ) {
      try {
        if (attrFormBody.parentElement === currentAttrEditingValueCell) {
          currentAttrEditingValueCell.removeChild(attrFormBody);
        }
      } catch {}
      currentAttrEditingValueCell.innerHTML = currentAttrEditingValueHtml || "";
      currentAttrEditingValueCell.classList.remove("attr-value-inline-editor");
      currentAttrEditingValueCell = null;
      currentAttrEditingValueHtml = "";
      currentAttrEditingPreserveRow = false;
    }
    if (currentAttrEditingRow) {
      currentAttrEditingRow.classList.remove("attr-editing-hidden");
      currentAttrEditingRow.classList.remove("attr-row-inline-editing");
      currentAttrEditingRow = null;
    }
    if (attrFormBody) {
      attrFormBody.classList.remove("inline-editing");
      attrFormBody.classList.remove("inline-value-editing");
    }
  }

  window.kbResetAttrEditingRow = resetEditingRow;

  function getAttrItemValueAtIndex(item, valueIndex = -1) {
    let val = item?.value;
    if (
      (val === null || val === undefined) &&
      item?.datavalue?.value !== undefined
    ) {
      val = item.datavalue.value;
    }
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (
        (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
        (trimmed.startsWith("[") && trimmed.endsWith("]"))
      ) {
        try {
          val = JSON.parse(trimmed);
        } catch {}
      }
    }
    if (valueIndex >= 0 && Array.isArray(val)) {
      return val[valueIndex];
    }
    return val;
  }

  function getEntityLabelFromAttrValue(value) {
    if (!value) return "";
    if (typeof value === "string") return value.trim();
    return (
      value?.entity_label_zh ||
      value?.entity_label ||
      value?.label_zh ||
      value?.label ||
      value?.name ||
      value?.value?.entity_label_zh ||
      value?.value?.entity_label ||
      value?.value?.label_zh ||
      value?.value?.label ||
      value?.value?.name ||
      ""
    );
  }

  async function searchRelationInlineEntities(keyword) {
    const term = (keyword || "").trim();
    if (!term) return [];
    const url = new URL("/api/kb/entity_search", window.location.origin);
    if (typeof window.appendCurrentDbParam === "function") {
      const scopedUrl = window.appendCurrentDbParam(url);
      if (scopedUrl instanceof URL) {
        url.search = scopedUrl.search;
      }
    }
    url.searchParams.set("limit", 20);
    url.searchParams.set("offset", 0);
    url.searchParams.set("q", term);
    const resp = await fetch(url.toString());
    if (!resp.ok) throw new Error("HTTP " + resp.status);
    const data = await resp.json();
    const items = Array.isArray(data?.nodes) ? data.nodes : [];
    return items
      .map((raw) => normalizeEntitySearchItem(raw))
      .filter((item) => item && item.id);
  }

  async function saveRelationInlineEdit(item, valueIndex, nodeId, selectedEntity, inputValue) {
    const currentValue = getAttrItemValueAtIndex(item, valueIndex);
    const directEntityId = parseEntityIdFromInput(inputValue || "");
    const fallbackEntity = directEntityId
      ? normalizeEntitySearchItem(directEntityId)
      : null;
    let nextEntity = selectedEntity || fallbackEntity;
    let entityId = (nextEntity?.id || directEntityId || "").trim();
    if (!entityId) {
      const name = String(inputValue || "").trim();
      if (!name) throw new Error("请输入实体名称");
      const resolveUrl = new URL("/api/kb/entity/resolve", window.location.origin);
      const scopedUrl = typeof window.appendCurrentDbParam === "function" ? window.appendCurrentDbParam(resolveUrl) : resolveUrl;
      const resolveResp = await fetch(String(scopedUrl instanceof URL ? scopedUrl : resolveUrl), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ property: item?.property || "", name }) });
      const resolved = await resolveResp.json().catch(() => ({}));
      if (!resolveResp.ok) throw new Error(resolved.error || "未选择实体，且无法自动创建尾实体");
      nextEntity = normalizeEntitySearchItem(resolved);
      entityId = String(nextEntity?.id || resolved.id || "").trim();
    }
    const entityType =
      nextEntity?.entity_type || inferEntityTypeFromId(entityId) || "item";
    let numericId =
      nextEntity?.numeric_id ||
      nextEntity?.numericId ||
      nextEntity?.["numeric-id"] ||
      "";
    if (!numericId) {
      const numericMatch = entityId.match(/(\d+)/);
      numericId = numericMatch ? numericMatch[1] : "";
    }
    const nextValue = {
      "entity-type": entityType,
      id: entityId,
    };
    if (/^[QPL]\d+$/.test(entityId) && /^\d+$/.test(String(numericId))) nextValue["numeric-id"] = Number(numericId);
    const entityLabel =
      nextEntity?.label ||
      nextEntity?.name ||
      getEntityLabelFromAttrValue(currentValue) ||
      inputValue ||
      "";
    if (entityLabel) {
      nextValue.entity_label_zh = entityLabel;
      nextValue.label = entityLabel;
    }
    if (currentValue && typeof currentValue === "object" && currentValue.qualifier) {
      nextValue.qualifier = currentValue.qualifier;
    }

    let saveValue = nextValue;
    if (Array.isArray(item?.value)) {
      const nextValues = [...item.value];
      nextValues[valueIndex >= 0 ? valueIndex : 0] = nextValue;
      saveValue = nextValues;
    }

    const saveUrl = new URL("/api/kb/attributes/save", window.location.origin);
    if (typeof window.appendCurrentDbParam === "function") {
      const scopedUrl = window.appendCurrentDbParam(saveUrl);
      if (scopedUrl instanceof URL) {
        saveUrl.search = scopedUrl.search;
      }
    }
    const resp = await fetch(saveUrl.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: item?.id || undefined,
        node_id: nodeId,
        property: item?.property || "",
        datatype: item?.datatype || "wikibase-entityid",
        snaktype: "value",
        value: saveValue,
        property_label_zh: item?.property_label_zh || item?.property || undefined,
      }),
    });
    if (!resp.ok) {
      let detail = "";
      try {
        const json = await resp.json();
        detail = json?.detail || json?.error || "";
      } catch {}
      throw new Error(`HTTP ${resp.status}${detail ? `: ${detail}` : ""}`);
    }
    await resp.json();
  }

  function openRelationInlineEditor(row, item, valueIndex, nodeId) {
    const valueCell = row?.children?.[1];
    if (!row || !valueCell) return false;
    const currentValue = getAttrItemValueAtIndex(item, valueIndex);
    const currentEntityId = extractEntityIdFromAttrValue(currentValue);
    const currentEntityLabel = getEntityLabelFromAttrValue(currentValue);
    currentAttrEditingPreserveRow = true;
    currentAttrEditingRow = row;
    currentAttrEditingValueCell = valueCell;
    currentAttrEditingValueHtml = valueCell.innerHTML;
    row.classList.add("attr-row-inline-editing");
    valueCell.classList.add("attr-value-inline-editor");
    valueCell.innerHTML = "";

    const editor = document.createElement("div");
    editor.className = "relation-inline-editor";

    const inputRow = document.createElement("div");
    inputRow.className = "relation-inline-editor__input-row";
    const input = document.createElement("input");
    input.type = "text";
    input.className = "wd-input relation-inline-editor__input";
    input.placeholder = "输入实体ID，或输入关键词后回车检索";
    input.value = currentEntityLabel || currentEntityId || "";
    inputRow.appendChild(input);

    const resultsWrap = document.createElement("div");
    resultsWrap.className = "relation-inline-editor__results";
    resultsWrap.style.display = "none";
    const results = document.createElement("select");
    results.size = 6;
    results.className = "wd-prop-list relation-inline-editor__select";
    resultsWrap.appendChild(results);

    const actions = document.createElement("div");
    actions.className = "relation-inline-editor__actions";
    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "btn wd-btn-icon wd-btn-primary";
    saveBtn.title = "保存";
    saveBtn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i>';
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn wd-btn-icon wd-btn-secondary";
    cancelBtn.title = "取消";
    cancelBtn.innerHTML = '<i class="fa-solid fa-xmark"></i>';
    actions.appendChild(saveBtn);
    actions.appendChild(cancelBtn);

    editor.appendChild(inputRow);
    editor.appendChild(resultsWrap);
    editor.appendChild(actions);
    valueCell.appendChild(editor);

    let localResults = [];
    let selectedEntity =
      currentEntityId || currentEntityLabel
        ? normalizeEntitySearchItem({
            id: currentEntityId,
            label: currentEntityLabel || currentEntityId,
          })
        : null;

    const renderLocalResults = (items) => {
      localResults = Array.isArray(items) ? items : [];
      results.innerHTML = "";
      if (!localResults.length) {
        resultsWrap.style.display = "none";
        return;
      }
      const frag = document.createDocumentFragment();
      localResults.forEach((entry, index) => {
        const option = document.createElement("option");
        option.value = entry.id;
        option.textContent = `${entry.label || entry.id} (${entry.id})`;
        if (index === 0) option.selected = true;
        frag.appendChild(option);
      });
      results.appendChild(frag);
      resultsWrap.style.display = "";
    };

    const applySelection = (entry) => {
      selectedEntity = entry || null;
      input.value = entry ? entry.label || entry.id : input.value;
      renderLocalResults([]);
    };

    input.addEventListener("keydown", async (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      const raw = (input.value || "").trim();
      if (!raw) {
        return;
      }
      const directEntityId = parseEntityIdFromInput(raw);
      if (directEntityId) {
        applySelection(
          normalizeEntitySearchItem({
            id: directEntityId,
            label: raw === directEntityId ? directEntityId : raw,
          }),
        );
        return;
      }
      try {
        const items = await searchRelationInlineEntities(raw);
        renderLocalResults(items);
      } catch (err) {
        console.error("searchRelationInlineEntities failed", err);
        renderLocalResults([]);
      }
    });

    results.addEventListener("change", () => {
      const selectedId = (results.value || "").trim();
      const found = localResults.find((entry) => entry.id === selectedId);
      if (found) applySelection(found);
    });
    results.addEventListener("dblclick", () => {
      const selectedId = (results.value || "").trim();
      const found = localResults.find((entry) => entry.id === selectedId);
      if (found) applySelection(found);
    });

    saveBtn.addEventListener("click", async () => {
      saveBtn.disabled = true;
      cancelBtn.disabled = true;
      try {
        await saveRelationInlineEdit(
          item,
          valueIndex,
          nodeId,
          selectedEntity,
          input.value,
        );
        await loadAttributes(nodeId, { force: true });
      } catch (err) {
        console.error("saveRelationInlineEdit failed", err);
        alert(err?.message || "保存失败");
        saveBtn.disabled = false;
        cancelBtn.disabled = false;
      }
    });

    cancelBtn.addEventListener("click", () => {
      resetEditingRow();
    });

    setTimeout(() => {
      input.focus();
      input.select();
    }, 0);
    return true;
  }

  function openAttrEditorForRow(row, it, valueIndex, nodeId) {
    if (!row) return;
    resetEditingRow();
    ensureAttrInlineEditorLayout();
    const isRelationEdit =
      (pickUiDatatype(it) || it?.datatype || "").toLowerCase() ===
      "wikibase-entityid";
    try {
      if (
        window.kbSelectedAttrIds &&
        typeof window.kbSelectedAttrIds.clear === "function"
      ) {
        window.kbSelectedAttrIds.clear();
      }
      window.kbLastAttrAnchorId = "";
      updateAttrSelectionStyles();
      ensureAttrButtonsState();
    } catch {}
    if (isRelationEdit) {
      return openRelationInlineEditor(row, it, valueIndex, nodeId);
    }
    if (attrForm && attrFormBody && btnShowAttrForm) {
      attrFormBody.style.display = "";
      attrFormBody.classList.remove("collapsed");
      attrFormBody.classList.add("inline-editing");
      attrForm.classList.toggle("value-only-editing", !isRelationEdit);
      attrForm.classList.toggle("relation-inline-editing", isRelationEdit);
      if (isRelationEdit) {
        const valueCell = row.children[1];
        currentAttrEditingPreserveRow = true;
        currentAttrEditingValueCell = valueCell || null;
        currentAttrEditingValueHtml = valueCell ? valueCell.innerHTML : "";
        row.classList.add("attr-row-inline-editing");
        if (valueCell) {
          valueCell.innerHTML = "";
          valueCell.classList.add("attr-value-inline-editor");
          attrFormBody.classList.add("inline-value-editing");
          valueCell.appendChild(attrFormBody);
        } else if (row.parentNode) {
          row.insertAdjacentElement("afterend", attrFormBody);
        }
      } else if (row.parentNode) {
        row.insertAdjacentElement("afterend", attrFormBody);
      }
    }
    currentAttrEditingRow = row;
    if (!isRelationEdit) {
      row.classList.add("attr-editing-hidden");
    }
    try {
      fillAttrForm(nodeId, it, valueIndex);
    } catch (err) {
      console.error("fillAttrForm failed", err);
      if (window.attrId) window.attrId.value = it?.id || "";
    }
    const visibleInput =
      document.querySelector(
        '#attrDatatypeGroups .dtype-group[style*="display: flex"] input:not([type="hidden"]), #attrDatatypeGroups .dtype-group[style*="display:flex"] input:not([type="hidden"])',
      ) || attrValue;
    if (visibleInput && typeof visibleInput.focus === "function") {
      setTimeout(() => visibleInput.focus(), 0);
    } else if (attrValue) {
      setTimeout(() => attrValue.focus(), 0);
    }
  }
  // commonsMedia (image) inputs
  const attrValueImage = byId("attrValueImage");
  const attrImagePreview = byId("attrImagePreview");
  const attrImagePreviewImg = byId("attrImagePreviewImg");
  const attrImageFileName = byId("attrImageFileName");
  const btnAttrImageClear = byId("btnAttrImageClear");
  const attrValueImageUrl = byId("attrValueImageUrl");
  const btnAttrImageUpload = byId("btnAttrImageUpload");
  const attrImageStateText = byId("attrImageStateText");
  if (typeof state.bindAlias === "function") {
    state.bindAlias("kbSelectedAttrIds", "selectedAttrIds", () => new Set());
    state.bindAlias("kbLastAttrAnchorId", "lastAttrAnchorId", "");
    state.bindAlias("kbAttrCache", "attrCache", () => new Map());
    state.bindAlias(
      "kbPropertySuggestionCache",
      "propertySuggestionCache",
      () => new Map(),
    );
  }
  let attrEntitySearchItems = [];
  let entitySuggestionVersion = 0;
  let activeTailOntology = null;

  function mapDatatypeToUi(datatype, datavalueType) {
    return window.KbWikidata.uiDatatype(datatype, datavalueType);
  }

  function pickUiDatatype(item) {
    if (!item || typeof item !== "object") return "";
    if (item.ui_datatype) return item.ui_datatype;
    // 兼容 datavalue.type / valuetype（属性表）和 datavalue_type（属性记录）几种字段名
    const valueType =
      item.datavalue?.type || item.datavalue_type || item.valuetype || "";
    return mapDatatypeToUi(item.datatype, valueType);
  }

  if (!window.kbPropertySuggestionCache)
    window.kbPropertySuggestionCache = new Map();

  const PROPERTY_SUGGESTION_TTL = 5 * 60 * 1000;

  function normalizeEntitySearchItem(raw) {
    if (!raw) return null;
    if (typeof raw === "string") {
      const id = raw.trim();
      if (!id) return null;
      const entityType = inferEntityTypeFromId(id);
      const numericMatch = id.match(/(\d+)/);
      const numericId = numericMatch ? numericMatch[1] : "";
      const numericValue = numericId ? Number(numericId) : undefined;
      const valueObj = {
        id,
        "entity-type": entityType,
        entity_type: entityType,
      };
      if (numericValue !== undefined && !Number.isNaN(numericValue)) {
        valueObj["numeric-id"] = numericValue;
        valueObj.numeric_id = numericValue;
      }
      return {
        id,
        label: id,
        entity_type: entityType,
        numeric_id: numericId,
        count: 0,
        value: valueObj,
      };
    }
    if (typeof raw !== "object") return null;
    const source = raw;
    const valueObjRaw =
      source.value && typeof source.value === "object" ? source.value : {};
    const valueObj = { ...valueObjRaw };
    const id =
      source.id ||
      source.entity_id ||
      valueObj.id ||
      (source.value && source.value.id)
        ? String(
            source.id ||
              source.entity_id ||
              valueObj.id ||
              (source.value && source.value.id),
          ).trim()
        : "";
    if (!id) return null;
    if (!valueObj.id) valueObj.id = id;

    let entityType =
      source.entity_type ||
      source["entity-type"] ||
      valueObj["entity-type"] ||
      valueObj.entity_type;
    if (!entityType) entityType = inferEntityTypeFromId(id);
    valueObj["entity-type"] = entityType;
    valueObj.entity_type = entityType;

    let numericId =
      source.numeric_id ??
      source["numeric-id"] ??
      valueObj["numeric-id"] ??
      valueObj.numeric_id;
    if (numericId === undefined || numericId === null || numericId === "") {
      const match = id.match(/(\d+)/);
      numericId = match ? match[1] : "";
    }
    let numericIdStr = "";
    if (numericId !== undefined && numericId !== null) {
      numericIdStr = String(numericId).trim();
      if (numericIdStr) {
        const numericNumber = Number(numericIdStr);
        if (!Number.isNaN(numericNumber)) {
          valueObj["numeric-id"] = numericNumber;
          valueObj.numeric_id = numericNumber;
        } else {
          valueObj["numeric-id"] = numericIdStr;
          valueObj.numeric_id = numericIdStr;
        }
      } else {
        numericIdStr = "";
      }
    }

    const label =
      source.label ||
      source.entity_label ||
      source.entity_label_zh ||
      valueObj.entity_label_zh ||
      valueObj.label ||
      valueObj.label_zh ||
      id;
    if (label && !valueObj.entity_label_zh) valueObj.entity_label_zh = label;

    return {
      id,
      label,
      entity_type: entityType,
      numeric_id: numericIdStr,
      count:
        typeof source.count === "number" && Number.isFinite(source.count)
          ? source.count
          : 0,
      value: valueObj,
    };
  }

  function canonicalizePropertyId(prop) {
    if (prop === null || typeof prop === "undefined") return "";
    let raw = String(prop).trim();
    if (!raw) return "";
    if (raw.includes("/")) {
      raw = raw.split("/").pop() || raw;
    }
    raw = raw.replace(/^property\//i, "");
    if (!raw) return "";
    const upper = raw.toUpperCase();
    const prefixed = upper.match(/^P\s*0*(\d+)$/);
    if (prefixed && prefixed[1]) {
      const num = parseInt(prefixed[1], 10);
      return Number.isFinite(num) ? `${num}` : `${prefixed[1]}`;
    }
    if (/^\d+$/.test(upper)) {
      const num = parseInt(upper, 10);
      return Number.isFinite(num) ? `${num}` : `${upper}`;
    }
    const anyDigits = upper.match(/(\d+)/);
    if (anyDigits && anyDigits[1]) {
      const num = parseInt(anyDigits[1], 10);
      if (Number.isFinite(num)) return `P${num}`;
    }
    return upper;
  }

  function propertyIdToApiPath(prop) {
    // For the new backend, we use the ID directly without 'property/' prefix
    return prop;
  }

  function samePropertyId(a, b) {
    if (!a || !b) return false;
    const left = canonicalizePropertyId(a);
    const right = canonicalizePropertyId(b);
    if (!left || !right) return false;
    return left === right;
  }

  // Render attribute list into a container element using the same DOM/behavior
  let relationOrderSaving = false;
  function renderAttrList(container, items, nodeId) {
    if (!container) return;
    const signature = JSON.stringify([nodeId, items, items?.rowOrder, !!window.canEditCurrentKnowledge?.()]);
    if (container._attrRenderSignature === signature && container.firstChild === container._attrRenderedFirst) return;
    container.innerHTML = "";
    if (!Array.isArray(items) || !items.length) {
      container.innerHTML = '<div class="muted">暂无属性</div>';
      container._attrRenderSignature = signature;
      container._attrRenderedFirst = container.firstChild;
      return;
    }
    const readOnly = container.id === "detailAttrList";

    const rows = items.flatMap((item) => {
      let value = item.value;
      if (typeof value === 'string') { try { const parsed = JSON.parse(value); if (Array.isArray(parsed)) value = parsed; } catch {} }
      return (Array.isArray(value) ? value : [value]).map((_, index) => ({ ...item, __renderValueIndex: index }));
    });
    const byRowId = new Map(rows.map((item) => [`${item.id}::${item.__renderValueIndex}`, item]));
    let displayItems = Array.isArray(items.rowOrder) ? items.rowOrder.map((id) => byRowId.get(id)).filter(Boolean) : rows;
    // Special handling for images in detail view
    if (readOnly) {
      const imageItems = displayItems.filter((it) => {
        return String(it?.datatype || "").toLowerCase() === "commonsmedia" || it.property_label_zh === "图像";
      });

      if (imageItems.length > 0) {
        // Collect all valid image sources
        const imageUrls = [];
        imageItems.forEach((it) => {
          let rawVal = it.value;
          if (typeof rawVal === "string") {
            const trimmed = rawVal.trim();
            if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
              try {
                const parsed = JSON.parse(trimmed);
                if (Array.isArray(parsed)) rawVal = parsed;
              } catch {}
            }
          }
          const values = Array.isArray(rawVal) ? rawVal : [rawVal];
          [values[it.__renderValueIndex]].forEach((v) => {
            if (!v) return;
            let src = String(v);
            // If it looks like a filename and not a URL, try Wikimedia Commons
            if (
              !src.startsWith("/static/") &&
              !src.startsWith("http") &&
              !src.startsWith("//") &&
              !src.startsWith("data:")
            ) {
              src = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(src)}`;
            }
            if (readOnly) { try { const url = new URL(src, location.origin); if (url.origin !== location.origin || !url.pathname.startsWith('/static/uploads/')) return; } catch { return; } }
            imageUrls.push(src);
          });
        });

        if (imageUrls.length > 0) {
          if (imageUrls.length === 1) {
            // Single image display
            const imgContainer = document.createElement("div");
            imgContainer.style.marginBottom = "12px";
            imgContainer.style.display = "flex";
            imgContainer.style.justifyContent = "center";

            const img = document.createElement("img");
            img.src = imageUrls[0];
            img.style.display = "block";
            img.style.width = "100%";
            img.style.height = "auto";
            img.style.boxSizing = "border-box";
            img.style.maxHeight = "300px";
            img.style.borderRadius = "4px";
            img.style.border = "1px solid var(--border)";
            img.style.objectFit = "contain";
            img.style.backgroundColor = "var(--surface-1)";
            img.style.cursor = "zoom-in";
            img.onclick = () => window.open(imageUrls[0], "_blank");

            imgContainer.appendChild(img);
            container.appendChild(imgContainer);
          } else {
            // Carousel display
            const carousel = document.createElement("div");
            carousel.className = "carousel-container";

            const slides = document.createElement("div");
            slides.className = "carousel-slides";

            imageUrls.forEach((src) => {
              const slide = document.createElement("div");
              slide.className = "carousel-slide";
              const img = document.createElement("img");
              img.src = src;
              // responsive: fill slide width and preserve aspect ratio
              img.style.display = "block";
              img.style.width = "100%";
              img.style.height = "auto";
              img.style.boxSizing = "border-box";
              img.style.maxHeight = "100%";
              img.style.borderRadius = "4px";
              img.style.objectFit = "contain";
              img.style.backgroundColor = "var(--surface-1)";
              img.style.cursor = "zoom-in";
              img.onclick = () => window.open(src, "_blank");
              slide.appendChild(img);
              slides.appendChild(slide);
            });

            carousel.appendChild(slides);

            // Controls
            const prevBtn = document.createElement("button");
            prevBtn.className = "carousel-prev";
            prevBtn.innerHTML = "&#10094;";

            const nextBtn = document.createElement("button");
            nextBtn.className = "carousel-next";
            nextBtn.innerHTML = "&#10095;";

            const dots = document.createElement("div");
            dots.className = "carousel-dots";

            imageUrls.forEach((_, i) => {
              const dot = document.createElement("span");
              dot.className = `carousel-dot ${i === 0 ? "active" : ""}`;
              dot.onclick = (e) => {
                e.stopPropagation();
                goToSlide(i);
              };
              dots.appendChild(dot);
            });

            carousel.appendChild(prevBtn);
            carousel.appendChild(nextBtn);
            carousel.appendChild(dots);

            container.appendChild(carousel);

            // Carousel Logic
            let currentIndex = 0;
            const slideCount = imageUrls.length;
            // Hint to browser for smoother transforms
            slides.style.willChange = "transform";

            // Update transform using pixels (more reliable than % when layout changes)
            function updateTransform() {
              const offset = currentIndex * carousel.clientWidth;
              slides.style.transform = `translate3d(-${offset}px,0,0)`;
            }

            function updateDots() {
              const allDots = dots.querySelectorAll(".carousel-dot");
              allDots.forEach((d, i) =>
                d.classList.toggle("active", i === currentIndex),
              );
            }

            function goToSlide(index) {
              if (index < 0) index = slideCount - 1;
              if (index >= slideCount) index = 0;
              currentIndex = index;
              updateTransform();
              updateDots();
            }

            prevBtn.onclick = (e) => {
              e.stopPropagation();
              goToSlide(currentIndex - 1);
            };

            nextBtn.onclick = (e) => {
              e.stopPropagation();
              goToSlide(currentIndex + 1);
            };

            // Make sure transform is correct after images load or on resize
            const imgs = slides.querySelectorAll("img");
            let imgsLoaded = 0;
            if (imgs.length) {
              imgs.forEach((img) => {
                if (img.complete) {
                  imgsLoaded++;
                } else {
                  img.addEventListener("load", () => {
                    imgsLoaded++;
                    if (imgsLoaded === imgs.length) updateTransform();
                  });
                }
              });
            }

            // Ensure correct position on first render and on window resize
            requestAnimationFrame(() => {
              updateTransform();
              updateDots();
            });
            window.addEventListener("resize", () => updateTransform());

            // Basic pointer swipe support for touch/drag
            (function enableSwipe() {
              let isPointerDown = false;
              let startX = 0;
              let lastClientX = 0;

              carousel.addEventListener("pointerdown", (ev) => {
                // don't start drag when pressing on controls
                if (
                  ev.target.closest(
                    ".carousel-prev, .carousel-next, .carousel-dot",
                  )
                )
                  return;
                isPointerDown = true;
                startX = ev.clientX;
                lastClientX = ev.clientX;
                carousel.setPointerCapture &&
                  carousel.setPointerCapture(ev.pointerId);
                // disable transition while dragging
                slides.style.transition = "none";
              });

              carousel.addEventListener("pointermove", (ev) => {
                if (!isPointerDown) return;
                const dx = ev.clientX - startX;
                const offset = -currentIndex * carousel.clientWidth + dx;
                slides.style.transform = `translate3d(${offset}px,0,0)`;
                lastClientX = ev.clientX;
              });

              function endPointer(ev) {
                if (!isPointerDown) return;
                isPointerDown = false;
                try {
                  carousel.releasePointerCapture &&
                    carousel.releasePointerCapture(ev.pointerId);
                } catch (e) {}
                // restore transition
                slides.style.transition = "";
                const dx = lastClientX - startX;
                if (Math.abs(dx) > carousel.clientWidth * 0.15) {
                  if (dx > 0) goToSlide(currentIndex - 1);
                  else goToSlide(currentIndex + 1);
                } else {
                  updateTransform(); // snap back
                }
              }

              ["pointerup", "pointercancel", "pointerleave"].forEach((evt) =>
                carousel.addEventListener(evt, endPointer),
              );
            })();
          }
        }

        // Filter out images from the list
        displayItems = displayItems.filter((it) => {
          return String(it?.datatype || "").toLowerCase() !== "commonsmedia" && it.property_label_zh !== "图像";
        });
      }
    }

    // The API provides the final row order, including values interleaved across statements.

    let dragged = null;
    const clearDropMarks = () => container.querySelectorAll('.relation-drop-before,.relation-drop-after').forEach((el) => el.classList.remove('relation-drop-before', 'relation-drop-after'));
    const status = document.createElement('div');
    status.className = 'relation-order-status muted'; status.setAttribute('role', 'status');
    const canSort = () => !readOnly && !relationOrderSaving && window.canEditCurrentKnowledge?.() && !attrFormBody?.classList.contains('inline-editing');
    async function persistMove(move) {
      if (!canSort()) return;
      const sequence = window.kbAttrLoadRequestSeq;
      relationOrderSaving = true; container.setAttribute('aria-busy', 'true'); status.textContent = '正在保存关系顺序…';
      try {
        let url = new URL('/api/kb/node/relation-order', window.location.origin);
        if (typeof window.appendCurrentDbParam === 'function') url = window.appendCurrentDbParam(url) || url;
        const response = await fetch(String(url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: nodeId, ...move }) });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || '顺序保存失败');
        window.kbAttrCache?.delete(nodeId);
        if (window.kbAttrLoadRequestSeq === sequence) {
          await loadAttributes(nodeId, { force: true });
          const message = container.querySelector('.relation-order-status');
          if (message) message.textContent = '关系顺序已保存';
        }
      } catch (error) {
        if (window.kbAttrLoadRequestSeq === sequence) status.textContent = error.message;
      } finally { relationOrderSaving = false; container.removeAttribute('aria-busy'); }
    }
    function dragHandle(kind, source, property, labelText) {
      const handle = document.createElement('button'); handle.type = 'button'; handle.className = 'relation-drag-handle'; handle.draggable = true;
      handle.title = `${labelText}（也可使用 Alt + ↑ / ↓）`; handle.setAttribute('aria-label', handle.title);
      handle.innerHTML = '<i class="fa-solid fa-grip-vertical" aria-hidden="true"></i>';
      handle.addEventListener('click', (event) => { event.preventDefault(); event.stopPropagation(); });
      handle.addEventListener('dblclick', (event) => event.stopPropagation());
      handle.addEventListener('dragstart', (event) => {
        if (!canSort()) { event.preventDefault(); return; }
        event.stopPropagation(); dragged = { kind, source, property };
        event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', source);
      });
      handle.addEventListener('dragend', () => { dragged = null; clearDropMarks(); });
      handle.addEventListener('keydown', (event) => {
        if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault(); event.stopPropagation();
        const choices = kind === 'property' ? [...new Set(displayItems.map((item) => canonicalizePropertyId(item.property)))] : displayItems.filter((item) => canonicalizePropertyId(item.property) === property).map((item) => `${item.id}::${item.__renderValueIndex}`);
        const direction = event.key === 'ArrowUp' ? -1 : 1;
        const target = choices[choices.indexOf(source) + direction];
        if (target !== undefined) persistMove({ kind, source, target, placement: direction < 0 ? 'before' : 'after' });
      });
      return handle;
    }

    const frag = document.createDocumentFragment();
    let lastReadOnlyProp = null;
    let lastEditableProp = null;
    for (let itemIndex = 0; itemIndex < displayItems.length; itemIndex++) {
      const it = displayItems[itemIndex];
      // If rendering detail (read-only) and value is an array (or a
      // JSON-encoded array string), render each element as its own row
      // so multi-valued properties appear one-per-line. For editable
      // lists (left panel) keep original single-row behavior.
      let rawVal = it.value;
      // try to parse JSON-encoded array values
      if (typeof rawVal === "string") {
        const trimmed = rawVal.trim();
        if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
          try {
            const parsed = JSON.parse(trimmed);
            if (Array.isArray(parsed)) rawVal = parsed;
          } catch {
            // ignore parse errors and treat as string
          }
        }
      }
      const values = Array.isArray(rawVal) ? rawVal : [rawVal];
      const currentPropKey = canonicalizePropertyId(it?.property) || "";
      const nextItem = displayItems[itemIndex + 1] || null;
      const nextPropKey = nextItem
        ? canonicalizePropertyId(nextItem?.property) || ""
        : "";
      const isLastItemOfPropertyGroup =
        !nextItem || currentPropKey !== nextPropKey;
      for (const vi of [it.__renderValueIndex]) {
        const valItem = values[vi];
        const isLastValue = true;
        const showQuickAddBtn = isLastValue && isLastItemOfPropertyGroup;
        const row = document.createElement("div");
        row.style.display = "flex";
        row.style.alignItems = "center";
        row.style.gap = "6px";
        row.style.padding = "4px 0";
        // Use the attribute id for editable rows; for detail rows append index
        // to ensure each rendered row has a unique data-id when in detail mode.
        const dataId = `${it.id}::${vi}`;
        row.setAttribute("data-id", dataId);
        if (!readOnly) {
          row.classList.add('relation-sort-row');
          row.addEventListener('dragover', (event) => {
            if (!dragged || !canSort() || (dragged.kind === 'value' && dragged.property !== currentPropKey)) return;
            event.preventDefault(); event.dataTransfer.dropEffect = 'move'; clearDropMarks();
            const bounds = row.getBoundingClientRect();
            row.classList.add(event.clientY < bounds.top + bounds.height / 2 ? 'relation-drop-before' : 'relation-drop-after');
          });
          row.addEventListener('drop', (event) => {
            if (!dragged || !canSort() || (dragged.kind === 'value' && dragged.property !== currentPropKey)) return;
            event.preventDefault(); event.stopPropagation();
            const bounds = row.getBoundingClientRect(), target = dragged.kind === 'property' ? currentPropKey : dataId;
            const move = { kind: dragged.kind, source: dragged.source, target, placement: event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after' };
            dragged = null; clearDropMarks();
            if (move.source !== target) persistMove(move);
          });
        }
        // detail panel should be display-only (no selection/edit)
        row.style.cursor = readOnly ? "default" : "pointer";
        const label = document.createElement("div");
        label.style.flex = "0 0 140px";
        label.style.color = "var(--muted)";
        label.style.fontSize = "12px";
        let showLabel = "";
        try {
          if (readOnly) {
            const preferLabel =
              typeof it?.property_label_zh === "string"
                ? it.property_label_zh.trim()
                : "";
            const helperLabel =
              typeof getAttributeLabel === "function"
                ? getAttributeLabel(it) || ""
                : "";
            const curLabel = preferLabel || helperLabel;
            const canonicalProp = canonicalizePropertyId(it?.property);
            const rawProp = typeof it?.property === "string" ? it.property : "";
            if (
              !canonicalProp ||
              !lastReadOnlyProp ||
              canonicalProp !== lastReadOnlyProp
            ) {
              const base = curLabel || "";
              showLabel = base || rawProp;
              lastReadOnlyProp = canonicalProp || null;
            } else {
              showLabel = "";
            }
          } else {
            const canonicalProp = canonicalizePropertyId(it?.property);
            const preferLabel =
              typeof it?.property_label_zh === "string"
                ? it.property_label_zh.trim()
                : "";
            const labelToUse = preferLabel || canonicalProp || "";
            if (
              !canonicalProp ||
              !lastEditableProp ||
              canonicalProp !== lastEditableProp
            ) {
              showLabel = labelToUse;
              lastEditableProp = canonicalProp || null;
            } else {
              showLabel = "";
            }
          }
        } catch (e) {
          showLabel = readOnly
            ? `${it.property || ""}`
            : it?.property_label_zh || "";
        }
        label.textContent = showLabel;
        const val = document.createElement("div");
        val.style.flex = "1";
        val.style.fontSize = "12px";
        val.style.padding = "2px 6px";
        val.style.borderRadius = "4px";
        const valDtype = pickUiDatatype(it) || it.datatype;
        const renderAsMediaThumb = shouldRenderAsMediaThumb(
          it,
          valItem,
          valDtype,
        );
        // For detail panel we want multi-line visible values; allow wrapping there.
        if (readOnly) {
          val.style.whiteSpace = "normal";
        } else {
          if (renderAsMediaThumb) {
            val.style.whiteSpace = "normal";
            val.style.overflow = "visible";
            val.style.textOverflow = "clip";
            val.style.display = "flex";
            val.style.alignItems = "center";
            val.style.minHeight = "76px";
          } else {
            val.style.whiteSpace = "nowrap";
            val.style.overflow = "hidden";
            val.style.textOverflow = "ellipsis";
          }
        }
        try {
          const valueHtml = it.snaktype === "somevalue" ? "未知值" : it.snaktype === "novalue" ? "无值" : renderAsMediaThumb
            ? renderMediaThumbHtml(valItem)
            : renderAttrValue(valDtype, valItem);
          const dimension = it.qualifiers?.dimension?.[0]?.datavalue?.value;
          const rangeText = formatAttributeTimeRange(it, valItem) ||
            (dimension && valItem?.amount !== undefined ? dimension + ' ' + valItem.amount + ' ' + (valItem.unit_label || ({Q174789:'\u6beb\u7c73',Q174728:'\u5398\u7c73',Q11573:'\u7c73'}[String(valItem.unit).split('/').pop()] || valItem.unit || '')) : '');
          if (rangeText && !['somevalue', 'novalue'].includes(it.snaktype)) val.textContent = rangeText;
          else val.innerHTML = readOnly ? localMediaHtml(valueHtml) : valueHtml;
        } catch (e) {
          val.textContent = formatAttrValue(valDtype, valItem);
        }
        const entityThumbnail = it.value_thumbnails?.[vi];
        if (!readOnly && String(valDtype).toLowerCase() === 'wikibase-entityid' &&
            !['somevalue', 'novalue'].includes(it.snaktype) && typeof entityThumbnail === 'string' &&
            /^(https?:\/\/|\/(?!\/)|data:image\/(?:png|jpeg|gif|webp|avif);base64,)/i.test(entityThumbnail)) {
          const text = document.createElement('span');
          text.className = 'relation-entity-text';
          while (val.firstChild) text.appendChild(val.firstChild);
          const thumbnail = document.createElement('img');
          thumbnail.className = 'relation-entity-thumbnail';
          thumbnail.alt = ''; thumbnail.width = 28; thumbnail.height = 28;
          thumbnail.loading = 'lazy'; thumbnail.decoding = 'async'; thumbnail.draggable = false;
          thumbnail.addEventListener('error', () => {
            thumbnail.remove(); val.classList.remove('relation-entity-value');
          }, { once: true });
          thumbnail.src = entityThumbnail;
          val.classList.add('relation-entity-value');
          val.append(thumbnail, text);
        }
        if (readOnly && !['somevalue', 'novalue'].includes(it.snaktype) &&
            (String(valDtype || '').toLowerCase() === 'wikibase-entityid' ||
             String(it.datatype || '').startsWith('wikibase-') ||
             (valItem && typeof valItem === 'object' && valItem.id))) {
          const routeId = extractEntityIdFromAttrValue(valItem);
          if (routeId) {
            const link = document.createElement('a');
            const href = new URL(location.href);
            href.searchParams.set('id', routeId);
            href.hash = '';
            link.href = href.toString();
            link.className = 'prop-val entityid';
            link.textContent = valItem?.entity_label_zh || valItem?.label_zh || valItem?.label || routeId;
            link.title = '\u67e5\u770b\u77e5\u8bc6';
            val.replaceChildren(link);
            link.addEventListener('click', event => {
              if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
              event.preventDefault(); event.stopPropagation();
              openEntityDetailFromAttrValue(valItem);
            });
            const url = new URL('/api/kb/node', location.origin);
            url.searchParams.set('id', routeId);
            const scoped = typeof window.appendCurrentDbParam === 'function' ? window.appendCurrentDbParam(url) || url : url;
            fetch(scoped).then(response => response.ok ? response.json() : null).then(result => {
              const node = result?.node || result;
              const name = node?.label_zh || node?.name || node?.label;
              if (typeof name === 'string' && name.trim()) link.textContent = name;
            }).catch(() => {});
          }
        }
        row.appendChild(label);
        if (!readOnly && window.canEditCurrentKnowledge?.()) {
          label.classList.add('relation-property-label');
          if (showLabel) label.prepend(dragHandle('property', currentPropKey, currentPropKey, '拖动调整属性顺序'));
          row.appendChild(dragHandle('value', dataId, currentPropKey, '拖动调整属性值顺序'));
        }
        row.appendChild(val);
        if (readOnly && window.canEditCurrentKnowledge?.()) {
          row.classList.add('detail-attr-row-deletable');
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'attr-row-del-btn';
          button.innerHTML = '<i class="fa-solid fa-trash-can" aria-hidden="true"></i>';
          button.title = '删除该条属性';
          button.style.cssText = 'flex:0 0 auto;align-self:center;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;padding:0;border:0;border-radius:4px;background:transparent;color:var(--muted);cursor:pointer;font-size:12px;';
          button.setAttribute('aria-label', '删除该条属性');
          button.addEventListener('click', async event => {
            event.stopPropagation();
            if (!confirm('确定删除该条属性？')) return;
            button.disabled = true;
            try {
              const values = typeof it.value === 'string' ? (() => { try { return JSON.parse(it.value); } catch { return it.value; } })() : it.value;
              const remaining = Array.isArray(values) ? values.filter((_, index) => index !== vi) : [];
              const url = new URL(remaining.length ? '/api/kb/attributes/save' : '/api/kb/attributes/' + encodeURIComponent(it.id), location.origin);
              const scoped = typeof window.appendCurrentDbParam === 'function' ? window.appendCurrentDbParam(url) || url : url;
              const response = await fetch(scoped, remaining.length ? {
                method: 'POST', headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({id: it.id, node_id: nodeId, property: it.property, datatype: it.datatype, value: remaining})
              } : {method: 'DELETE'});
              if (!response.ok) throw new Error('HTTP ' + response.status);
              await window.kbDetailEditor?.refresh();
            } catch (error) {
              alert('删除失败：' + error.message);
            } finally { button.disabled = false; }
          });
          row.appendChild(button);
        }
        // Inline delete button for editable lists
        if (!readOnly) {
          const delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.className = "attr-row-del-btn";
          delBtn.title = "删除该条关系";
          delBtn.innerHTML = '<i class="fa-solid fa-trash"></i>';
          delBtn.style.cssText = "flex:0 0 auto;padding:2px 6px;border:none;background:transparent;color:var(--muted);cursor:pointer;border-radius:4px;font-size:12px;opacity:0;transition:opacity 0.15s;";
          delBtn.addEventListener("click", async (e) => {
            e.stopPropagation();
            if (!confirm("确定删除该条关系？")) return;
            const nodeIdRaw = (fId.value || "").trim();
            const nodeId = nodeIdRaw.startsWith("entity/") ? nodeIdRaw : "entity/" + nodeIdRaw;
            const parts = dataId.split("::");
            const attrDbId = parts[0];
            const valueIndex = parts.length > 1 ? parseInt(parts[1], 10) : -1;
            try {
              const originalItem = Array.isArray(window.kbAttrItems)
                ? window.kbAttrItems.find((x) => x.id === attrDbId)
                : null;
              if (originalItem && Array.isArray(originalItem.value) && valueIndex >= 0) {
                const newArray = originalItem.value.filter((_, idx) => idx !== valueIndex);
                if (newArray.length === 0) {
                  await deleteAttr(attrDbId);
                } else {
                  const saveUrl = new URL("/api/kb/attributes/save", window.location.origin);
                  if (typeof window.appendCurrentDbParam === "function") {
                    const su = window.appendCurrentDbParam(saveUrl);
                    if (su instanceof URL) saveUrl.search = su.search;
                  }
                  await fetch(saveUrl.toString(), {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ id: attrDbId, node_id: nodeId, property: originalItem.property, datatype: originalItem.datatype, value: newArray }),
                  });
                }
              } else {
                await deleteAttr(attrDbId);
              }
              window.kbSelectedAttrIds.delete(dataId);
              await loadAttributes(nodeId, { force: true });
            } catch (err) {
              console.error(err);
              alert("删除失败: " + (err.message || err));
            }
          });
          row.appendChild(delBtn);
          row.addEventListener("mouseenter", () => { delBtn.style.opacity = "1"; });
          row.addEventListener("mouseleave", () => { delBtn.style.opacity = "0"; });
        }
        // Selection/edit behavior only for editable lists (not detail view)
        if (!readOnly) {
          row.addEventListener("click", (e) => {
            const idsInOrder = Array.from(
              container.querySelectorAll("div[data-id]"),
            ).map((el) => el.getAttribute("data-id"));
            if (
              e.shiftKey &&
              window.kbLastAttrAnchorId &&
              idsInOrder.includes(window.kbLastAttrAnchorId)
            ) {
              const start = idsInOrder.indexOf(window.kbLastAttrAnchorId);
              const end = idsInOrder.indexOf(dataId);
              const [a, b] = start < end ? [start, end] : [end, start];
              window.kbSelectedAttrIds.clear();
              idsInOrder
                .slice(a, b + 1)
                .forEach((x) => window.kbSelectedAttrIds.add(x));
            } else if (e.ctrlKey || e.metaKey) {
              if (window.kbSelectedAttrIds.has(dataId))
                window.kbSelectedAttrIds.delete(dataId);
              else window.kbSelectedAttrIds.add(dataId);
              window.kbLastAttrAnchorId = dataId;
            } else {
              window.kbSelectedAttrIds.clear();
              window.kbSelectedAttrIds.add(dataId);
              window.kbLastAttrAnchorId = dataId;
            }
            updateAttrSelectionStyles();
            ensureAttrButtonsState();
          });
          row.addEventListener("dblclick", (e) => {
            if (!window.canEditCurrentKnowledge?.()) return;
            e.stopPropagation();
            openAttrEditorForRow(row, it, vi, nodeId);
          });
        }
        frag.appendChild(row);
        if (!readOnly && showQuickAddBtn) {
          const quickAddBtn = document.createElement("button");
          quickAddBtn.type = "button";
          quickAddBtn.className = "btn sm attr-quick-add-btn";
          quickAddBtn.title = `为${it?.property_label_zh || it?.property || "该属性"}新增属性值`;
          quickAddBtn.setAttribute("aria-label", quickAddBtn.title);
          quickAddBtn.innerHTML = '<i class="fa-solid fa-plus"></i>';
          quickAddBtn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            openQuickAddAttrForProperty(it, nodeId, row);
          });
          row.appendChild(quickAddBtn);
        }
      }
    }
    container.appendChild(frag);
    if (!readOnly) container.appendChild(status);
    container._attrRenderSignature = signature;
    container._attrRenderedFirst = container.firstChild;
    // only update selection/styles for interactive attrList (left panel)
    if (!readOnly) {
      updateAttrSelectionStyles();
      ensureAttrButtonsState();
    }
  }

  function normalizeEntityIdForCompare(id) {
    try {
      if (typeof normalizeEntityIdForApi === "function") {
        const normalized = normalizeEntityIdForApi(id || "");
        return (normalized || "").trim();
      }
    } catch {}
    return (id || "").toString().trim();
  }

  function isDetailPanelShowingEntity(nodeId) {
    try {
      if (!nodeId) return false;
      const detailPanelEl = document.getElementById("detailPanel");
      if (!detailPanelEl || detailPanelEl.style.display === "none")
        return false;
      const panelId =
        (detailPanelEl.dataset && detailPanelEl.dataset.entityId) ||
        window.kbActiveDetailNodeId ||
        window.kbActiveDetailRouteId ||
        "";
      if (!panelId) return false;
      return (
        normalizeEntityIdForCompare(panelId) ===
        normalizeEntityIdForCompare(nodeId)
      );
    } catch (err) {
      console.error("isDetailPanelShowingEntity failed", err);
      return false;
    }
  }

  function syncDetailAttrList(items, nodeId) {
    try {
      if (!isDetailPanelShowingEntity(nodeId)) return;
      const detailListEl = document.getElementById("detailAttrList");
      if (!detailListEl) return;
      renderAttrList(
        detailListEl,
        Array.isArray(items) ? items : [],
        normalizeEntityIdForCompare(nodeId),
      );
    } catch (err) {
      console.error("syncDetailAttrList failed", err);
    }
  }

  if (btnAttrQualifierToggle) {
    btnAttrQualifierToggle.addEventListener("click", () => {
      if (!attrValueQualifier || !attrValueQualifier.parentElement) return;
      const row = attrValueQualifier.parentElement;
      const isOpen = row.style.display !== "none" && row.style.display !== "";
      if (!isOpen) {
        row.style.display = "flex";
        btnAttrQualifierToggle.classList.add("active");
        setTimeout(() => {
          attrValueQualifier.focus();
        }, 0);
      } else {
        row.style.display = "none";
        btnAttrQualifierToggle.classList.remove("active");
      }
    });
  }

  function resetAttrForm() {
    if (byId("attrCustomName")) byId("attrCustomName").value = "";
    if (byId("attrSnaktype")) byId("attrSnaktype").value = "value";
    window.kbEditingValueIndex = -1;
    ensureAttrInlineEditorLayout();
    resetEditingRow();
    if (attrForm) attrForm.classList.remove("value-only-editing");
    if (attrForm) attrForm.classList.remove("relation-inline-editing");
    try {
      if (
        window.kbSelectedAttrIds &&
        typeof window.kbSelectedAttrIds.clear === "function"
      ) {
        window.kbSelectedAttrIds.clear();
      }
    } catch (e) {}
    window.kbSelectedSchemaPropId = "";
    window.kbSelectedSchemaPropLabel = "";
    const currentPropEl = byId("attrCurrentProp");
    if (currentPropEl) {
      currentPropEl.textContent = "";
    }
    if (attrPropSearchInput) {
      attrPropSearchInput.value = "";
    }
    const attrPropPickerList = byId("attrPropPickerList");
    if (attrPropPickerList) {
      attrPropPickerList.selectedIndex = -1;
    }
    attrId.value = "";
    attrProp.value = "";
    attrPropLabel.value = "";
    attrType.value = "string";
    try {
      attrValue.value = "";
    } catch {}
    if (attrValueQualifier && attrValueQualifier.parentElement) {
      attrValueQualifier.parentElement.style.display = "none";
      attrValueQualifier.value = "";
    }
    if (btnAttrQualifierToggle) {
      btnAttrQualifierToggle.classList.remove("active");
    }
    try {
      attrValueUrl.value = "";
      attrValueDate.value = "";
      attrValueAmount.value = "";
      attrValueUnit.value = "";
      attrValueLat.value = "";
      attrValueLon.value = "";
      attrValueMonoText.value = "";
      attrValueMonoLang.value = "";
    } catch {}
    // Clear image upload
    clearImageUpload();
    clearEntitySearchState();
    attrMsg.textContent = "";
    updateDatatypeUI("string");
    try {
      updateAttrSelectionStyles();
      ensureAttrButtonsState();
    } catch (e) {}
  }

  function updateDatatypeUI(dtype, valueType) {
    const normalized = mapDatatypeToUi(dtype, valueType) || "string";
    if (btnAttrQualifierToggle) {
      btnAttrQualifierToggle.style.display = "inline-flex";
    }
    // 动态获取 attrDatatypeGroups，确保能正确找到元素
    const groupsContainer = document.getElementById("attrDatatypeGroups");
    const groups = groupsContainer
      ? groupsContainer.querySelectorAll(".dtype-group")
      : [];
    groups.forEach((g) => {
      const gDtype = g.getAttribute("data-dtype");
      const shouldShow = gDtype === normalized && (byId("attrSnaktype")?.value || "value") === "value";
      if (shouldShow) {
        g.style.display = "flex";
      } else {
        g.style.display = "none";
      }
    });
    const hintEl = document.getElementById("attrDatatypeHint");
    if (hintEl) {
      const parts = [`数据类型：${normalized || "string"}`];
      if (valueType) parts.push(`数值类型：${valueType}`);
      hintEl.textContent = parts.join("　");
    }
  }

  function inferEntityTypeFromId(entityId) {
    if (!entityId) return "item";
    if (/^L\d+-F\d+$/i.test(entityId)) return "form";
    if (/^L\d+-S\d+$/i.test(entityId)) return "sense";
    const c = entityId.charAt(0).toUpperCase();
    if (c === "Q") return "item";
    if (c === "P") return "property";
    if (c === "L") return "lexeme";
    if (c === "E") return "entity";
    return "item";
  }

  function parseEntityIdFromInput(value) {
    if (!value || typeof value !== "string") return "";
    const trimmed = value.trim();
    const match = trimmed.match(/^(?:entity\/)?([QPLE]\d+(?:-[FS]\d+)?)$/i);
    if (!match) return "";
    return match[1].toUpperCase();
  }

  function extractEntityIdFromAttrValue(value) {
    try {
      if (!value && value !== 0) return "";
      const candidates = [
        value?.id,
        value?.["entity-id"],
        value?.entity_id,
        value?.entityId,
        value?.["numeric-id"],
        value?.numeric_id,
        value?.numericId,
        value?.value?.id,
        value?.value?.["entity-id"],
        value?.value?.entity_id,
        value?.value?.entityId,
        value?.value?.["numeric-id"],
        value?.value?.numeric_id,
        value?.value?.numericId,
      ];
      for (const candidate of candidates) {
        if (!candidate && candidate !== 0) continue;
        const text = String(candidate).trim();
        if (!text) continue;
        if (typeof stripEntityIdPrefix === "function") {
          return stripEntityIdPrefix(text) || text;
        }
        return text.replace(/^entity\//i, "");
      }
      if (typeof value === "string") {
        const parsed = parseEntityIdFromInput(value);
        if (parsed) return parsed;
        const trimmed = value.trim();
        if (trimmed) {
          if (typeof stripEntityIdPrefix === "function") {
            return stripEntityIdPrefix(trimmed) || trimmed;
          }
          return trimmed.replace(/^entity\//i, "");
        }
      }
    } catch {}
    return "";
  }

  function openEntityDetailFromAttrValue(value) {
    try {
      const routeId = extractEntityIdFromAttrValue(value);
      if (!routeId) return false;
      const preservedSidebarState = {
        selectedRowId: window.kbSelectedRowId,
        selectedRowIds: window.kbSelectedRowIds
          ? new Set(window.kbSelectedRowIds)
          : new Set(),
        selectedNodeId: window.kbSelectedNodeId,
        currentNodeId: window.kbCurrentNodeId,
        lastAnchorRowId: window.kbLastAnchorRowId,
        formId:
          document.getElementById("fId")?.value?.toString().trim() || "",
      };
      const canonicalId =
        typeof normalizeEntityIdForApi === "function"
          ? normalizeEntityIdForApi(routeId)
          : typeof ensureEntityIdPrefix === "function"
            ? ensureEntityIdPrefix(routeId)
            : routeId;
      window.kbActiveDetailRouteId = routeId;
      window.kbActiveDetailNodeId = canonicalId || routeId;
      const restoreSidebarState = () => {
        try {
          window.kbSelectedRowId = preservedSidebarState.selectedRowId || "";
          window.kbSelectedRowIds = new Set(
            preservedSidebarState.selectedRowIds || [],
          );
          window.kbSelectedNodeId = preservedSidebarState.selectedNodeId || "";
          window.kbCurrentNodeId = preservedSidebarState.currentNodeId || "";
          window.kbLastAnchorRowId = preservedSidebarState.lastAnchorRowId || "";
          const formIdEl = document.getElementById("fId");
          if (formIdEl) formIdEl.value = preservedSidebarState.formId || "";
        } catch {}
      };
      if (typeof showNodeDetailInline === "function") {
        Promise.resolve(
          showNodeDetailInline(routeId, { preserveSidebarState: true }),
        ).finally(restoreSidebarState);
        restoreSidebarState();
        try {
          window.kbViewMode = "detail";
        } catch {}
        return true;
      }
      if (typeof setViewMode === "function") {
        setViewMode("detail", { targetNodeId: routeId });
        return true;
      }
      if (typeof focusNode === "function") {
        focusNode(canonicalId || routeId, { fit: false, duration: 180 });
        return true;
      }
    } catch (err) {
      console.error("openEntityDetailFromAttrValue failed", err);
    }
    return false;
  }

  function updateEntitySelectionPreview(label, id) {
    if (!attrEntitySelectedPreview) return;
    if (!id) {
      attrEntitySelectedPreview.style.display = "";
      attrEntitySelectedPreview.textContent = "当前未选择实体";
      if (attrEntitySearchInput) attrEntitySearchInput.value = "";
      return;
    }
    const text = label || id;
    if (attrEntitySearchInput) {
      attrEntitySearchInput.value = text;
    }
    attrEntitySelectedPreview.style.display = "";
    attrEntitySelectedPreview.textContent =
      label && label !== id ? `当前实体：${label} (${id})` : `当前实体：${id}`;
  }

  function renderEntitySearchResults(items) {
    if (!attrEntitySearchResults || !attrEntitySearchResultsWrap) return;
    attrEntitySearchResults.innerHTML = "";
    const normalized = [];
    (Array.isArray(items) ? items : []).forEach((raw) => {
      const norm = normalizeEntitySearchItem(raw);
      if (norm && norm.id) normalized.push(norm);
    });
    attrEntitySearchItems = normalized;
    if (!attrEntitySearchItems.length) {
      attrEntitySearchResultsWrap.style.display = "none";
      attrEntitySearchResults.style.display = "none";
      return;
    }
    const frag = document.createDocumentFragment();
    attrEntitySearchItems.forEach((it, idx) => {
      const id = (it?.id || "").toString();
      const opt = document.createElement("option");
      opt.value = id;
      const label = it?.label || id;
      const countInfo =
        typeof it?.count === "number" && it.count > 0 ? ` · ${it.count}次` : "";
      opt.textContent = `${label} (${id})${countInfo}`;
      if (idx === 0) opt.selected = true;
      frag.appendChild(opt);
    });
    attrEntitySearchResults.appendChild(frag);
    attrEntitySearchResultsWrap.style.display = "";
    attrEntitySearchResults.style.display = "block";
  }

  function applyEntitySelectionById(entityId) {
    if (
      !attrValueEntityType ||
      !attrValueEntityId ||
      !attrValueEntityNumericId
    ) {
      return;
    }
    if (!entityId) {
      attrValueEntityType.value = "";
      attrValueEntityId.value = "";
      attrValueEntityNumericId.value = "";
      updateEntitySelectionPreview("", "");
      return;
    }
    const found = attrEntitySearchItems.find(
      (it) => (it?.id || "") === entityId,
    );
    const id = entityId;
    const label = found?.label || "";
    let numericValue = found?.numeric_id || "";
    if (!numericValue) {
      const numericMatch = id.match(/(\d+)/);
      numericValue = numericMatch ? numericMatch[1] : "";
    }
    attrValueEntityId.value = id;
    attrValueEntityNumericId.value = numericValue ? String(numericValue) : "";
    attrValueEntityType.value = found?.entity_type || inferEntityTypeFromId(id);
    updateEntitySelectionPreview(label, id);
    if (attrEntitySearchStatus) {
      attrEntitySearchStatus.textContent = "";
    }
  }

  async function searchEntitiesByKeyword(keyword) {
    const term = (keyword || "").trim();
    const propertyId = attrProp?.value || window.kbSelectedSchemaPropId || '';
    if (propertyId && (activeTailOntology || !term)) return loadEntitySuggestionsForProperty(propertyId, { query: term });
    const version = ++entitySuggestionVersion;

    if (!term) {
      if (attrEntitySearchStatus)
        attrEntitySearchStatus.textContent = "请输入检索关键词";
      renderEntitySearchResults([]);
      return;
    }
    attrEntitySearchStatus.textContent = "检索中…";
    try {
      const url = new URL("/api/kb/entity_search", window.location.origin);
      if (typeof window.appendCurrentDbParam === "function") {
        const scopedUrl = window.appendCurrentDbParam(url);
        if (scopedUrl instanceof URL) {
          url.search = scopedUrl.search;
        }
      }
      url.searchParams.set("limit", 20);
      url.searchParams.set("offset", 0);
      url.searchParams.set("q", term);
      const resp = await fetch(url.toString());
      if (!resp.ok) throw new Error("HTTP " + resp.status);
      const data = await resp.json();
      const items = Array.isArray(data?.nodes) ? data.nodes : [];
      if (version !== entitySuggestionVersion) return;
      renderEntitySearchResults(items);
      if (!items.length) {
        attrEntitySearchStatus.textContent = "未找到匹配实体";
      } else {
        attrEntitySearchStatus.textContent = `找到 ${items.length} 条结果`;
        if (attrEntitySearchResults) attrEntitySearchResults.focus();
      }
    } catch (err) {
      if (version !== entitySuggestionVersion) return;
      console.error("entity search failed", err);
      attrEntitySearchStatus.textContent = "检索失败";
      renderEntitySearchResults([]);
    }
  }

  async function loadEntitySuggestionsForProperty(propertyId, options = {}) {
    const prop = String(propertyId || '').trim();
    const version = ++entitySuggestionVersion;
    activeTailOntology = null;
    renderEntitySearchResults([]);
    if (!prop) return;
    const url = new URL('/api/kb/property/value_suggestions', window.location.origin);
    if (typeof window.appendCurrentDbParam === 'function') {
      const scoped = window.appendCurrentDbParam(url);
      if (scoped instanceof URL) url.search = scoped.search;
    }
    const scope = url.searchParams.get('db');
    url.searchParams.set('property', prop);
    url.searchParams.set('limit', String(Number(options.limit) || 100));
    if (options.query) url.searchParams.set('q', options.query);
    const entityId = document.getElementById('fId')?.value || window.kbSelectedRowId || '';
    if (entityId) url.searchParams.set('entity_id', entityId);
    const isCurrent = () => {
      const currentUrl = new URL('/api/kb/property/value_suggestions', window.location.origin);
      const scoped = window.appendCurrentDbParam?.(currentUrl) || currentUrl;
      return version === entitySuggestionVersion && scoped.searchParams.get('db') === scope;
    };
    if (attrEntitySearchStatus) attrEntitySearchStatus.textContent = '正在加载属性对应的对象知识…';
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const data = await response.json();
      if (!isCurrent()) return;
      const items = Array.isArray(data.items) ? data.items : [];
      activeTailOntology = data.source === 'tail_ontology' ? data.tailOntology : null;
      renderEntitySearchResults(items);
      if (attrEntitySearchStatus) {
        const typeName = activeTailOntology?.name || activeTailOntology?.id;
        attrEntitySearchStatus.textContent = typeName
          ? (items.length ? `推荐「${typeName}」及其子本体的对象知识（${items.length} 条）` : `「${typeName}」及其子本体下暂无匹配的对象知识`)
          : (items.length ? `历史属性值推荐（${items.length} 条）` : '该属性未定义尾实体本体，暂无历史推荐，可输入关键词搜索');
      }
    } catch (error) {
      if (!isCurrent()) return;
      console.error('loadEntitySuggestionsForProperty failed', error);
      if (attrEntitySearchStatus) attrEntitySearchStatus.textContent = '对象知识推荐加载失败，请重新选择属性或搜索';
    }
  }

  if (typeof window !== "undefined") {
    window.loadEntitySuggestionsForProperty = loadEntitySuggestionsForProperty;
  }

  function clearEntitySearchState() {
    entitySuggestionVersion++;
    activeTailOntology = null;
    attrEntitySearchItems = [];
    if (attrEntitySearchResults) {
      attrEntitySearchResults.innerHTML = "";
      attrEntitySearchResults.style.display = "none";
    }
    if (attrEntitySearchResultsWrap)
      attrEntitySearchResultsWrap.style.display = "none";
    if (attrEntitySearchStatus) attrEntitySearchStatus.textContent = "";
    if (attrEntitySearchInput) attrEntitySearchInput.value = "";
    if (attrValueEntityType) attrValueEntityType.value = "";
    if (attrValueEntityId) attrValueEntityId.value = "";
    if (attrValueEntityNumericId) attrValueEntityNumericId.value = "";
    updateEntitySelectionPreview("", "");
  }

  function clearImageUpload() {
    if (attrValueImage) attrValueImage.value = "";
    if (attrValueImageUrl) attrValueImageUrl.value = "";
    if (attrImagePreview) attrImagePreview.style.display = "none";
    if (attrImagePreviewImg) attrImagePreviewImg.src = "";
    if (attrImageFileName) attrImageFileName.textContent = "";
    if (attrImageStateText) attrImageStateText.textContent = "";
  }

  async function uploadAttrImageFile(file) {
    if (!file) return;
    clearImageUpload();
    if (attrImageFileName) attrImageFileName.textContent = file.name;
    if (attrImageStateText)
      attrImageStateText.textContent = `正在上传：${file.name}`;
    const uploadUrl = new URL("/api/kb/upload-image", window.location.origin);
    if (typeof window.appendCurrentDbParam === "function") {
      const scopedUrl = window.appendCurrentDbParam(uploadUrl);
      if (scopedUrl instanceof URL) uploadUrl.search = scopedUrl.search;
    }
    const formData = new FormData();
    formData.append("file", file);
    try {
      const resp = await fetch(uploadUrl.toString(), {
        method: "POST",
        body: formData,
      });
      if (!resp.ok) {
        const text = await resp.text();
        throw new Error(text || "上传失败");
      }
      const result = await resp.json();
      const fileUrl = result.url || "";
      if (!fileUrl) throw new Error("上传失败");
      if (attrValueImageUrl) attrValueImageUrl.value = fileUrl;
      if (attrImagePreviewImg) attrImagePreviewImg.src = fileUrl;
      if (attrImagePreview) attrImagePreview.style.display = "block";
      if (attrImageStateText)
        attrImageStateText.textContent = `已上传：${file.name}`;
      return fileUrl;
    } catch (err) {
      console.error(err);
      if (attrImageStateText)
        attrImageStateText.textContent = `上传失败：${err?.message || err}`;
      const reader = new FileReader();
      reader.onload = (ev) => {
        if (attrImagePreviewImg) attrImagePreviewImg.src = ev.target.result;
        if (attrImagePreview) attrImagePreview.style.display = "block";
        if (attrValueImageUrl) attrValueImageUrl.value = ev.target.result;
      };
      reader.readAsDataURL(file);
      return null;
    }
  }

  // Handle upload button click - trigger file picker
  if (btnAttrImageUpload) {
    btnAttrImageUpload.addEventListener("click", (e) => {
      e.preventDefault();
      if (attrValueImage) attrValueImage.click();
    });
  }

  // Handle image file selection
  if (attrValueImage) {
    attrValueImage.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) {
        clearImageUpload();
        return;
      }
      await uploadAttrImageFile(file);
    });
  }

  // Handle image clear button
  if (btnAttrImageClear) {
    btnAttrImageClear.addEventListener("click", (e) => {
      e.preventDefault();
      clearImageUpload();
    });
  }

  async function handlePastedImage(file) {
    if (!file) return;
    await uploadAttrImageFile(file);
  }

  function extractPastedImageUrl(clipboardData) {
    if (!clipboardData) return "";
    const tryResolve = (raw) => {
      const value = String(raw || "").trim();
      if (!value) return "";
      if (/^data:(image|video)\//i.test(value)) return value;
      if (/^https?:\/\//i.test(value)) return value;
      return "";
    };
    const plain = tryResolve(clipboardData.getData?.("text/plain"));
    if (plain) return plain;
    const html = String(clipboardData.getData?.("text/html") || "");
    if (html) {
      const match = html.match(/<img[^>]+src=["']([^"']+)["']/i);
      if (match && match[1]) {
        const fromHtml = tryResolve(match[1]);
        if (fromHtml) return fromHtml;
      }
    }
    return "";
  }

  function handleClipboardPaste(event) {
    if (!event.clipboardData) return;
    const items = Array.from(event.clipboardData.items || []);
    const imageItem = items.find((item) => item.type.startsWith("image/"));
    if (imageItem) {
      event.preventDefault();
      const file = imageItem.getAsFile();
      if (!file) return;
      clearImageUpload();
      handlePastedImage(file);
      return;
    }
    const pastedUrl = extractPastedImageUrl(event.clipboardData);
    if (!pastedUrl) return;
    event.preventDefault();
    if (attrValueImageUrl) {
      attrValueImageUrl.value = pastedUrl;
      attrValueImageUrl.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }

  // When user manually types/pastes a URL, update preview
  if (attrValueImageUrl) {
    attrValueImageUrl.addEventListener("input", () => {
      const url = attrValueImageUrl.value.trim();
      if (url && !url.startsWith("data:")) {
        if (attrImagePreviewImg) attrImagePreviewImg.src = url;
        if (attrImagePreview) attrImagePreview.style.display = "block";
        if (attrImageStateText) attrImageStateText.textContent = "";
      } else if (!url) {
        if (attrImagePreview) attrImagePreview.style.display = "none";
        if (attrImagePreviewImg) attrImagePreviewImg.src = "";
      }
    });
    attrValueImageUrl.addEventListener("paste", handleClipboardPaste);
  }

  if (attrEntitySearchInput) {
    attrEntitySearchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const rawValue = attrEntitySearchInput.value || "";
        const directEntityId = parseEntityIdFromInput(rawValue);
        if (directEntityId) {
          applyEntitySelectionById(directEntityId);
          if (attrEntitySearchStatus)
            attrEntitySearchStatus.textContent = "已选择实体";
          if (attrEntitySearchResultsWrap)
            attrEntitySearchResultsWrap.style.display = "none";
          return;
        }
        searchEntitiesByKeyword(rawValue);
      }
    });
  }

  if (attrEntitySearchResults) {
    const hideSearchResults = () => {
      if (attrEntitySearchResultsWrap)
        attrEntitySearchResultsWrap.style.display = "none";
      if (attrEntitySearchResults)
        attrEntitySearchResults.style.display = "none";
    };

    const selectAndHide = () => {
      const selectedId = (attrEntitySearchResults.value || "").trim();
      if (selectedId) {
        applyEntitySelectionById(selectedId);
        hideSearchResults();
      }
    };

    attrEntitySearchResults.addEventListener("dblclick", selectAndHide);
  }

  const attributeRequests = new Map();
  function fetchAttributeData(url, force = false) {
    const key = `${window.authUser?.id || 'anonymous'}:${String(url)}`;
    if (!force && attributeRequests.has(key)) return attributeRequests.get(key);
    const promise = fetch(String(url), { cache: 'no-store' }).then(async (response) => {
      if (!response.ok) throw new Error('属性加载失败，请重试');
      return response.json();
    }).finally(() => { if (attributeRequests.get(key) === promise) attributeRequests.delete(key); });
    attributeRequests.set(key, promise);
    return promise;
  }
  window.kbFetchAttributeData = fetchAttributeData;
  let activeAttributeLoad = null;
  function loadAttributes(nodeId, options = {}) {
    const key = `${window.authUser?.id || 'anonymous'}:${window.getCurrentDbParam() || ''}:${String(nodeId || '').replace(/^entity\//, '')}`;
    if (!options.force && activeAttributeLoad?.key === key && activeAttributeLoad.sequence === window.kbAttrLoadRequestSeq) return activeAttributeLoad.promise;
    const state = { key, sequence: 0, promise: null };
    state.promise = performLoadAttributes(nodeId, options).catch((error) => {
      if (window.kbAttrLoadRequestSeq !== state.sequence) return;
      attrList.dataset.loadState = 'error';
      const message = document.createElement('div'); message.className = 'relation-load-error muted'; message.setAttribute('role', 'status'); message.textContent = error.message;
      attrList.querySelector('.relation-load-error')?.remove();
      if (attrList._attrRenderedFirst !== attrList.firstChild) attrList.replaceChildren();
      attrList.appendChild(message);
    }).finally(() => {
      if (activeAttributeLoad === state) { activeAttributeLoad = null; attrList.removeAttribute('aria-busy'); }
    });
    state.sequence = window.kbAttrLoadRequestSeq;
    activeAttributeLoad = state;
    return state.promise;
  }
  async function performLoadAttributes(nodeId, options) {
    const requestSeq = (window.kbAttrLoadRequestSeq || 0) + 1;
    window.kbAttrLoadRequestSeq = requestSeq;
    if (!nodeId) {
      try {
        resetAttrForm();
      } catch (e) {}
      try {
        if (
          window.kbSelectedAttrIds &&
          typeof window.kbSelectedAttrIds.clear === "function"
        ) {
          window.kbSelectedAttrIds.clear();
        }
      } catch (e) {}
      try {
        ensureAttrButtonsState();
      } catch (e) {}
      attrList.innerHTML = "";
      delete attrList.dataset.entityKey;
      delete attrList.dataset.loadState;
      attrPanel.style.display = "none";
      const badge = document.getElementById("attrCountBadge");
      if (badge) badge.textContent = "0";
      return;
    }
    const fullId = nodeId.startsWith("entity/") ? nodeId : "entity/" + nodeId;
    const entityKey = `${window.authUser?.id || 'anonymous'}:${window.getCurrentDbParam() || ''}:${fullId}`;
    if (attrList.dataset.entityKey !== entityKey) {
      try { resetAttrForm(); window.kbSelectedAttrIds?.clear(); } catch {}
      attrList.innerHTML = '<div class="muted">加载属性中…</div>';
      attrList.dataset.entityKey = entityKey;
    }
    attrList.dataset.loadState = 'loading';
    attrPanel.style.display = "";
    attrList.setAttribute('aria-busy', 'true');

    // Always fetch from server to ensure fresh data
    const attrUrl = new URL("/api/kb/node/attributes", window.location.origin);
    if (typeof window.appendCurrentDbParam === "function") {
      const scopedUrl = window.appendCurrentDbParam(attrUrl);
      if (scopedUrl instanceof URL) {
        attrUrl.search = scopedUrl.search;
      }
    }
    attrUrl.searchParams.set("id", fullId);
    const data = await fetchAttributeData(attrUrl.toString(), options.force);
    if ((window.kbAttrLoadRequestSeq || 0) !== requestSeq) return;
    let items = Array.isArray(data.items) ? data.items : [];
    items.rowOrder = data.row_order;
    attrList.querySelector('.relation-load-error')?.remove();
    // store in cache
    try {
      window.kbAttrCache.set(fullId, { ts: Date.now(), items: items });
    } catch {}
    window.kbAttrItems = items;
    if (!items.length) {
      try {
        resetAttrForm();
      } catch (e) {}
    }
    let rendered = false;
    try {
      renderAttrList(attrList, items, fullId);
      rendered = true;
    } catch (e) {
      console.error("renderAttrList failed", e);
    }
    attrList.dataset.loadState = rendered ? 'ready' : 'error';
    // Update count badge
    try {
      const badge = document.getElementById("attrCountBadge");
      if (badge) badge.textContent = items.length;
    } catch {}
    syncDetailAttrList(items, fullId);
  }

  // 从 kbAttrItems 同步当前节点图像到 cy 图
  function syncCyNodeImage(nodeId) {
    if (!window.kbCy) return;
    try {
      const normalizedId = String(nodeId || "").trim();
      const rawId = normalizedId.replace(/^entity\//, "");
      const prefixedId = rawId ? `entity/${rawId}` : normalizedId;
      const candidates = [normalizedId, rawId, prefixedId].filter(Boolean);
      const cyNode = candidates
        .map((id) => window.kbCy.getElementById(id))
        .find((node) => node && node.length);
      if (!cyNode || !cyNode.length) return;
      const items = window.kbAttrItems || [];
      const imageAttr = items.find(
        (it) =>
          it.datatype === "commonsMedia" ||
          (typeof it.key === "string" &&
            (it.key.toLowerCase() === "image" ||
              it.key.toLowerCase().includes("image"))) ||
          (it.datavalue && it.datavalue.type === "commonsMedia"),
      );
      let nextUrl = "";
      if (imageAttr) {
        const v = imageAttr.value;
        if (typeof v === "string") nextUrl = v;
        else if (Array.isArray(v) && typeof v[0] === "string") nextUrl = v[0];
      }
      cyNode.data("image", nextUrl || "");
      try {
        cyNode.style("background-image", nextUrl || "");
      } catch {}
      try {
        cyNode.updateStyle();
      } catch {}
      try {
        window.kbCy.style().update();
      } catch {}
      try {
        window.kbCy.elements().updateStyle();
      } catch {}
    } catch {}
  }

  function updateAttrSelectionStyles() {
    try {
      // update left attrList
      try {
        attrList.querySelectorAll("div[data-id]").forEach((el) => {
          const id = el.getAttribute("data-id");
          const valEl = el.children[1];
          if (window.kbSelectedAttrIds.has(id)) {
            el.style.background = "";
            if (valEl) {
              valEl.style.background = "rgba(79,70,229,0.10)";
            }
          } else {
            el.style.background = "";
            if (valEl) {
              valEl.style.background = "";
            }
          }
        });
      } catch (e) {}
      // detail infobox is display-only; do not apply selection highlight there
    } catch {}
  }

  function normalizeRelationEntityId(value) {
    const raw = (value || "").toString().trim();
    if (!raw) return "";
    return raw.replace(/^entity\//i, "");
  }

  function resolveRelationRowDataIdByEdgeId(edgeId) {
    const rawEdgeId = (edgeId || "").toString().trim();
    if (!rawEdgeId) return "";
    const splitIndex = rawEdgeId.lastIndexOf(":");
    if (splitIndex <= 0) return "";
    const attrDbId = rawEdgeId.slice(0, splitIndex);
    const targetId = normalizeRelationEntityId(rawEdgeId.slice(splitIndex + 1));
    const items = Array.isArray(window.kbAttrItems) ? window.kbAttrItems : [];
    const relationItem = items.find((item) => String(item?.id || "") === attrDbId);
    if (!relationItem) return "";
    const values = Array.isArray(relationItem.value)
      ? relationItem.value
      : [relationItem.value];
    for (let index = 0; index < values.length; index += 1) {
      const value = values[index];
      const valueTargetId = normalizeRelationEntityId(
        value?.id ||
          value?.entity_id ||
          value?.entityId ||
          value?.value?.id ||
          "",
      );
      if (valueTargetId && valueTargetId === targetId) {
        return `${attrDbId}::${index}`;
      }
    }
    return `${attrDbId}::0`;
  }

  function highlightRelationAttrByEdgeId(edgeId, options = {}) {
    try {
      const dataId = resolveRelationRowDataIdByEdgeId(edgeId);
      if (!dataId || !attrList) return false;
      const escapedDataId =
        typeof CSS !== "undefined" && typeof CSS.escape === "function"
          ? CSS.escape(dataId)
          : dataId.replace(/"/g, '\\"');
      const row = attrList.querySelector(`div[data-id="${escapedDataId}"]`);
      if (!row) return false;
      if (
        window.kbSelectedAttrIds &&
        typeof window.kbSelectedAttrIds.clear === "function"
      ) {
        window.kbSelectedAttrIds.clear();
        window.kbSelectedAttrIds.add(dataId);
      }
      window.kbLastAttrAnchorId = dataId;
      updateAttrSelectionStyles();
      ensureAttrButtonsState();
      if (options.scroll !== false) {
        row.scrollIntoView({
          behavior: options.behavior || "smooth",
          block: options.block || "nearest",
          inline: "nearest",
        });
      }
      return true;
    } catch (err) {
      console.error("highlightRelationAttrByEdgeId failed", err);
      return false;
    }
  }

  function openRelationAttrEditorByEdgeId(edgeId, options = {}) {
    try {
      const dataId = resolveRelationRowDataIdByEdgeId(edgeId);
      if (!dataId || !attrList) return false;
      const escapedDataId =
        typeof CSS !== "undefined" && typeof CSS.escape === "function"
          ? CSS.escape(dataId)
          : dataId.replace(/"/g, '\\"');
      const row = attrList.querySelector(`div[data-id="${escapedDataId}"]`);
      if (!row) return false;
      const parts = dataId.split("::");
      const attrDbId = parts[0] || "";
      const valueIndex = parts.length > 1 ? parseInt(parts[1], 10) : 0;
      const items = Array.isArray(window.kbAttrItems) ? window.kbAttrItems : [];
      const relationItem = items.find((item) => String(item?.id || "") === attrDbId);
      const nodeIdRaw =
        (relationItem?.node_id || "").toString().trim() ||
        (options.nodeId || "").toString().trim() ||
        (byId("fId")?.value || "").trim();
      const nodeId = nodeIdRaw
        ? nodeIdRaw.startsWith("entity/")
          ? nodeIdRaw
          : `entity/${nodeIdRaw}`
        : "";
      if (!relationItem || !nodeId) return false;
      if (options.highlightFirst !== false) {
        highlightRelationAttrByEdgeId(edgeId, {
          scroll: options.scroll !== false,
          behavior: options.behavior,
          block: options.block,
        });
      }
      openAttrEditorForRow(row, relationItem, Number.isFinite(valueIndex) ? valueIndex : 0, nodeId);
      return true;
    } catch (err) {
      console.error("openRelationAttrEditorByEdgeId failed", err);
      return false;
    }
  }

  function ensureAttrButtonsState() {
    const count = window.kbSelectedAttrIds.size || 0;
    if (btnAttrEditSelected) btnAttrEditSelected.disabled = count !== 1;
    if (btnAttrDeleteSelected) btnAttrDeleteSelected.disabled = count === 0;
  }

  function extractDateString(value, preserveTime = false) {
    try {
      if (value == null) return "";
      let raw = "";
      if (typeof value === "string") {
        raw = value;
      } else if (typeof value === "object") {
        if (typeof value.date === "string" && value.date.trim())
          raw = value.date;
        else if (typeof value.time === "string" && value.time.trim())
          raw = value.time;
        else if (typeof value.value === "string" && value.value.trim())
          raw = value.value;
      }
      raw = (raw || "").trim();
      if (!raw) return "";
      if (raw.startsWith("+")) raw = raw.slice(1);
      if (!preserveTime && raw.includes("T")) raw = raw.split("T")[0];
      if (typeof value === "object" && value?.time) {
        const dateOnly = raw.split("T")[0];
        if (value.precision <= 9) return dateOnly.split(/-(?=\d{2}-)/)[0];
        if (value.precision === 10) return dateOnly.replace(/-\d{2}$/, "");
      }
      return raw;
    } catch {
      return "";
    }
  }

  function formatAttributeTimeRange(item, value) {
    if (String(item.datatype || '').toLowerCase() !== 'time') return '';
    const qualifiers = item.qualifiers || {};
    const endSnaks = qualifiers.P582 || qualifiers['582'] || qualifiers.end_time;
    const snak = Array.isArray(endSnaks) ? endSnaks[0] : endSnaks;
    const end = snak?.datavalue?.value || snak?.value;
    if (!end) return '';
    const format = date => {
      const text = extractDateString(date);
      const parts = text.match(/^(-?\d{4,})(?:-(\d{2}))?(?:-(\d{2}))?$/);
      if (!parts) return text;
      return parts[1] + '\u5e74' + (parts[2] && parts[2] !== '00' ? Number(parts[2]) + '\u6708' : '') + (parts[3] && parts[3] !== '00' ? Number(parts[3]) + '\u65e5' : '');
    };
    const startText = format(value), endText = format(end);
    return startText && endText ? startText + '\u2014' + endText : '';
  }
  function formatQuantityValue(value) {
    const units = {Q174789:'\u6beb\u7c73',Q174728:'\u5398\u7c73',Q11573:'\u7c73',Q11570:'\u5343\u514b',Q41803:'\u514b'};
    const raw = String(value?.unit || '');
    const unit = value?.unit_label || units[raw.split('/').pop()] || (raw === '1' ? '' : raw);
    return String(value?.amount ?? '') + (unit ? ' ' + unit : '');
  }
  function formatAttrValue(dtype, v) {
    try {
      if (dtype === "wikibase-entityid") {
        try {
          if (!v) return "";
          // Prefer a human-readable Chinese label when available
          const lbl =
            v["entity_label_zh"] ??
            v.entity_label_zh ??
            v["label_zh"] ??
            v.label_zh ??
            null;
          if (lbl != null && String(lbl).trim() !== "") return String(lbl);
          // Prefer numeric-id, fallback to id
          const n = v["numeric-id"] ?? v.numeric_id ?? null;
          if (n != null && n !== "") return String(n);
          if (v.id) return String(v.id);
          return JSON.stringify(v);
        } catch {
          return JSON.stringify(v);
        }
      }
      if (dtype === "string" || dtype === "url") return String(v || "");
      if (dtype === "quantity")
        return formatQuantityValue(v);
      if (dtype === "time") {
        const txt = extractDateString(v);
        return txt || JSON.stringify(v);
      }
      if (dtype === "globecoordinate")
        return `${v?.latitude ?? ""}, ${v?.longitude ?? ""}`;
      return JSON.stringify(v);
    } catch {
      return String(v || "");
    }
  }

  function resolveCommonsMediaSrc(value) {
    try {
      if (Array.isArray(value)) {
        for (const item of value) {
          const nested = resolveCommonsMediaSrc(item);
          if (nested) return nested;
        }
        return "";
      }
      if (value && typeof value === "object") {
        const candidateKeys = [
          "url",
          "href",
          "src",
          "image",
          "imageUrl",
          "filename",
          "fileName",
          "title",
          "name",
          "value",
        ];
        for (const key of candidateKeys) {
          const nested = resolveCommonsMediaSrc(value[key]);
          if (nested) return nested;
        }
        return "";
      }
      const raw = String(value || "").trim();
      if (!raw) return "";
      if (
        (raw.startsWith('"') && raw.endsWith('"')) ||
        (raw.startsWith("'") && raw.endsWith("'"))
      ) {
        return resolveCommonsMediaSrc(raw.slice(1, -1));
      }
      if (
        (raw.startsWith("[") && raw.endsWith("]")) ||
        (raw.startsWith("{") && raw.endsWith("}"))
      ) {
        try {
          return resolveCommonsMediaSrc(JSON.parse(raw));
        } catch {}
      }
      if (/[\r\n,]/.test(raw)) {
        const parts = raw
          .split(/[\r\n,]+/)
          .map((part) => part.trim())
          .filter(Boolean);
        for (const part of parts) {
          const nested = resolveCommonsMediaSrc(part);
          if (nested) return nested;
        }
      }
      if (
        /^data:image\//i.test(raw) ||
        /^https?:\/\//i.test(raw) ||
        raw.startsWith("//") ||
        raw.startsWith("/") ||
        raw.startsWith("./") ||
        raw.startsWith("../")
      ) {
        return raw;
      }
      const normalized = raw
        .replace(/^File:/i, "")
        .replace(/^Image:/i, "")
        .trim();
      if (!normalized) return "";
      return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(normalized)}`;
    } catch {
      return "";
    }
  }

  function isMediaLikeProperty(item) {
    try {
      const text = (
        item?.property_label_zh ||
        item?.property_label ||
        item?.property ||
        item?.label_zh ||
        item?.label ||
        ""
      )
        .toString()
        .trim()
        .toLowerCase();
      if (!text) return false;
      return (
        text.includes("照片") ||
        text.includes("图片") ||
        text.includes("图像") ||
        text.includes("image") ||
        text.includes("photo") ||
        text.includes("media")
      );
    } catch {
      return false;
    }
  }

  function shouldRenderAsMediaThumb(item, value, dtype) {
    try {
      if (String(dtype || "").toLowerCase() === "commonsmedia") return true;
      const src = resolveCommonsMediaSrc(value);
      if (!src) return false;
      if (
        /^data:image\//i.test(src) ||
        /^data:video\//i.test(src) ||
        /\.(mov|mp4|webm|ogg|m4v)(\?|#|$)/i.test(src) ||
        /\.(png|jpe?g|gif|webp|bmp|svg)(\?|#|$)/i.test(src) ||
        src.startsWith("/static/") ||
        src.startsWith("/uploads/") ||
        src.startsWith("/node-images/")
      ) {
        return true;
      }
      return isMediaLikeProperty(item);
    } catch {
      return false;
    }
  }

  function renderMediaThumbHtml(value) {
    const src = resolveCommonsMediaSrc(value);
    if (!src) return '<span class="prop-val null">(空)</span>';
    const safeSrc = escapeHtml(src);
    const isVideo =
      /^data:video\//i.test(src) ||
      /\.(mov|mp4|webm|ogg|m4v)(\?|#|$)/i.test(src) ||
      /\/node-videos\//i.test(src);
    if (isVideo) {
      return `<a class="prop-val commonsmedia-link" href="${safeSrc}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;"><span style="position:relative;display:inline-flex;"><video class="prop-val commonsmedia kb-live-media" src="${safeSrc}" muted loop playsinline preload="metadata" style="display:block;max-width:72px;max-height:72px;border-radius:6px;border:1px solid var(--border);object-fit:cover;background:var(--surface-1);"></video><span class="kb-live-badge">LIVE</span></span></a>`;
    }
    return `<a class="prop-val commonsmedia-link" href="${safeSrc}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;"><img class="prop-val commonsmedia" src="${safeSrc}" alt="media" style="display:block;max-width:72px;max-height:72px;border-radius:6px;border:1px solid var(--border);object-fit:contain;background:var(--surface-1);" /></a>`;
  }

  // Escape HTML in text nodes
  function escapeHtml(s) {
    if (s == null) return "";
    return String(s).replace(/[&<>"']/g, function (c) {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      }[c];
    });
  }

  // Render attribute value as an HTML string with a span and type-specific class
  function renderAttrValue(dtype, v) {
    // By default, do not render qualifier information in relation table values.
    const getInner = () => {
      try {
        const dt = (dtype || "").toLowerCase();
        let text = "";
        if (dt === "wikibase-entityid") {
          try {
            if (!v) return '<span class="prop-val null">(空)</span>';
            const lbl =
              v["entity_label_zh"] ??
              v.entity_label_zh ??
              v["label_zh"] ??
              v.label_zh ??
              null;
            if (lbl != null && String(lbl).trim() !== "") text = String(lbl);
            else if (v["numeric-id"] ?? v.numeric_id)
              text = String(v["numeric-id"] ?? v.numeric_id);
            else if (v.id) text = String(v.id);
            else text = JSON.stringify(v);
            return `<span class="prop-val entityid">${escapeHtml(text)}</span>`;
          } catch {
            return `<span class="prop-val object">${escapeHtml(
              JSON.stringify(v),
            )}</span>`;
          }
        }
        if (dt === "string")
          return `<span class="prop-val string">${escapeHtml(
            String(v || ""),
          )}</span>`;
        if (dt === "monolingualtext") {
          try {
            // expect { language: 'en', text: '...' }
            const lang = v?.language || v?.lang || v?.languageCode || "";
            const text = v?.text ?? v?.value ?? "";
            const out = (lang ? `(${lang}) ` : "") + String(text || "");
            return `<span class="prop-val monolingualtext">${escapeHtml(
              out,
            )}</span>`;
          } catch {
            return `<span class="prop-val monolingualtext">${escapeHtml(
              JSON.stringify(v),
            )}</span>`;
          }
        }
        if (dt === "url") {
          const href = escapeHtml(String(v || ""));
          return `<a class="prop-val url" href="${href}" target="_blank" rel="noopener noreferrer">${href}</a>`;
        }
        if (dt === "commonsmedia") return renderMediaThumbHtml(v);
        if (dt === "quantity") {
          const txt = formatQuantityValue(v);
          return `<span class="prop-val quantity">${escapeHtml(txt)}</span>`;
        }
        if (dt === "time") {
          const txt = extractDateString(v) || JSON.stringify(v);
          return `<span class="prop-val time">${escapeHtml(txt)}</span>`;
        }
        if (dt === "globecoordinate") {
          const txt = `${v?.latitude ?? ""}, ${v?.longitude ?? ""}`;
          return `<span class="prop-val globecoordinate">${escapeHtml(
            txt,
          )}</span>`;
        }
        if (v === null || v === undefined)
          return `<span class="prop-val null">(空)</span>`;
        if (typeof v === "number")
          return `<span class="prop-val number">${escapeHtml(
            String(v),
          )}</span>`;
        if (typeof v === "boolean")
          return `<span class="prop-val boolean">${escapeHtml(
            String(v),
          )}</span>`;
        if (Array.isArray(v))
          return `<span class="prop-val array">${escapeHtml(
            JSON.stringify(v),
          )}</span>`;
        if (typeof v === "object")
          return `<span class="prop-val object">${escapeHtml(
            JSON.stringify(v),
          )}</span>`;
        return `<span class="prop-val string">${escapeHtml(String(v))}</span>`;
      } catch (e) {
        return `<span class="prop-val string">${escapeHtml(
          String(v || ""),
        )}</span>`;
      }
    };

    return getInner() + qualifierHtml;
  }

  function openQuickAddAttrForProperty(item, nodeId, anchorRow) {
    if (!item || !nodeId || !anchorRow) return;
    resetEditingRow();
    ensureAttrInlineEditorLayout();
    try {
      if (
        window.kbSelectedAttrIds &&
        typeof window.kbSelectedAttrIds.clear === "function"
      ) {
        window.kbSelectedAttrIds.clear();
      }
      window.kbLastAttrAnchorId = "";
      updateAttrSelectionStyles();
      ensureAttrButtonsState();
    } catch {}

      if (attrForm && attrFormBody) {
        attrFormBody.style.display = "";
        attrFormBody.classList.remove("collapsed");
        attrFormBody.classList.add("inline-editing");
        attrForm.classList.add("value-only-editing");
        anchorRow.insertAdjacentElement("afterend", attrFormBody);
      }

      currentAttrEditingRow = anchorRow;

      try {
        resetAttrForm();
        currentAttrEditingRow = anchorRow;
        if (attrForm) attrForm.classList.add("value-only-editing");
      } catch {}

    const propertyId = item.property || "";
    const propertyLabel = item.property_label_zh || propertyId;
    const dtype = pickUiDatatype(item) || item.datatype || "string";

    if (typeof setSelectedSchemaProp === "function") {
      setSelectedSchemaProp(propertyId, propertyLabel);
    } else {
      window.kbSelectedSchemaPropId = propertyId;
      window.kbSelectedSchemaPropLabel = propertyLabel;
    }

    if (attrId) attrId.value = "";
    if (attrProp) attrProp.value = propertyId;
    if (attrPropLabel) attrPropLabel.value = propertyLabel;
    if (attrType) attrType.value = dtype;
    updateDatatypeUI(
      dtype,
      item?.datavalue?.type || item?.datavalue_type || item?.valuetype || "",
    );
    try {
      attrValue.value = "";
      attrValueUrl.value = "";
      attrValueDate.value = "";
      attrValueAmount.value = "";
      attrValueUnit.value = "";
      attrValueLat.value = "";
      attrValueLon.value = "";
      attrValueMonoText.value = "";
      attrValueMonoLang.value = "";
      if (attrValueQualifier) attrValueQualifier.value = "";
      clearImageUpload();
      clearEntitySearchState();
      if (dtype === 'wikibase-entityid' || dtype === 'wikibase-item') void loadEntitySuggestionsForProperty(propertyId);
      if (attrMsg) attrMsg.textContent = "";
    } catch {}

    const visibleInput =
      document.querySelector(
        '#attrDatatypeGroups .dtype-group[style*="display: flex"] input:not([type="hidden"]), #attrDatatypeGroups .dtype-group[style*="display:flex"] input:not([type="hidden"])',
      ) || attrValue;
    if (visibleInput && typeof visibleInput.focus === "function") {
      setTimeout(() => visibleInput.focus(), 0);
    }
  }

  function fillAttrForm(nodeId, it, valueIndex = -1) {
    if (byId("attrSnaktype")) byId("attrSnaktype").value = it?.snaktype || "value";
    window.kbEditingValueIndex = valueIndex;
    attrId.value = it?.id || "";
    attrProp.value = it?.property || "";
    attrPropLabel.value = it?.property_label_zh || "";
    const currentPropEl = byId("attrCurrentProp");
    if (currentPropEl) {
      const propId = it?.property || "";
      const propLabel = it?.property_label_zh || propId || "";
      currentPropEl.textContent = propId
        ? `当前属性：${propLabel} (${propId})`
        : "";
    }
    if (attrPropSearchInput) {
      attrPropSearchInput.value = it?.property_label_zh || it?.property || "";
    }
    const dtype = pickUiDatatype(it) || it?.datatype || "string";
    attrType.value = dtype;
    updateDatatypeUI(
      dtype,
      it?.datavalue?.type || it?.datavalue_type || it?.valuetype || "",
    );

    if (attrValueQualifier && attrValueQualifier.parentElement) {
      attrValueQualifier.parentElement.style.display = "none";
    }

    let val = it?.value;
    if (
      (val === null || val === undefined) &&
      it?.datavalue?.value !== undefined
    ) {
      val = it.datavalue.value;
    }
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
        try {
          val = JSON.parse(trimmed);
        } catch {
          // keep raw string if parse fails
        }
      }
    }
    if (valueIndex >= 0 && Array.isArray(val)) {
      val = val[valueIndex];
    }

    // Extract qualifier
    let qualifier = "";
    if (val && typeof val === "object" && "qualifier" in val) {
      qualifier = val.qualifier || "";
    }
    attrValueQualifier.value = qualifier;
    if (btnAttrQualifierToggle) {
      btnAttrQualifierToggle.classList.toggle("active", !!qualifier);
    }

    // map value back to simple inputs
    try {
      attrValue.value = "";
      attrValueUrl.value = "";
      attrValueDate.value = "";
      attrValueAmount.value = "";
      attrValueUnit.value = "";
      attrValueLat.value = "";
      attrValueLon.value = "";
      attrValueMonoText.value = "";
      attrValueMonoLang.value = "";
      clearImageUpload();
      clearEntitySearchState();

      if (dtype === "time") {
        const d = extractDateString(val, true);
        attrValueDate.value = d;
      } else if (dtype === "wikibase-entityid") {
        // value expected as { "entity-type": "item", "id": "Q...", "numeric-id": 123 }
        try {
          const v = val || {};
          const entityId =
            extractEntityIdFromAttrValue(v) ||
            parseEntityIdFromInput(typeof v === "string" ? v : "") ||
            "";
          const numericRaw =
            v?.["numeric-id"] ??
            v?.numeric_id ??
            v?.numericId ??
            v?.value?.["numeric-id"] ??
            v?.value?.numeric_id ??
            v?.value?.numericId ??
            "";
          attrValueEntityType.value =
            v?.["entity-type"] ||
            v?.entity_type ||
            v?.entityType ||
            v?.value?.["entity-type"] ||
            v?.value?.entity_type ||
            v?.value?.entityType ||
            inferEntityTypeFromId(entityId);
          attrValueEntityId.value = entityId;
          attrValueEntityNumericId.value =
            numericRaw !== null && numericRaw !== undefined
              ? String(numericRaw)
              : "";
          const entityLabel =
            v?.entity_label_zh ||
            v?.entity_label ||
            v?.label_zh ||
            v?.label ||
            v?.name ||
            v?.value?.entity_label_zh ||
            v?.value?.entity_label ||
            v?.value?.label_zh ||
            v?.value?.label ||
            v?.value?.name ||
            "";
          if (attrEntitySearchInput) {
            attrEntitySearchInput.value = entityLabel || entityId || "";
          }
          updateEntitySelectionPreview(entityLabel, entityId);
          if (attrEntitySearchStatus) {
            attrEntitySearchStatus.textContent = entityId
              ? `当前值：${entityLabel || entityId}`
              : "";
          }
          renderEntitySearchResults([]);
        } catch {
          attrValueEntityType.value = "";
          attrValueEntityId.value = "";
          attrValueEntityNumericId.value = "";
          updateEntitySelectionPreview("", "");
        }
      } else if (dtype === "quantity") {
        attrValueAmount.value = val?.amount ?? "";
        attrValueUnit.value = val?.unit ?? "";
      } else if (dtype === "globecoordinate") {
        attrValueLat.value = val?.latitude ?? "";
        attrValueLon.value = val?.longitude ?? "";
      } else if (dtype === "url") {
        attrValueUrl.value = typeof val === "string" ? val : "";
      } else if (dtype === "monolingualtext") {
        attrValueMonoText.value = val?.text ?? val?.value ?? "";
        attrValueMonoLang.value =
          val?.language ?? val?.lang ?? val?.languageCode ?? "";
      } else if (dtype === "commonsMedia") {
        // Handle image value - could be URL or data URL
        const imageUrl = typeof val === "string" ? val : "";
        if (imageUrl && attrValueImageUrl) {
          attrValueImageUrl.value = imageUrl;
          if (attrImagePreviewImg) attrImagePreviewImg.src = imageUrl;
          if (attrImagePreview) attrImagePreview.style.display = "block";
          if (attrImageFileName) {
            // Extract filename from URL if possible
            try {
              const urlObj = new URL(imageUrl);
              const filename = urlObj.pathname.split("/").pop() || "已上传图片";
              attrImageFileName.textContent = filename;
              if (attrImageStateText)
                attrImageStateText.textContent = `已选择: ${filename}`;
            } catch {
              const displayName = imageUrl.startsWith("data:")
                ? "已上传图片"
                : imageUrl;
              attrImageFileName.textContent = displayName;
              if (attrImageStateText)
                attrImageStateText.textContent = `已选择: ${displayName}`;
            }
          }
        } else {
          clearImageUpload();
        }
      } else {
        // string or fallback
        attrValue.value =
          typeof val === "string"
            ? val
            : val != null
              ? JSON.stringify(val)
              : "";
      }
    } catch {
      try {
        attrValue.value = "";
        attrValueUrl.value = "";
        attrValueDate.value = "";
        attrValueAmount.value = "";
        attrValueUnit.value = "";
        attrValueLat.value = "";
        attrValueLon.value = "";
        attrValueMonoText.value = "";
        attrValueMonoLang.value = "";
        clearImageUpload();
      } catch {}
    }
    // Reflect selection banner and set global selected prop for editing value only
    try {
      setSelectedSchemaProp(
        it?.property || "",
        it?.property_label_zh || it?.property || "",
      );
      // Also set the hidden input values so form submission works
      if (attrProp) attrProp.value = it?.property || "";
      if (attrPropLabel)
        attrPropLabel.value = it?.property_label_zh || it?.property || "";
    } catch {}
  }

  async function deleteAttr(edgeId) {
    if (!window.canEditCurrentKnowledge?.()) return;
    // Backend expects path parameter /api/kb/attributes/<edge_id>
    try {
      const resp = await fetch(
        `/api/kb/attributes/${encodeURIComponent(edgeId)}`,
        { method: "DELETE" },
      );
      if (!resp.ok) throw new Error("HTTP " + resp.status);
    } catch (e) {
      console.error(e);
      alert("删除失败: " + (e.message || e));
    }
  }

  const customName = byId("attrCustomName");
  const customValueType = byId("attrCustomValueType");
  function selectCustomProperty() {
    if (!customName?.value.trim()) return;
    window.kbSelectedSchemaPropId = "";
    window.kbSelectedSchemaPropLabel = "";
    attrProp.value = "";
    attrPropLabel.value = "";
    activeTailOntology = null;
    attrType.value = customValueType.value;
    updateDatatypeUI(customValueType.value);
  }
  customName?.addEventListener("input", selectCustomProperty);
  customValueType?.addEventListener("change", selectCustomProperty);
  attrForm.addEventListener("reset", () => { if (customName) customName.value = ""; });
  attrForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    attrMsg.textContent = "";
    const nodeId = (fId.value || "").trim();
    if (!nodeId) {
      attrMsg.textContent = "请先选择左侧节点";
      return;
    }
    // Allow editing existing attribute without re-selecting from right panel
    let prop = (window.kbSelectedSchemaPropId || "").trim();
    let plabel = (window.kbSelectedSchemaPropLabel || "").trim();

    // If editing existing attribute (attrId has value), use hidden fields if global selection is empty
    const currentAttrId = (attrId.value || "").trim();
    const originalItem = (window.kbAttrItems || []).find((item) => item.id === currentAttrId);
    const originalValue = Array.isArray(originalItem?.value)
      ? originalItem.value[window.kbEditingValueIndex >= 0 ? window.kbEditingValueIndex : 0]
      : originalItem?.value;
    const originalObject = originalValue && typeof originalValue === "object" ? originalValue : {};
    const snaktype = byId("attrSnaktype")?.value || "value";
    if (currentAttrId && !prop) {
      prop = (attrProp.value || "").trim();
      plabel = (attrPropLabel.value || "").trim();
    }

    if (!prop && customName?.value.trim()) {
      prop = customName.value.trim();
      plabel = prop;
      attrType.value = customValueType.value;
    }
    if (!prop) {
      attrMsg.textContent = "请在上方属性选择器中点击选择一个属性";
      return;
    }
    const canonicalProp = canonicalizePropertyId(prop);
    if (!canonicalProp) {
      attrMsg.textContent = "属性ID无效";
      return;
    }
    const raw = (attrValue.value || "").trim();
    // Determine datatype from selected schema property cache (if available)
    let dtype = (attrType.value || "").trim() || "string";
    let semanticDatatype = window.KbWikidata.normalizeDatatype(originalItem?.datatype || dtype);
    try {
      const clsId = window.kbSelectedClassId;
      const items = clsId ? window.kbSchemaByClassId?.[clsId] || [] : [];
      const found = items.find((it) => it.id === prop);
      if (found) {
        semanticDatatype = window.KbWikidata.normalizeDatatype(found.datatype, found.valuetype);
        const mapped =
          pickUiDatatype(found) || found.datatype || found.datavalue_type;
        if (mapped) dtype = mapped;
      }
    } catch {}
    attrType.value = dtype;
    let value = null;
    if (snaktype !== "value") {
      value = null;
    } else if (dtype === "url") {
      value = (attrValueUrl.value || "").trim();
      if (!value) {
        attrMsg.textContent = "请输入URL";
        return;
      }
    } else if (dtype === "time") {
      const timeText = (attrValueDate.value || "").trim();
      try {
        if (originalObject.time && timeText === extractDateString(originalObject, true)) {
          value = { ...originalObject };
        } else {
          const parsedTime = window.KbWikidata.parseTimeValue(timeText);
          value = { ...parsedTime, ...originalObject, time: parsedTime.time, precision: parsedTime.precision, timezone: parsedTime.timezone };
          if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(timeText) && originalObject.timezone !== undefined) value.timezone = originalObject.timezone;
        }
        delete value.date;
      } catch {
        attrMsg.textContent = timeText
          ? "时间格式无效，请输入有效日期，如 2026-09-07、2026年9月7日 或 2026/9/7 14:30"
          : "请输入时间";
        attrValueDate.focus();
        return;
      }
    } else if (dtype === "quantity") {
      const amtStr = (attrValueAmount.value || "").trim();
      if (!amtStr) {
        attrMsg.textContent = "请输入数值";
        return;
      }
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(amtStr)) {
        attrMsg.textContent = "数值格式错误";
        return;
      }
      value = { ...originalObject, amount: amtStr, unit: (attrValueUnit.value || "").trim() || "1" };
    } else if (dtype === "globecoordinate") {
      const latStr = (attrValueLat.value || "").trim();
      const lonStr = (attrValueLon.value || "").trim();
      if (!latStr || !lonStr) {
        attrMsg.textContent = "请输入经纬度";
        return;
      }
      const lat = Number(latStr);
      const lon = Number(lonStr);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        attrMsg.textContent = "经纬度格式错误";
        return;
      }
      value = { altitude: null, precision: null, globe: "http://www.wikidata.org/entity/Q2", ...originalObject, latitude: lat, longitude: lon };
    } else if (dtype === "wikibase-entityid") {
      let entityType = (attrValueEntityType.value || "").trim();
      let entityId = (attrValueEntityId.value || "").trim();
      let numericIdStr = (attrValueEntityNumericId.value || "").trim();
      let entityLabel = "";
      if (!entityId) {
        const directEntityId = parseEntityIdFromInput(
          attrEntitySearchInput?.value || "",
        );
        if (directEntityId) {
          const normalized = normalizeEntitySearchItem(directEntityId);
          if (normalized) {
            entityId = normalized.id;
            entityType = normalized.entity_type || entityType;
            numericIdStr = normalized.numeric_id || numericIdStr;
            entityLabel = normalized.label || "";
            if (attrValueEntityType) attrValueEntityType.value = entityType;
            if (attrValueEntityId) attrValueEntityId.value = entityId;
            if (attrValueEntityNumericId)
              attrValueEntityNumericId.value = numericIdStr;
          }
        }
      }
      if (!entityId) {
        const name = (attrEntitySearchInput?.value || "").trim();
        if (name) {
          if (semanticDatatype !== "wikibase-item") {
            attrMsg.textContent = "请输入该类型的实体ID，如 P31、L1、L1-F1 或 L1-S1";
            return;
          }
          try {
            const resolveUrl = new URL("/api/kb/entity/resolve", window.location.origin);
            const scopedUrl = typeof window.appendCurrentDbParam === "function" ? window.appendCurrentDbParam(resolveUrl) : resolveUrl;
            const resolveResp = await fetch(String(scopedUrl instanceof URL ? scopedUrl : resolveUrl), {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ property: canonicalProp, name }),
            });
            const resolved = await resolveResp.json().catch(() => ({}));
            if (!resolveResp.ok) throw new Error(resolved.error || "自动创建尾实体失败");
            entityId = String(resolved.id || "");
            entityType = "item";
            numericIdStr = (entityId.match(/(\d+)/)?.[1] || "");
            entityLabel = resolved.label || name;
            if (attrValueEntityType) attrValueEntityType.value = entityType;
            if (attrValueEntityId) attrValueEntityId.value = entityId;
            if (attrValueEntityNumericId) attrValueEntityNumericId.value = numericIdStr;
          } catch (error) {
            attrMsg.textContent = error?.message || "自动创建尾实体失败";
            return;
          }
        }
      }
      if (!entityLabel && attrEntitySearchInput) {
        const rawText = (attrEntitySearchInput.value || "").trim();
        const directId = parseEntityIdFromInput(rawText);
        if (directId && rawText !== directId) {
          entityLabel = rawText;
        }
      }
      if (!entityLabel) {
        const found = attrEntitySearchItems.find(
          (it) => (it?.id || "") === entityId,
        );
        entityLabel = found?.label || "";
      }
      if (!entityId) {
        attrMsg.textContent = "请填写实体ID";
        return;
      }
      value = {
        ...originalObject,
        "entity-type": semanticDatatype.replace(/^wikibase-/, ""),
        id: entityId,
      };
      delete value["numeric-id"];
      if (/^[QPL]\d+$/.test(entityId) && /^\d+$/.test(numericIdStr)) value["numeric-id"] = Number(numericIdStr);
      if (entityLabel) {
        value.entity_label_zh = entityLabel;
        value.label = entityLabel;
      }
    } else if (dtype === "monolingualtext") {
      const text = (attrValueMonoText.value || "").trim();
      const lang = (attrValueMonoLang.value || "").trim();
      if (!text || !lang) {
        attrMsg.textContent = "请输入文本和语言代码";
        return;
      }
      value = { text, language: lang };
    } else if (dtype === "commonsMedia") {
      // Handle image upload
      const imageUrl = (attrValueImageUrl.value || "").trim();
      if (!imageUrl) {
        attrMsg.textContent = "请选择图片文件";
        return;
      }
      value = imageUrl;
    } else {
      // fallback treat as string
      if (!raw) {
        attrMsg.textContent = "请输入属性值";
        return;
      }
      value = raw;
    }

    // Attach qualifier if present and value is an object
    const qualifier = (attrValueQualifier.value || "").trim();
    if (qualifier) {
      if (value && typeof value === "object") {
        value.qualifier = qualifier;
      }
    }

    const body = {
      id: (attrId.value || "").trim() || undefined,
      node_id: nodeId,
      property: canonicalProp,
      property_label_zh: plabel || undefined,
      datatype: semanticDatatype,
      snaktype,
      rank: originalItem?.rank || "normal",
      qualifiers: originalItem?.qualifiers || {},
      references: originalItem?.references || [],
      value,
    };

    // Handle array update if editing a specific index
    if (
      body.id &&
      typeof window.kbEditingValueIndex === "number" &&
      window.kbEditingValueIndex >= 0
    ) {
      const originalItem = Array.isArray(window.kbAttrItems)
        ? window.kbAttrItems.find((it) => it.id === body.id)
        : null;
      if (originalItem && Array.isArray(originalItem.value)) {
        const newArray = [...originalItem.value];
        if (window.kbEditingValueIndex < newArray.length) {
          newArray[window.kbEditingValueIndex] = value;
          body.value = newArray;
        }
      }
    }

    attrMsg.textContent = "保存中…";
    try {
      const saveUrl = new URL(
        "/api/kb/attributes/save",
        window.location.origin,
      );
      if (typeof window.appendCurrentDbParam === "function") {
        const scopedUrl = window.appendCurrentDbParam(saveUrl);
        if (scopedUrl instanceof URL) {
          saveUrl.search = scopedUrl.search;
        }
      }
      const resp = await fetch(saveUrl.toString(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!resp.ok) {
        let detail = "";
        try {
          const j = await resp.json();
          detail = j?.detail || j?.error || "";
        } catch {}
        throw new Error("HTTP " + resp.status + (detail ? ": " + detail : ""));
      }
      await resp.json();
      attrMsg.textContent = "已保存";
      await loadAttributes(nodeId, { force: true });
      // 保存图像属性后同步更新关系图节点
      syncCyNodeImage(nodeId);

      // 自动将属性绑定到当前节点的类型（如果类型已设置且属性不在模型中）
      try {
        const clsId = window.kbSelectedClassId;
        if (clsId && canonicalProp) {
          const existing = Array.isArray(window.kbSchemaByClassId?.[clsId])
            ? window.kbSchemaByClassId[clsId]
            : [];
          const alreadyBound = existing.some((it) => it.id === canonicalProp);
          if (!alreadyBound && typeof window.addClassSchema === "function") {
            await window.addClassSchema(clsId, canonicalProp);
            // 更新本地缓存并刷新属性选择器
            if (!window.kbSchemaByClassId)
              window.kbSchemaByClassId = Object.create(null);
            if (!Array.isArray(window.kbSchemaByClassId[clsId])) {
              window.kbSchemaByClassId[clsId] = [];
            }
            window.kbSchemaByClassId[clsId].push({
              id: canonicalProp,
              name: plabel || canonicalProp,
              label: plabel || canonicalProp,
              datatype: dtype,
            });
            if (typeof window.loadAttrPropPicker === "function") {
              const fTypeEl = document.getElementById("fType");
              const typeVal = (fTypeEl?.value || "").trim();
              if (typeVal) await window.loadAttrPropPicker(typeVal);
            }
            attrMsg.textContent = "已保存并绑定到类型";
          }
        }
      } catch (bindErr) {
        console.warn("auto-bind property to class failed", bindErr);
      }

      // 保存后清除id和表单内容，便于连续录入
      attrId.value = "";
      attrProp.value = "";
      attrPropLabel.value = "";
      attrType.value = "string";
      attrValue.value = "";
      try {
        attrValueUrl.value = "";
        attrValueDate.value = "";
        attrValueAmount.value = "";
        attrValueUnit.value = "";
        attrValueLat.value = "";
        attrValueLon.value = "";
        attrValueMonoText.value = "";
        attrValueMonoLang.value = "";
      } catch {}
      clearEntitySearchState();
      updateDatatypeUI("string");
    } catch (e) {
      console.error(e);
      attrMsg.textContent = "保存失败";
    }
  });

  btnAttrReset.addEventListener("click", resetAttrForm);
  if (btnAttrEditSelected)
    btnAttrEditSelected.addEventListener("click", async () => {
      if (window.kbSelectedAttrIds.size !== 1) return;
      const id = Array.from(window.kbSelectedAttrIds)[0];
      const nodeIdRaw = (fId.value || "").trim();
      if (!nodeIdRaw) return;
      // 自动加 entity/ 前缀（如果没有）
      const nodeId = nodeIdRaw.startsWith("entity/")
        ? nodeIdRaw
        : "entity/" + nodeIdRaw;
      try {
        const url = new URL("/api/kb/node/attributes", window.location.origin);
        if (typeof window.appendCurrentDbParam === "function") {
          const scopedUrl = window.appendCurrentDbParam(url);
          if (scopedUrl instanceof URL) {
            url.search = scopedUrl.search;
          }
        }
        url.searchParams.set("id", nodeId);
        const resp = await fetch(url.toString());
        const data = await resp.json();
        const arr = Array.isArray(data.items) ? data.items : [];
        const found = arr.find((x) => x.id === id);
        if (found) fillAttrForm(nodeId, found);
      } catch {}
    });
  if (btnAttrDeleteSelected)
    btnAttrDeleteSelected.addEventListener("click", async () => {
      if (!window.kbSelectedAttrIds.size) return;
      if (
        !confirm(`确定删除选中的 ${window.kbSelectedAttrIds.size} 个属性值？`)
      )
        return;
      const nodeId = (fId.value || "").trim();

      const deletions = new Map();
      for (const uniqueId of Array.from(window.kbSelectedAttrIds)) {
        const parts = uniqueId.split("::");
        const id = parts[0];
        const index = parts.length > 1 ? parseInt(parts[1], 10) : -1;
        if (!deletions.has(id)) deletions.set(id, new Set());
        if (index >= 0) deletions.get(id).add(index);
      }

      for (const [id, indices] of deletions.entries()) {
        try {
          const originalItem = Array.isArray(window.kbAttrItems)
            ? window.kbAttrItems.find((it) => it.id === id)
            : null;
          if (originalItem && Array.isArray(originalItem.value)) {
            const newArray = originalItem.value.filter(
              (_, idx) => !indices.has(idx),
            );
            if (newArray.length === 0) {
              await deleteAttr(id);
            } else {
              const body = {
                id: id,
                node_id: nodeId,
                property: originalItem.property,
                datatype: originalItem.datatype,
                value: newArray,
              };
              const saveUrl = new URL(
                "/api/kb/attributes/save",
                window.location.origin,
              );
              if (typeof window.appendCurrentDbParam === "function") {
                const scopedUrl = window.appendCurrentDbParam(saveUrl);
                if (scopedUrl instanceof URL) {
                  saveUrl.search = scopedUrl.search;
                }
              }
              await fetch(saveUrl.toString(), {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
              });
            }
          } else {
            await deleteAttr(id);
          }
        } catch (e) {
          console.error(e);
        }
      }
      window.kbSelectedAttrIds.clear();
      await loadAttributes(nodeId, { force: true });
      syncCyNodeImage(nodeId);
    });

  window.mapDatatypeToUi = mapDatatypeToUi;
  window.pickUiDatatype = pickUiDatatype;
  window.canonicalizePropertyId = canonicalizePropertyId;
  window.propertyIdToApiPath = propertyIdToApiPath;
  window.samePropertyId = samePropertyId;
  window.renderAttrList = renderAttrList;
  window.syncDetailAttrList = syncDetailAttrList;
  window.resetAttrForm = resetAttrForm;
  window.updateDatatypeUI = updateDatatypeUI;
  window.clearEntitySearchState = clearEntitySearchState;
  window.loadAttributes = loadAttributes;
  window.updateAttrSelectionStyles = updateAttrSelectionStyles;
  window.ensureAttrButtonsState = ensureAttrButtonsState;
  window.fillAttrForm = fillAttrForm;
  window.kbHighlightRelationAttrByEdgeId = highlightRelationAttrByEdgeId;
  window.kbOpenRelationAttrEditorByEdgeId = openRelationAttrEditorByEdgeId;
  window.deleteAttr = deleteAttr;
  window.syncCyNodeImage = syncCyNodeImage;
  window.addEventListener("kb:url-param-changed", (event) => {
    const detail = event && event.detail ? event.detail : {};
    if ((detail.key || "") === "db") {
      try {
        resetAttrForm();
      } catch (e) {}
    }
  });
  window.addEventListener("popstate", () => {
    try {
      resetAttrForm();
    } catch (e) {}
  });
})();
