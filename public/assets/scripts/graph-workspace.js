// Controls for the shared Cytoscape instance. Keep view state separate from entity data.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const panel = $('cywrap');
  const inspector = $('gwInspector');
  const pop = $('gwPopover');
  const content = $('gwContent');
  const search = $('gwSearch');
  const results = $('gwResults');
  const btn = name => $('cy_btn' + name);
  const paths = {
    graph: 'M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0M4 5a2.4 2.4 0 1 0 .01 0M17 2a2.4 2.4 0 1 0 .01 0M5 17a2.4 2.4 0 1 0 .01 0M20 15a2.4 2.4 0 1 0 .01 0M6 9l2.4 1.5M14 8.5l2-2.5M6.5 17.5 9.3 15M15.4 14l2.6 2',
    layout: 'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4m-6 4v-4h12v4',
    down: 'm6 9 6 6 6-6', refresh: 'M21 4v6h-6M3 20v-6h6M21 10a9.2 9.2 0 0 0-16-4M3 14a9.2 9.2 0 0 0 16 4',
    filter: 'M3 5h18l-7 8v6l-4 2v-8z',
    style: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M13 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
    export: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5', save: 'M4 3h13l4 4v14H3V3zM7 3v6h9V3M7 21v-7h10v7',
    search: 'M3 10a7 7 0 1 0 14 0 7 7 0 1 0-14 0m12 5 6 6',
    pointer: 'M4 3l17 8-8 2-3 8Z', box: 'M3 7V3h4m4 0h2m4 0h4v4m0 4v2m0 4v4h-4m-4 0h-2m-4 0H3v-4m0-4v-2',
    path: 'M7.5 5a2.5 2.5 0 1 1 0 -.01M21.5 19a2.5 2.5 0 1 1 0 -.01M7.5 5h6a3.5 3.5 0 1 1 0 7H8a3.5 3.5 0 1 0 0 7h8.5',
    note: 'M3 4h18v12H9l-6 5zM8 9h8m-8 3h4',
    focus: 'M3 8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3m0 8v3a2 2 0 0 1-2 2h-3m-8 0H5a2 2 0 0 1-2-2v-3M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
    locate: 'M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0M12 1v5m0 12v5M1 12h5m12 0h5M10 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
    edit: 'M13 5H4v15h15v-9M19 2l3 3-10 10-4 1 1-4z',
    help: 'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0M9 9a3 3 0 1 1 4 3q-1 .5-1 2m0 3v.1',
    panel: 'M3 4h18v16H3zM15 4v16', layers: 'm2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
    minus: 'M5 12h14', plus: 'M5 12h14m-7-7v14',
    fit: 'M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5M8 8h8v8H8z',
    expand: 'M14 3h7v7m0-7-7 7M3 14v7h7m-7 0 7-7',
    close: 'M6 6l12 12M6 18 18 6', trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
    right: 'M3 12h18m-6-6 6 6-6 6', left: 'M21 12H3m6-6-6 6 6 6',
    person: 'M7.5 8a4.5 4.5 0 1 0 9 0 4.5 4.5 0 1 0-9 0M4 21v-1a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v1',
    globe: 'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20',
    office: 'M3 21h18M5 21V3h10v18m0-12h4v12M8 7h.5M11.5 7h.5M8 11h.5m3 0h.5M8 15h.5m3 0h.5',
    school: 'M2 9l10-5 10 5-10 5zM6 11v6q6 4 12 0v-6m4-2v7',
    place: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0M9 10a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
    cube: 'M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10',
    book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14'
  };
  const svg = (key, color = 'currentColor') =>
    `<svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"/></svg>`;
  const el = (tag, text = '', className = '') => {
    const item = document.createElement(tag);
    item.className = className;
    item.textContent = text;
    return item;
  };
  const action = (text, run, cls) => {
    const item = el('button', text, cls);
    item.type = 'button';
    item.onclick = run;
    return item;
  };
  const nameOf = d => String(d.label_zh || d.label || d.name || d.id || '未命名');
  const typeOf = d => String(d.typeLabel || d.ontology?.name || d.type || d.classLabel || '未分类');
  const relation = edge => String(edge.data('label') || edge.data('relation') || edge.data('type') || '关联');
  const icons = [
    [/人物|人类|人员|名人|person|human/i, 'person', '#218d81'],
    [/国家|国别|country/i, 'globe', '#526ce5'],
    [/学校|大学|院校|教育|school|university/i, 'school', '#de8a29'],
    [/地区|地点|地理|城市|位置|place|city/i, 'place', '#268fce'],
    [/组织|机构|部门|公司|企业|organi[zs]ation|company/i, 'office', '#9460d6'],
    [/书|文章|文献|作品|book/i, 'book', '#cf617f']
  ];
  const tones = ['#4876de','#a463d7','#159888','#d07351','#477f99','#ba5791'];
  function category(d) {
    const label = typeOf(d);
    const match = icons.find(([regex]) => regex.test(label));
    let hash = 0;
    for (const c of label) hash = (31 * hash + c.codePointAt(0)) >>> 0;
    const custom = d.color || d.ontology?.color;
    const tone = /^#[0-9a-f]{6}$/i.test(custom) ? custom : (match?.[2] || tones[hash % tones.length]);
    return { tone, icon: match?.[1] || 'cube', label };
  }
  const dot = tone => {
    const item = el('i', '', 'gw-dot');
    item.style.setProperty('--tone', tone);
    return item;
  };
  function styles(palette, config) {
    const image = n => {
      const d = n.data();
      if (d.image) return d.image;
      return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg(category(d).icon, '#fff'));
    };
    const size = n => n.hasClass('gw-owner') ? 69 : 52;
    const iconSize = n => n.data('image') ? '100%' : '54%';
    return [
      { selector: 'node.gw-symbol', style: {
        shape: 'ellipse', width: size, height: size, padding: 0,
        'background-color': n => category(n.data()).tone,
        'background-image': image, 'background-fit': n => n.data('image') ? 'cover' : 'none',
        'background-width': iconSize, 'background-height': iconSize,
        'border-color': palette.nodeBackground, 'border-width': 2,
        'text-valign': 'bottom', 'text-halign': 'center', 'text-margin-y': 8, 'text-margin-x': 0,
        'font-weight': 600, 'font-size': Math.max(14, config.nodeFontSize), 'text-max-width': 126, 'text-background-opacity': .94,
        'text-background-color': palette.canvasColor, 'text-background-padding': 2,
        'text-background-shape': 'roundrectangle', 'min-zoomed-font-size': 6,
        'underlay-color': n => category(n.data()).tone, 'underlay-opacity': .12,
        'underlay-padding': 3, 'underlay-shape': 'ellipse',
      }},
      { selector: 'node.gw-symbol.gw-portrait', style: {
        'font-size': Math.max(18, config.nodeFontSize), 'text-max-width': 126,
      }},
      { selector: 'node.gw-owner.gw-symbol', style: {
        'font-weight': 700, 'font-size': 16,
        'underlay-opacity': .16, 'underlay-padding': 7
      }},
      { selector: 'node:selected, node.gw-hover, node.gw-match, node.gw-preview', style: {
        'underlay-opacity': .23, 'underlay-color': palette.accent, 'underlay-padding': 8,
        'border-color': palette.accent, 'border-width': 3, 'font-weight': 700,
        'min-zoomed-font-size': 0, 'z-index': 900
      }},
      { selector: 'node.gw-annotated', style: {
        label: n => formatGraphNodeLabel(n) + '\n' + n.scratch('_gwNote'),
        'text-wrap': 'wrap', 'text-max-width': 145, 'text-background-opacity': 1,
        'text-background-color': palette.highlightBackground, 'text-background-padding': 4
      }}
    ];
  }

  let cy, mode = 'pointer', popTrigger, frame, toastTimer, animation;
  let highlighted, hideLabels = false, expandedInspector, autoFit = false;
  let filters = { types: new Set(), relations: new Set() };
  const nodeById = id => {
    if (!id || !cy) return null;
    const node = cy.getElementById(stripEntityIdPrefix(id));
    return node.length ? node : cy.getElementById(ensureEntityIdPrefix(id)).first();
  };
  const personal = () => !!window.kbGraphCanvases?.activeId;
  const browsing = () => panel.classList.contains('is-canvas-browse');
  const owner = () => personal() ? null : nodeById(window.kbVisSnapshotOwnerId);
  const visible = () => cy.elements(':visible').not('.eh-preview, .eh-ghost-node, .eh-ghost-edge');
  function error(message) {
    $('gwNotice').textContent = message;
    $('gwNotice').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('gwNotice').hidden = true; }, 3200);
  }
  // Auto layout uses the drawable area, which changes when the inspector opens.
  // Manual positions survive resizes and are always fitted as a single group.
  function resize() {
    if (!cy || window.kbViewMode !== 'vis') return;
    if (personal() || window.kbGraphCanvases?.applying) return;
    const narrow = panel.clientWidth <= 760;
    if (narrow && !inspector.hidden && !inspector.dataset.overlay) showInspector(false);
    if (animation && getCurrentGraphLayoutName() === 'smart') {
      animation.stop();
      animation = null;
    }
    cy.nodes().toggleClass('gw-portrait', cy.width() <= 490);
    if (getCurrentGraphLayoutName() === 'smart' && !cy.scratch('_gwManual') &&
        !filters.types.size && !filters.relations.size) {
      cy.layout(getSelectedGraphLayoutOpts({ animate:false, fit:false })).run();
    }
    fit();
  }
  function fit() { if (cy) frameElements(visible()); }
  function frameElements(all) {
    if (!cy || !cy.width() || !cy.height() || window.kbViewMode !== 'vis') return;
    if (!all?.length) return;
    cy.stop();
    const w = cy.width(), h = cy.height();
    const portrait = w <= 490;
    const side = portrait ? 14 : Math.min(68, w / 9);
    const top = Math.min(portrait ? 112 : 68, h / 4);
    const bottom = Math.min($('gwStatus').hidden ? 68 : 110, h / 4);
    const box = all.boundingBox();
    const level = Math.max(cy.minZoom(), Math.min(1.22,
      (w - 2 * side) / box.w, (h - top - bottom) / box.h));
    cy.viewport({ zoom: level, pan: {
      x: (w - (box.x1 + box.x2) * level) / 2,
      y: (h + top - bottom - (box.y1 + box.y2) * level) / 2
    }});
  }
  function zoom(level) {
    if (!cy) return;
    cy.stop().zoom({ level: Math.min(cy.maxZoom(), Math.max(cy.minZoom(), level)),
      renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } });
  }
  function layout(opts) {
    animation?.stop();
    cy.scratch('_gwManual',false);
    const all = visible();
    if (!all.length) return;
    const animate = all.length < 250 && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const running = all.layout({ ...opts, fit: false, animate, animationDuration: 320 });
    animation = running;
    running.one('layoutstop', () => {
      if (animation !== running) return;
      animation = null;
      fit();
    });
    running.run();
  }
  function setMode(next) {
    mode = next;
    panel.dataset.mode = mode;
    for (const [id, value] of [['Pointer','pointer'],['Select','select'],['Comment','comment']]) {
      btn(id).classList.toggle('active', mode === value);
      btn(id).setAttribute('aria-pressed', String(mode === value));
    }
    if (!cy) return;
    cy.userPanningEnabled(mode !== 'select');
    cy.boxSelectionEnabled(mode === 'select');
    cy.autoungrabify(mode !== 'pointer');
    status();
  }
  function status() {
    const selected = cy.$(':selected').length;
    const count = filters.types.size + filters.relations.size;
    const msg = mode === 'comment' ? '点击节点添加标注' :
      mode === 'select' ? '拖动框选 · 已选 ' + selected + ' 项' :
      highlighted?.type === 'path' ? '最短路径 · ' + highlighted.path.edges().length + ' 条关系' :
      highlighted?.type === 'focus' ? '直接关系 · ' + nameOf(highlighted.node.data()) :
      highlighted ? '高亮 · ' + highlighted.key :
      count ? '已应用 ' + count + ' 项筛选' : selected > 1 ? '已选 ' + selected + ' 项' : '';
    $('gwStatus').hidden = !msg;
    $('gwStatusText').textContent = msg;
    btn('Filter').classList.toggle('active', count > 0);
  }
  function showInspector(open) {
    if (!open) clearPreview();
    if (open && !cy) return;
    inspector.hidden = !open;
    if (open && (!browsing() || panel.clientWidth <= 760)) inspector.dataset.overlay = 'true';
    else delete inspector.dataset.overlay;
    if (open) { updateTrail(); details(); }
  }
  function pick(node, center = false) {
    if (!node?.length || node.removed()) return;
    clearRouteNodeCenterLock();
    if (mode === 'comment') { annotate(node); return; }
    if (mode === 'select') return;
    if (node.hasClass('gw-dim')) clearHighlight();
    cy.batch(() => {
      cy.$(':selected').not(node).unselect();
      node.select();
    });
    if (center) {
      if (cy.zoom() < .7) zoom(1);
      cy.center(node);
    }
    window.kbRouteEnforceSeq = (window.kbRouteEnforceSeq || 0) + 1;
    setTableSelection(node.id(), false, { skipDetailRefresh: true, skipGraphFocus: true });
    enterEditById(node.id(), { skipGraphFocus: true, preserveGraphRoute: true });
    window.kbSelectedNodeId = node.id();
    if (typeof persistLastKnowledgeNodeId === 'function') persistLastKnowledgeNodeId(node.id());
    if (!browsing()) {
      showInspector(false);
      window.kbGraphDetails?.open(node.id());
    } else if (inspector.hidden && panel.clientWidth > 760 && expandedInspector !== false && !document.body.classList.contains('gw-editing')) showInspector(true);
    refresh();
  }
  let exportUrl;
  function close() {
    if (exportUrl) {
      URL.revokeObjectURL(exportUrl);
      exportUrl = null;
    }
    content.replaceChildren();
    pop.hidden = true;
    popTrigger?.setAttribute('aria-expanded', 'false');
    popTrigger = null;
  }
  function open(kind, title, trigger) {
    const toggle = !pop.hidden && pop.dataset.kind === kind && kind !== 'note';
    close();
    if (toggle) return false;
    popTrigger = trigger;
    trigger.setAttribute('aria-expanded','true');
    pop.dataset.kind = kind;
    pop.querySelector('strong').textContent = title;
    pop.hidden = false;
    pop.scrollTop = 0;
    return true;
  }
  function annotate(node) {
    open('note', '节点标注', btn('Comment'));
    const field = el('textarea');
    field.setAttribute('aria-label', '标注内容');
    field.maxLength = 80;
    field.placeholder = '输入标注，最多 80 字';
    field.value = node.scratch('_gwNote') || '';
    const footer = el('div', '', 'gw-foot');
    footer.append(action('取消', close), action('应用标注', () => {
      if (node.removed()) return close();
      const text = field.value.trim();
      node.scratch('_gwNote', text).toggleClass('gw-annotated', !!text);
      close();
      setMode('pointer');
      refresh();
    }, 'gw-primary'));
    content.append(el('p', nameOf(node.data())), field, el('p', '仅在当前画布显示，清空内容可移除标注。'), footer);
    field.focus();
  }

  function row(node, extra, run) {
    const d = node.data();
    const item = action('', run, 'gw-row');
    item.title = nameOf(d);
    item.append(dot(category(d).tone), el('span', nameOf(d)), extra);
    return item;
  }
  // Track visits within this graph. Navigation never loads a different neighbourhood.
  const trail = [];
  let preview;
  function clearPreview() {
    preview?.removeClass('gw-preview');
    preview = null;
  }
  function updateTrail() {
    const selected = cy.$(':selected:visible');
    const current = selected.length === 1 ? selected[0] : null;
    const label = current ? current.isNode() ? nameOf(current.data()) : relation(current) : '';
    $('gwSelectedName').textContent = label;
    $('gwInspect').title = label ? '查看详情 · ' + label : '展开图谱详情';
    if (!current?.isNode() || trail.at(-1)?.id === current.id()) return;
    trail.push({ id: current.id(), query: '', direction: 'all', scroll: 0, limit: 60 });
    if (trail.length > 50) trail.shift();
  }
  function previousVisit(current) {
    return trail.findLastIndex(entry => entry.id !== current && nodeById(entry.id)?.visible());
  }
  function goBack() {
    const idx = previousVisit(cy.$('node:selected:visible').first()?.id());
    if (idx < 0) return;
    trail.splice(idx + 1);
    setMode('pointer');
    const target = nodeById(trail[idx].id);
    pick(target, outsideViewport(target));
  }
  function outsideViewport(node) {
    const pos = node.renderedPosition();
    return pos.x < 68 || pos.x > cy.width() - 58 || pos.y < 68 || pos.y > cy.height() - 95;
  }
  function details() {
    if (!cy || inspector.hidden) return;
    const selected = cy.$(':selected:visible');
    const nodes = selected.nodes();
    const edge = selected.length === 1 && selected[0].isEdge() ? selected[0] : null;
    const node = selected.length === 1 && nodes.length ? nodes[0] : null;
    clearPreview();
    const summary = $('gwSummary'), head = $('gwListHead'), list = $('gwList');
    const visitState = node && node.id() === trail.at(-1)?.id ? trail.at(-1) : {};
    const back = previousVisit(node?.id());
    $('gwBack').hidden = back < 0;
    if (back >= 0) $('gwBack').title = '返回 · ' + nameOf(nodeById(trail[back].id).data());
    const focus = $('gwFocus');
    focus.hidden = !node;
    const focused = highlighted?.type === 'focus' && highlighted.node.id() === node?.id();
    focus.setAttribute('aria-pressed', String(focused));
    focus.title = focused ? '退出聚焦' : '聚焦直接关系';
    focus.onclick = () => {
      if (focused) { clearHighlight(); return; }
      if (panel.clientWidth <= 760) showInspector(false);
      highlighted = { type: 'focus', node };
      applyHighlight();
      status();
      frameElements(highlighted?.group);
      refresh();
    };
    summary.replaceChildren();
    head.replaceChildren();
    list.replaceChildren();
    $('gwTitle').textContent = edge ? '关系详情' : node ? '节点详情' : selected.length ? '已选内容' : '图谱概览';
    let entries, direction, countLabel;
    if (node) {
      const d = node.data();
      const { tone, icon, label } = category(d);
      const identity = el('div', '', 'gw-identity');
      const avatar = el('span', '', 'gw-avatar');
      avatar.style.setProperty('--tone', tone);
      avatar.innerHTML = svg(icon);
      if (d.image) {
        const img = new Image();
        img.alt = '';
        img.onerror = () => { avatar.innerHTML = svg(icon); };
        img.src = d.image;
        avatar.replaceChildren(img);
      }
      const info = el('div');
      const title = el('strong', nameOf(d));
      title.title = title.textContent;
      info.append(title, el('small', label + '  ·  ' + stripEntityIdPrefix(node.id()), 'gw-truncate'));
      identity.append(avatar, info);
      summary.append(identity);
      if (d.desc_zh || d.description) summary.append(el('p', d.desc_zh || d.description));
      if (node.scratch('_gwNote')) summary.append(el('p', node.scratch('_gwNote'), 'gw-note'));
      const actions = el('div', '', 'gw-node-actions');
      const root = node.id() === owner()?.id();
      const go = action(personal() ? '定位节点' : root ? '定位中心' : '以此为中心', () => {
        if (personal()) { showInspector(false); cy.center(node); return; }
        if (root) { clearRouteNodeCenterLock(); fit(); }
        else visit(node.id());
      });
      const detail = action('查看详情', async () => {
        if (document.fullscreenElement === panel) await document.exitFullscreen();
        setViewMode('detail', { targetNodeId: node.id() });
      });
      actions.append(go, detail);
      summary.append(actions);
      if (!root) {
        const expanded = isNodeOutgoingExpanded(node.id());
        const branch = action(expanded ? '收起下级关系' : '展开下级关系', async () => {
          branch.disabled = true;
          if (expanded) collapseNodeOutgoingNeighborhood(node.id());
          else await loadNodeNeighborhood(node.id(), {replace:false, direction:'outgoing', preserveSnapshotOwner:true});
          refresh(true);
        }, 'gw-branch');
        branch.insertAdjacentHTML('afterbegin', svg(expanded ? 'minus' : 'plus'));
        summary.append(branch);
      }
      const links = node.connectedEdges(':visible');
      countLabel = el('span');
      head.append(countLabel);
      direction = el('select');
      direction.setAttribute('aria-label','关系方向');
      direction.add(new Option('全部方向','all'));
      direction.add(new Option('出向','out'));
      direction.add(new Option('入向','in'));
      head.append(direction);
      entries = links.map(link => {
        const out = link.source().id() === node.id();
        return { target: out ? link.target() : link.source(), out, link };
      });
      direction.value = visitState.direction || 'all';
      direction.onchange = () => {
        visitState.direction = direction.value;
        filterList(true);
      };
    } else if (edge) {
      summary.append(el('h3',relation(edge)), el('p', nameOf(edge.source().data()) + ' → ' + nameOf(edge.target().data())));
      head.textContent = '关系端点';
      entries = [{target: edge.source(), tag:'起点'}, {target: edge.target(), tag:'终点'}];
    } else {
      const group = selected.length ? nodes.union(selected.edges().connectedNodes()) : cy.nodes(':visible');
      head.textContent = (selected.length ? '涉及节点 ' : '图中节点 ') + group.length;
      entries = group.map(target => ({target}));
    }
    const query = $('gwListQuery');
    const searchBox = $('gwListSearch');
    searchBox.hidden = entries.length < 8 && !visitState.query;
    query.value = visitState.query || '';
    query.oninput = () => {
      visitState.query = query.value;
      filterList(true);
    };
    query.onkeydown = event => {
      if (event.key === 'Escape' && query.value) {
        event.stopPropagation();
        event.preventDefault();
        query.value = '';
        query.oninput();
      }
    };
    function filterList(reset) {
      const needle = query.value.trim().toLowerCase();
      const dir = direction?.value || 'all';
      const items = entries.filter(({target,link,out}) => {
        if (dir !== 'all' && (dir === 'out' ? !out : out) && !link.isLoop()) return false;
        if (!needle) return true;
        const d = target.data();
        return [nameOf(d), target.id(), typeOf(d), link && relation(link)]
          .some(text => text && text.toLowerCase().includes(needle));
      });
      if (countLabel) countLabel.textContent = '关联关系 ' + items.length +
        (items.length === entries.length ? '' : ' / ' + entries.length);
      if (reset) { visitState.scroll = 0; visitState.limit = 60; }
      render(items);
    }
    function render(items) {
      clearPreview();
      list.replaceChildren();
      list.onscroll = () => { visitState.scroll = list.scrollTop; };
      if (!items.length) list.append(el('p', '暂无匹配的关联关系', 'gw-message'));
      let start = 0;
      function more() {
        const end = Math.min(items.length, start ? start + 60 : visitState.limit || 60);
        visitState.limit = Math.max(60, end);
        for (; start < end; start++) {
          const {target, tag, link, out} = items[start];
          const small = el('small');
          if (link) small.innerHTML = svg(out ? 'right' : 'left');
          const text = link ? relation(link) : tag || typeOf(target.data());
          small.append(el('span',text,'gw-truncate'));
          const item = row(target, small, () => {
            setMode('pointer');
            pick(target, outsideViewport(target));
            if (panel.clientWidth <= 760) showInspector(false);
          });
          item.onmouseenter = item.onfocus = () => {
            clearPreview();
            preview = link ? target.union(link) : target;
            preview.addClass('gw-preview');
          };
          item.onmouseleave = item.onblur = clearPreview;
          item.title += ' · ' + (link ? out ? '出向 ' : '入向 ' : '') + text;
          list.append(item);
        }
        if (start < items.length) list.append(action('显示更多', e => { e.currentTarget.remove(); more(); }));
      }
      more();
      list.scrollTop = visitState.scroll || 0;
    }
    filterList(false);
  }

  function groups() {
    const types = new Map(), relations = new Map();
    cy.nodes().forEach(node => {
      const { label, tone } = category(node.data());
      if (!types.has(label)) types.set(label, { key: label, tone, count: 0 });
      types.get(label).count++;
    });
    cy.edges().forEach(edge => {
      const key = relation(edge);
      if (!relations.has(key)) relations.set(key, { key, count: 0 });
      relations.get(key).count++;
    });
    const sorted = map => [...map.values()].sort((a,b) => b.count - a.count);
    return { types: sorted(types), relations: sorted(relations) };
  }
  function filterGraph() {
    const root = owner();
    const { types, relations } = filters;
    const keep = new Set();
    cy.batch(() => {
      const allowed = new Set();
      cy.nodes().forEach(node => {
        if (!types.size || types.has(typeOf(node.data())) || node.id() === root?.id()) allowed.add(node.id());
      });
      cy.edges().forEach(edge => {
        const {source, target} = edge.data();
        const show = allowed.has(source) && allowed.has(target) && (!relations.size || relations.has(relation(edge)));
        edge.toggleClass('gw-hidden', !show);
        if (show) { keep.add(source); keep.add(target); }
      });
      cy.nodes().forEach(node => {
        const show = allowed.has(node.id()) && (!relations.size || keep.has(node.id()) || node.id() === root?.id());
        node.toggleClass('gw-hidden', !show);
      });
      cy.$('.gw-hidden:selected').unselect();
      cy.edges().toggleClass('gw-unlabelled', hideLabels);
    });
  }
  function clearHighlight() {
    const reframe = highlighted?.type === 'focus' || highlighted?.type === 'path';
    highlighted = null;
    applyHighlight();
    status();
    if (reframe) fit();
    refresh();
  }
  function highlight(type, key) {
    highlighted = highlighted?.key === key && highlighted.type === type ? null : {type, key};
    applyHighlight();
    refresh();
  }
  function applyHighlight() {
    cy.batch(() => {
      cy.$('.gw-dim, .gw-match, .highlight-edge').removeClass('gw-dim gw-match highlight-edge');
      if (!highlighted) return;
      if (highlighted.type === 'focus') {
        const {node} = highlighted;
        if (!node?.length || node.removed() || !node.visible()) { highlighted = null; return; }
        const links = node.connectedEdges(':visible');
        const group = node.union(links).union(links.connectedNodes());
        highlighted.group = group;
        node.addClass('gw-match');
        links.addClass('highlight-edge');
        cy.elements().not(group).addClass('gw-dim');
        return;
      }
      if (highlighted.type === 'path') {
        const path = highlighted.path;
        if (path.some(item => item.removed() || !item.visible())) { highlighted = null; return; }
        path.nodes().addClass('gw-match');
        path.edges().addClass('highlight-edge');
        cy.elements().not(path).addClass('gw-dim');
        return;
      }
      const {type, key} = highlighted;
      const nodes = type === 'types' ? cy.nodes().filter(n => typeOf(n.data()) === key) : null;
      const edges = nodes ? nodes.connectedEdges() : cy.edges().filter(e => relation(e) === key);
      const match = nodes || edges.connectedNodes();
      match.addClass('gw-match');
      edges.addClass('highlight-edge');
      cy.elements().not(match.union(edges)).addClass('gw-dim');
    });
  }
  function groupButton(type, entry) {
    const item = action('', () => { highlight(type, entry.key); close(); }, 'gw-row');
    if (entry.tone) item.append(dot(entry.tone));
    else item.innerHTML = svg('right');
    item.append(el('span',entry.key,'gw-truncate'), el('small',entry.count));
    item.setAttribute('aria-pressed', String(highlighted?.key === entry.key && highlighted.type === type));
    item.title = entry.key;
    return item;
  }
  function showPath() {
    if (!open('path','查找关联路径',$('gwPath'))) return;
    const nodes = cy.nodes(':visible');
    const choices = nodes.map(n => [n.id(), nameOf(n.data()) + ' · ' + stripEntityIdPrefix(n.id())]);
    const selected = nodes.filter(':selected');
    const previous = highlighted?.path;
    const from = previous?.first() || selected[0] || owner() || nodes[0];
    const to = previous?.last() || selected[1];
    function endpoint(label, initial) {
      const select = el('select');
      select.setAttribute('aria-label', label);
      select.add(new Option('选择' + label, ''));
      for (const [id, name] of choices) select.add(new Option(name,id));
      select.value = initial?.id() || '';
      const field = el('label',label);
      field.append(select);
      content.append(field);
      return select;
    }
    content.append(el('p','在当前可见的节点之间查找最短路径。'));
    const start = endpoint('起点', from);
    const end = endpoint('终点', to);
    const option = el('label');
    const directed = el('input');
    directed.type = 'checkbox';
    directed.checked = !!highlighted?.directed;
    option.append(directed, '仅沿箭头方向查找');
    const result = el('div', '', 'gw-route');
    result.setAttribute('aria-live', 'polite');
    const footer = el('div', '', 'gw-foot');
    const show = action('在图中查看', () => {
      close();
      if (panel.clientWidth <= 760) showInspector(false);
      status();
      frameElements(highlighted?.path);
    }, 'gw-primary');
    const swap = action('交换起终点', () => {
      [start.value, end.value] = [end.value, start.value];
      find();
    });
    footer.append(swap, show);
    content.append(option,result,footer);
    function find() {
      const root = nodeById(start.value), goal = nodeById(end.value);
      const valid = root?.length && goal?.length && root.id() !== goal.id();
      const path = valid ? visible().aStar({root,goal,directed:directed.checked}).path : null;
      highlighted = path ? {type:'path',path,directed:directed.checked} : null;
      applyHighlight();
      refresh();
      result.replaceChildren();
      show.disabled = !path;
      if (!path) {
        if (start.value && end.value) result.append(el('p',valid ? '没有找到路径，可调整方向或筛选条件。' : '请选择两个不同的节点。'));
        return;
      }
      result.append(el('h4','最短路径 · ' + path.edges().length + ' 条关系'));
      path.forEach((part, i) => {
        if (part.isNode()) {
          const name = el('div');
          name.append(dot(category(part.data()).tone), nameOf(part.data()));
          result.append(name);
        } else {
          const forwards = path[i-1].id() === part.data('source');
          result.append(el('small', (forwards ? '↓ ' : '↑ ') + relation(part)));
        }
      });
    }
    start.onchange = end.onchange = directed.onchange = find;
    find();
  }
  function showGroups(filter) {
    if (!open(filter ? 'filters' : 'legend',filter ? '筛选图谱' : '图例与高亮', btn(filter ? 'Filter' : 'LegendToggle'))) return;
    const data = groups();
    const draft = { types: new Set(filters.types), relations: new Set(filters.relations) };
    if (filter) content.append(el('p', '每组可多选，未勾选表示全部。保留中心节点。'));
    for (const type of ['types','relations']) {
      content.append(el('h4', type === 'types' ? '节点类型' : '关系类型'));
      for (const entry of data[type]) {
        if (!filter) { content.append(groupButton(type,entry)); continue; }
        const label = el('label');
        const box = el('input');
        box.type = 'checkbox';
        box.checked = draft[type].has(entry.key);
        box.onchange = () => box.checked ? draft[type].add(entry.key) : draft[type].delete(entry.key);
        label.append(box);
        if (entry.tone) label.append(dot(entry.tone));
        label.append(el('span',entry.key,'gw-truncate'), el('small',entry.count));
        content.append(label);
      }
    }
    if (filter) {
      const footer = el('div', '', 'gw-foot');
      footer.append(action('重置', clearView), action('应用筛选', () => {
        filters = draft;
        highlighted = null;
        applyHighlight();
        filterGraph();
        close();
        refresh();
        fit();
        if (!cy.edges(':visible').length) error('当前条件下没有匹配的关系');
      },'gw-primary'));
      content.append(footer);
    } else {
      const label = el('label');
      const box = el('input');
      box.type = 'checkbox';
      box.checked = !hideLabels;
      box.onchange = () => {
        hideLabels = !box.checked;
        cy.edges().toggleClass('gw-unlabelled', hideLabels);
      };
      label.append(box, '显示关系名称');
      content.prepend(label);
    }
  }
  function clearView() {
    close();
    setMode('pointer');
    filters = { types:new Set(), relations:new Set() };
    highlighted = null;
    if (!cy) return;
    filterGraph();
    applyHighlight();
    if (cy.$(':selected').length > 1) cy.$(':selected').unselect();
    refresh();
    requestAnimationFrame(resize);
  }
  function decorate() {
    const custom = getOntologyGraphStyles();
    const root = owner();
    cy.batch(() => {
      cy.nodes().forEach(node => {
        const key = getGraphNodeOntologyKey(node.data());
        node.toggleClass('gw-symbol', !key || !Object.hasOwn(custom, key));
        node.toggleClass('gw-owner', node.id() === root?.id());
        node.toggleClass('gw-portrait', cy.width() <= 490);
      });
    });
  }
  let dataChanged = true;
  function refresh(changed = false) {
    if (!cy) return;
    dataChanged ||= changed;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (dataChanged) {
        dataChanged = false;
        decorate();
        filterGraph();
        applyHighlight();
      }
      const nodes = cy.nodes(':visible');
      const edges = cy.edges(':visible');
      const hasData = !!cy.nodes().length;
      $('gwEmpty').classList.toggle('hidden', hasData);
      panel.classList.toggle('gw-personal', personal());
      $('cyCountAll').replaceChildren('节点', el('strong', nodes.length), ' · 关系', el('strong', edges.length));
      $('gwPath').disabled = nodes.length < 2;
      btn('Filter').disabled = !hasData;
      btn('RunLayout').disabled = btn('Screenshot').disabled = !nodes.length;
      const root = owner();
      const save = btn('SaveSnapshot');
      save.disabled = !root?.length || root.data('can_edit') === false;
      save.title = !root?.length ? '选择知识作为中心后可保存快照' : save.disabled ? '当前中心节点为只读' : '保存快照到「' + nameOf(root.data()) + '」';
      $('gwCenter').disabled = !root?.length;
      $('gwColors').replaceChildren(...groups().types.slice(0, 6).map(entry => groupButton('types',entry)));
      updateTrail();
      if (!hasData) showInspector(false);
      else if (expandedInspector === undefined) {
        expandedInspector = browsing() && panel.clientWidth >= 985;
        showInspector(expandedInspector);
      } else details();
      status();
      if (autoFit) { autoFit = false; cy.resize(); resize(); }
    });
  }
  function reset(keepViewport = false) {
    clearPreview();
    trail.length = 0;
    close();
    animation?.stop();
    animation = null;
    highlighted = null;
    filters = { types:new Set(), relations:new Set() };
    dataChanged = true;
    autoFit = !personal() && !keepViewport;
    cy?.scratch('_gwManual',keepViewport);
    setMode('pointer');
    search.value = '';
    dismiss();
  }
  function attach(instance) {
    cy = instance;
    cy.on('dragfree', 'node', () => cy.scratch('_gwManual', true));
    cy.on('add remove data', () => refresh(true));
    cy.on('select unselect', () => refresh());
    cy.on('zoom', () => { $('gwZoom').textContent = Math.round(100 * cy.zoom()) + '%'; });
    cy.on('mouseover mouseout', 'node', ({target,type}) => {
      target.toggleClass('gw-hover', type === 'mouseover');
    });
    cy.on('tap', 'edge', () => {
      if (browsing() && panel.clientWidth > 760 && !document.body.classList.contains('gw-editing')) showInspector(true);
    });
    cy.on('tap', e => {
      if (e.target === cy && highlighted) clearHighlight();
    });
    refresh(true);
  }

  let queryTimer, request, active = -1, suggestions = [];
  function dismiss() {
    clearTimeout(queryTimer);
    request?.abort();
    suggestions = [];
    active = -1;
    results.hidden = true;
    search.setAttribute('aria-expanded', 'false');
    search.removeAttribute('aria-activedescendant');
    cy?.nodes('.gw-match').removeClass('gw-match');
    if (highlighted) applyHighlight();
  }
  function visit(id) {
    dismiss();
    close();
    setMode('pointer');
    setViewMode('vis', { targetNodeId: id });
  }
  function activate(index) {
    active = index;
    [...results.children].forEach((item,i) => {
      item.classList.toggle('active', i === active);
      item.setAttribute('aria-selected', String(i === active));
    });
    if (results.children[index]) {
      search.setAttribute('aria-activedescendant', results.children[index].id);
      results.children[index].scrollIntoView({block:'nearest'});
    }
  }
  function suggest() {
    dismiss();
    const q = search.value.trim().toLowerCase();
    const hits = cy?.nodes().filter(n => !q || nameOf(n.data()).toLowerCase().includes(q) || n.id().toLowerCase().includes(q));
    if (q) hits?.addClass('gw-match');
    const local = (hits || []).slice(0, 8).map(n => n.data());
    function render(items, message) {
      results.replaceChildren();
      results.hidden = false;
      search.setAttribute('aria-expanded', 'true');
      suggestions = items;
      if (!items.length) { results.append(el('p',message,'gw-message')); return; }
      items.forEach((d,index) => {
        const item = action('', () => choose(index), 'gw-row');
        item.setAttribute('role','option');
        item.id = 'gw-result-' + index;
        item.tabIndex = -1;
        item.append(dot(category(d).tone), el('span',nameOf(d)), el('small',nodeById(d.id)?.length ? '图中定位' : typeOf(d)));
        item.title = nameOf(d) + ' · ' + d.id;
        item.onmouseenter = () => activate(index);
        results.append(item);
      });
      activate(0);
    }
    if (personal()) {
      render(local, '画布中无匹配节点，请从知识推荐拖入');
      return;
    }
    render(local,'搜索中…');
    request = new AbortController();
    const {signal} = request;
    queryTimer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({q, limit:'8', db:getCurrentGraphDbScope()});
        const response = await fetch('/api/kb/entity_search?' + params, {signal});
        if (!response.ok) throw new Error(response.status);
        const data = await response.json();
        if (signal.aborted) return;
        const ids = new Set(local.map(d => stripEntityIdPrefix(d.id)));
        const other = (data.nodes || []).filter(d => d.id && !ids.has(stripEntityIdPrefix(d.id)));
        render([...local,...other], q ? '没有找到匹配的知识' : '当前知识库暂无可选知识');
      } catch {
        if (!signal.aborted) render(local,'搜索失败，请重新输入');
      }
    }, 180);
  }
  function choose(index) {
    const d = suggestions[index];
    if (!d) return;
    const node = nodeById(d.id);
    search.value = '';
    dismiss();
    search.blur();
    if (!node?.length) {
      if (!personal()) return visit(d.id);
      error('请从知识推荐中搜索并拖入个人画布');
      return;
    }
    if (!node.visible()) {
      clearView();
      requestAnimationFrame(() => { if (!node.removed()) cy.center(node); });
    }
    setMode('pointer');
    pick(node, true);
  }
  async function exportImage() {
    if (!cy || !open('export','导出关系图',btn('Screenshot'))) return;
    const message = el('p', '正在生成 PNG 图片…');
    content.append(message);
    try {
      const blob = await cy.png({
        full: true, maxWidth: 3840, maxHeight: 2880,
        bg: getGraphThemePalette().canvasColor, output: 'blob-promise'
      });
      if (!message.isConnected) return;
      if (!blob?.size || blob.type !== 'image/png') throw new Error('invalid image');
      const image = new Image();
      image.alt = '关系图导出预览';
      exportUrl = URL.createObjectURL(blob);
      image.src = exportUrl;
      await image.decode();
      if (!message.isConnected) return;
      const footer = el('div', '', 'gw-foot');
      const download = el('a','下载 PNG','gw-download');
      download.href = exportUrl;
      const root = owner();
      const subject = root?.length ? nameOf(root.data()).slice(0, 50) + ' - ' : '';
      download.download = subject + '知识关联关系图.png';
      footer.append(el('p', image.naturalWidth + ' × ' + image.naturalHeight + ' 像素'), download);
      message.textContent = '包含当前筛选范围内的节点、关系和临时标注。';
      content.prepend(image);
      content.append(footer);
    } catch {
      message.textContent = '图像生成失败，请检查节点图片或缩小图谱范围。';
    }
  }
  function syncCanvas() {
    const browse = browsing();
    panel.classList.toggle('gw-personal', personal());
    search.placeholder = personal() ? '在当前画布中查找' : '搜索知识名称或 ID';
    if (!browse) {
      showInspector(false);
    } else if (cy && cy.nodes().length && panel.clientWidth >= 985 && !document.body.classList.contains('gw-editing')) {
      expandedInspector = true;
      showInspector(true);
    }
    refresh();
  }
  function init() {
    panel.querySelectorAll('[data-gi]').forEach(item => {
      item.insertAdjacentHTML('afterbegin', svg(item.dataset.gi));
      if (item.title) item.setAttribute('aria-label', item.title);
    });
    search.addEventListener('input', suggest);
    search.addEventListener('keydown', e => { if (e.key === 'Tab') dismiss(); });
    search.addEventListener('focus', suggest);
    search.addEventListener('click', () => { if (results.hidden) suggest(); });
    search.addEventListener('keydown', e => {
      if (e.isComposing) return;
      const count = suggestions.length;
      if (e.key === 'Escape') { dismiss(); search.blur(); e.stopPropagation(); return; }
      if (!count) return;
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        activate((active + count + (e.key === 'ArrowDown' ? 1 : -1)) % count);
      }
      if (e.key === 'Enter') { e.preventDefault(); choose(active); }
    });
    document.addEventListener('pointerdown', e => {
      if (!results.hidden && !e.target.closest('.gw-search')) dismiss();
      if (!pop.hidden && !pop.contains(e.target) && !popTrigger?.contains(e.target)) close();
      if (window.kbViewMode === 'vis' && panel.contains(e.target)) {
        clearRouteNodeCenterLock();
        window.kbRouteEnforceSeq = (window.kbRouteEnforceSeq || 0) + 1;
      }
    });
    document.addEventListener('keydown', e => {
      if (window.kbViewMode !== 'vis' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (e.key === 'Escape') {
        if (!pop.hidden) close();
        else if ($('cyStyleConfigPanel').style.display !== 'none') btn('CloseStyleConfig').click();
        else if (mode !== 'pointer') setMode('pointer');
        else if (highlighted) clearHighlight();
        else if (!inspector.hidden) $('gwClose').click();
      }
      if (isTypingTarget(e.target) || e.target.closest?.('select,[contenteditable=true]')) return;
      if (e.key === '/') { e.preventDefault(); search.focus(); search.select(); }
    });
    btn('SearchGraph').onclick = () => search.focus();
    btn('LoadSnippet').onclick = async () => {
      if (personal()) return;
      await loadGraph({full:true});
      if (cy && !cy.nodes().length) error('当前知识库暂无可显示的节点');
    };
    $('gwPath').onclick = showPath;
    btn('Filter').onclick = () => showGroups(true);
    btn('LegendToggle').onclick = () => showGroups(false);
    btn('Pointer').onclick = () => setMode('pointer');
    btn('Select').onclick = () => setMode('select');
    btn('Comment').onclick = () => setMode('comment');
    btn('Fit').onclick = fit;
    btn('ZoomIn').onclick = () => zoom(cy.zoom() * 1.2);
    btn('ZoomOut').onclick = () => zoom(cy.zoom() / 1.2);
    $('gwZoom').onclick = () => zoom(1);
    btn('Screenshot').onclick = exportImage;
    btn('Fullscreen').onclick = async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await panel.requestFullscreen();
      } catch { error('浏览器未允许全屏显示'); }
    };
    const origins = new Map();
    document.addEventListener('fullscreenchange', () => {
      if (document.fullscreenElement === panel) {
        for (const id of ['kb-node-context-menu','kb-edge-context-menu','edgePropertyModal']) {
          const item = $(id);
          if (!item) continue;
          origins.set(item, item.parentElement);
          panel.append(item);
        }
      } else {
        origins.forEach((parent,item) => parent.append(item));
        origins.clear();
      }
    });
    $('gwInspect').onclick = () => { expandedInspector = true; showInspector(true); };
    $('gwClose').onclick = () => { expandedInspector = false; showInspector(false); };
    $('gwBack').onclick = goBack;
    $('gwStatus').querySelector('button').onclick = () => {
      if (mode !== 'pointer') setMode('pointer');
      else if (highlighted) clearHighlight();
      else clearView();
    };
    $('gwCenter').onclick = () => { setMode('pointer'); pick(owner(),true); };
    $('gwEdit').onclick = async () => {
      if (document.fullscreenElement) await document.exitFullscreen();
      edit(!document.body.classList.contains('gw-editing'));
    };
    $('gwHelp').onclick = () => {
      if (!open('help','操作指南',$('gwHelp'))) return;
      for (const [key, tip] of [
        ['搜索与定位','按 / 搜索知识。图中已有的知识会直接定位，其他知识会打开新的关系图。'],
        ['查看关联','点击节点查看详情，双击展开或收起下级关系。右键可查看更多操作。'],
        ['聚焦与返回','在详情顶部聚焦直接关系，按 Esc 恢复全图。用返回箭头回到上一个节点和之前的列表位置。'],
        ['查找路径','选择起点和终点，可以高亮两者之间的最短路径。查找范围受当前筛选条件限制。'],
        ['调整画布','拖动画布平移，滚轮缩放，双击空白处适应全图。框选可以同时移动多个节点。'],
        ['编辑关系','长按节点后拖到目标节点建立关系。个人画布中的移出操作不会删除知识库记录。'],
        ['保存与导出','快照记录节点位置和展开状态。临时标注不写入知识库，可随图片一起导出。']
      ]) content.append(el('h4',key), el('p',tip));
    };
    pop.querySelector('button').onclick = close;
    setMode('pointer');
  }
  function edit(editing) {
    document.body.classList.toggle('gw-editing', editing);
    $('gwEdit').setAttribute('aria-pressed', String(editing));
    showInspector(browsing() && !editing && !!expandedInspector && panel.clientWidth > 760);
    window.kbSetGraphEditorOpen?.(editing);
  }
  window.kbGraphUI = { init, syncCanvas, attach, reset, refresh, fit, resize, layout, styles, pick, close, error, edit, showInspector, get mode() { return mode; } };
})();
