// public/assets/scripts/relation-insights.js
(function() {
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined)
      node.textContent = text;
    return node;
  };
  const label = (node) => node.name || node.label_zh || node.label || node.id || "未命名实体";
  let stopGallery = () => {};
  window.renderKnowledgeRelations = function(insights, center, fallback) {
    const section = document.getElementById("detailIncomingRelations");
    const host = document.getElementById("detailIncomingRelationGroups");
    if (!section || !host || !insights)
      return false;
    stopGallery();
    host.replaceChildren();
    section.hidden = false;
    const title = document.getElementById("detailRelationHeading");
    const status = document.getElementById("detailIncomingRelationStatus");
    const count = document.getElementById("detailIncomingRelationCount");
    if (title)
      title.textContent = "相关推荐";
    if (status)
      status.textContent = "";
    const recommendations = insights.recommendations || [];
    if (count)
      count.textContent = `${recommendations.length} 个潜在关联实体`;
    host.classList.add("relation-gallery");
    if (!recommendations.length) {
      host.append(element("p", "relation-empty", "暂未发现足够明确的关联线索。"));
      return true;
    }
    const open = (node) => {
      const id = String(node.id || node._id || "").replace(/^entity\//, "");
      if (!id)
        return;
      if (window.kbGraphDetails?.isActive()) {
        window.kbGraphDetails.open(id);
        return;
      }
      const mode = window.kbViewMode === "knowledge_detail" ? "knowledge_detail" : "detail";
      if (typeof window.setViewMode === "function")
        window.setViewMode(mode, { targetNodeId: id, focusDetailOnly: mode === "knowledge_detail", detailCrumbLabel: label(node) });
      else if (typeof fallback === "function")
        fallback(id);
    };
    const nodeButton = (node, className, text = label(node)) => {
      const button = element("button", className, text);
      button.type = "button";
      button.title = `查看 ${label(node)}`;
      button.addEventListener("click", () => open(node));
      return button;
    };
    const grid = element("div", "relation-recommendation-list");
    grid.setAttribute("role", "list");
    const cards = recommendations.map((item) => {
      const card = element("article", "relation-card relation-recommendation");
      card.setAttribute("role", "listitem");
      const heading = element("div", "relation-card-heading");
      heading.append(nodeButton(item.node, "relation-entity-link"), element("span", "relation-entity-type", item.node.typeLabel || item.node.ontology?.name || "实体"));
      heading.append(element("span", "relation-recommendation-label", item.evidenceLabel));
      const media = nodeButton(item.node, "relation-gallery-media", "");
      let candidate = item.node.thumbnail || item.node.image || item.node.image_url || item.node.images?.[0] || "";
      if (typeof candidate === "object")
        candidate = candidate.url || candidate.src || "";
      let imageUrl = "";
      try {
        const url = new URL(candidate, location.origin);
        if (candidate && ["http:", "https:"].includes(url.protocol))
          imageUrl = url.href;
      } catch {}
      const placeholder = element("span", "relation-gallery-placeholder", label(item.node));
      if (imageUrl) {
        const image = document.createElement("img");
        image.src = imageUrl;
        image.alt = label(item.node);
        image.loading = "lazy";
        image.addEventListener("error", () => image.replaceWith(placeholder), { once: true });
        media.append(image);
      } else
        media.append(placeholder);
      card.append(media, heading);
      if (item.node.description)
        card.append(element("p", "relation-card-description", item.node.description));
      const reasons = element("ul", "relation-recommendation-reasons");
      for (const reason of item.reasons || [])
        reasons.append(element("li", "", reason));
      const details = element("details", "relation-recommendation-evidence");
      details.append(element("summary", "", "为什么推荐"));
      if (reasons.children.length)
        details.append(reasons);
      for (const path of item.paths || []) {
        const chain = element("div", "relation-path");
        path.nodes.forEach((node, index) => {
          if (index) {
            const step = path.steps[index - 1];
            chain.append(element("span", "relation-path-edge", step.direction === "outgoing" ? `— ${step.propertyName} →` : `← ${step.propertyName} —`));
          }
          chain.append(index === 0 ? element("span", "relation-path-center", label(node)) : nodeButton(node, "relation-path-node"));
        });
        details.append(chain);
      }
      if (item.pathCount > (item.paths || []).length)
        details.append(element("small", "relation-hint", `展示其中 ${item.paths.length} 条依据`));
      card.append(details, nodeButton(item.node, "relation-more", "查看实体"));
      return card;
    });
    const selections = new Map;
    let selected = "", selectedRelation = "", playing = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    let hovering = false, focused = false, frame = 0, last = 0, direction = 1;
    const tabs = element("div", "relation-gallery-tabs");
    tabs.setAttribute("aria-label", "推荐分类");
    const typeOf = (item) => item.node.typeLabel || item.node.ontology?.name || "实体";
    const controls = element("div", "relation-gallery-controls");
    const previous = element("button", "relation-gallery-arrow", "‹");
    const next = element("button", "relation-gallery-arrow", "›");
    const toggle = element("button", "relation-gallery-play");
    previous.type = next.type = toggle.type = "button";
    previous.setAttribute("aria-label", "向左滚动");
    next.setAttribute("aria-label", "向右滚动");
    const galleryStatus = element("span", "relation-gallery-status");
    const syncToggle = () => {
      toggle.textContent = playing ? "暂停自动滚动" : "播放自动滚动";
      toggle.setAttribute("aria-pressed", String(playing));
    };
    toggle.onclick = () => {
      playing = !playing;
      syncToggle();
    };
    const move = (amount) => {
      playing = false;
      syncToggle();
      grid.scrollBy({ left: amount, behavior: "smooth" });
    };
    previous.onclick = () => move(-grid.clientWidth * 0.7);
    next.onclick = () => move(grid.clientWidth * 0.7);
    const facets = new Map;
    const valuesByItem = recommendations.map((item) => {
      const values = new Map;
      for (const attribute of item.attributes || []) {
        if (attribute.snaktype && attribute.snaktype !== "value")
          continue;
        const key = attribute.property;
        if (!key)
          continue;
        if (!facets.has(key))
          facets.set(key, { name: attribute.property_label_zh || key, choices: new Map });
        const facet = facets.get(key);
        for (const value of Array.isArray(attribute.value) ? attribute.value : [attribute.value]) {
          if (value == null)
            continue;
          let text, identity;
          if (typeof value === "object") {
            text = value.entity_label_zh || value.label_zh || value.label || value.name || value.text || value.time || value.amount || value.id;
            identity = value.id || text;
          } else
            text = identity = String(value);
          if (!text || !identity)
            continue;
          identity = String(identity);
          text = String(text);
          if (!values.has(key))
            values.set(key, new Set);
          values.get(key).add(identity);
          facet.choices.set(identity, text);
        }
      }
      return values;
    });
    const matches = (index, except) => [...selections].every(([key, value]) => key === except || valuesByItem[index].get(key)?.has(value));
    function draw() {
      cards.forEach((card, i) => {
        card.hidden = !matches(i);
      });
      grid.scrollLeft = 0;
      direction = 1;
      galleryStatus.textContent = String(cards.filter((card) => !card.hidden).length) + " 条";
      updateFilters();
    }
    const filterUpdates = [];
    const matchesType = (item) => !selected || typeOf(item) === selected;
    const matchesRelation = (item) => !selectedRelation || (item.relations || []).some((relation) => String(relation.propertyId || relation.propertyName) === selectedRelation);
    function dropdown(title2, choices, getValue, setValue, countFor) {
      const menu = element("details", "relation-filter");
      const summary = element("summary", "relation-filter-trigger");
      const panel = element("div", "relation-filter-panel");
      const rows = [];
      for (const [value, name] of [["", "全部"], ...choices]) {
        const button = element("button", "relation-filter-option");
        button.type = "button";
        const total = element("small", "");
        button.append(element("span", "", name), total);
        button.onclick = () => {
          setValue(value);
          menu.open = false;
          draw();
        };
        panel.append(button);
        rows.push({ value, name, button, total });
      }
      filterUpdates.push(() => {
        const current = getValue();
        summary.textContent = choices.find(([value]) => value === current)?.[1] || title2;
        menu.classList.toggle("is-selected", Boolean(current));
        rows.forEach((row) => {
          const amount = countFor(row.value);
          row.total.textContent = String(amount);
          row.button.disabled = amount === 0 && row.value !== "";
          row.button.setAttribute("aria-pressed", String(current === row.value));
        });
      });
      menu.addEventListener("toggle", () => {
        if (menu.open)
          tabs.querySelectorAll("details").forEach((other) => {
            if (other !== menu)
              other.open = false;
          });
      });
      menu.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          menu.open = false;
          summary.focus();
        }
      });
      menu.append(summary, panel);
      tabs.append(menu);
    }
    function updateFilters() {
      filterUpdates.forEach((update) => update());
    }
    const topFacets = [...facets].filter(([, facet]) => facet.choices.size > 0).sort((a, b) => b[1].choices.size - a[1].choices.size || String(a[1].name).localeCompare(String(b[1].name), "zh-CN")).slice(0, 5);
    for (const [key, facet] of topFacets) {
      dropdown(facet.name, [...facet.choices].sort((a, b) => a[1].localeCompare(b[1])), () => selections.get(key) || "", (value) => {
        if (value)
          selections.set(key, value);
        else
          selections.delete(key);
      }, (value) => recommendations.filter((_, index) => matches(index, key) && (!value || valuesByItem[index].get(key)?.has(value))).length);
    }
    const reset = element("button", "relation-gallery-reset", "查看所有 " + recommendations.length);
    reset.type = "button";
    reset.onclick = () => {
      selections.clear();
      draw();
    };
    tabs.append(reset);
    grid.tabIndex = 0;
    grid.setAttribute("aria-label", "相关推荐，可水平滚动");
    grid.addEventListener("mouseenter", () => {
      hovering = true;
    });
    grid.addEventListener("mouseleave", () => {
      hovering = false;
    });
    grid.addEventListener("focusin", () => {
      focused = true;
    });
    grid.addEventListener("focusout", (event) => {
      focused = grid.contains(event.relatedTarget);
    });
    grid.addEventListener("touchstart", () => {
      playing = false;
      syncToggle();
    }, { passive: true });
    cards.forEach((card) => grid.append(card));
    controls.append(previous, toggle, galleryStatus, next);
    host.append(tabs, controls, grid);
    syncToggle();
    draw();
    function animate(time) {
      if (!grid.isConnected)
        return;
      const delta = Math.min(time - (last || time), 50);
      last = time;
      const max = grid.scrollWidth - grid.clientWidth;
      if (playing && !hovering && !focused && !tabs.querySelector("details[open]") && !document.hidden && max > 1 && grid.getBoundingClientRect().bottom > 0 && grid.getBoundingClientRect().top < innerHeight) {
        grid.scrollLeft += direction * delta * 0.035;
        if (grid.scrollLeft >= max - 1)
          direction = -1;
        else if (grid.scrollLeft <= 0)
          direction = 1;
      }
      frame = requestAnimationFrame(animate);
    }
    frame = requestAnimationFrame(animate);
    stopGallery = () => cancelAnimationFrame(frame);
    if (insights.truncated)
      host.append(element("p", "relation-limit-note", "当前推荐基于已分析的部分关联数据。"));
    return true;
  };
})();
