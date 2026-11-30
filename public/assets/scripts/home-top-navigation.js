(function () {
  const get = id => document.getElementById(id);
  let select = () => {};
  let nodes = new Map();
  let selectedId = '';
  function categoryTree(rows) {
    const records = new Map();
    function collect(items, parent = '') {
      for (const row of Array.isArray(items) ? items : []) {
        if (!row || row.id == null || records.has(String(row.id))) continue;
        const id = String(row.id);
        records.set(id, { id, name: String(row.name || row.label || id), parent: String(row.parent_id ?? row.parent ?? parent), order: Number(row.sort_order) || 0, children: [] });
        collect(row.children, id);
      }
    }
    collect(Array.isArray(rows) ? rows : rows?.items);
    const roots = [];
    for (const node of records.values()) {
      let parent = records.get(node.parent); const seen = new Set([node.id]); let ancestor = parent;
      while (ancestor && !seen.has(ancestor.id)) { seen.add(ancestor.id); ancestor = records.get(ancestor.parent); }
      if (ancestor) parent = null;
      if (parent) parent.children.push(node); else roots.push(node);
    }
    function sort(items) { items.sort((a, b) => a.order - b.order); items.forEach(node => sort(node.children)); }
    sort(roots); return { roots, records };
  }
  function close() { get('homeTopCategories')?.querySelectorAll('details[open]').forEach(details => { details.open = false; }); }
  function button(node, label = node.name) {
    const element = document.createElement('button'); element.type = 'button'; element.dataset.topCategory = node.id; element.textContent = label; return element;
  }
  function branch(node) {
    const item = document.createElement('li');
    const link = button(node); item.appendChild(link);
    if (node.children.length) {
      link.className = 'home-top-category-subheading';
      const list = document.createElement('ul');
      node.children.forEach(child => list.appendChild(branch(child))); item.appendChild(list);
    }
    return item;
  }
  function group(node) {
    const section = document.createElement('section'); section.className = 'home-top-category-group';
    const heading = document.createElement('h3'); heading.className = 'home-top-category-heading';
    heading.appendChild(button(node)); section.appendChild(heading);
    if (node.children.length) {
      const list = document.createElement('ul'); node.children.forEach(child => list.appendChild(branch(child))); section.appendChild(list);
    }
    return section;
  }
  function render(rows, onSelect, options = {}) {
    const host = get('homeTopCategories'); if (!host) return;
    select = onSelect; const tree = categoryTree(rows); nodes = tree.records;
    host.replaceChildren();
    for (const root of tree.roots) {
      if (!root.children.length) { const leaf = button(root); leaf.className = 'home-top-category-root'; host.appendChild(leaf); continue; }
      const details = document.createElement('details'); details.className = 'home-top-category-root';
      details.dataset.categoryId = root.id;
      const summary = document.createElement('summary'); summary.textContent = root.name;
      summary.dataset.topCategory = root.id;
      summary.title = '筛选此分类及全部下级分类，再次点击取消';
      const panel = document.createElement('div'); panel.className = 'home-top-category-dropdown';
      const columns = document.createElement('div'); columns.className = 'home-top-category-columns';
      root.children.forEach(child => columns.appendChild(group(child))); panel.appendChild(columns);
      const footer = document.createElement('div'); footer.className = 'home-top-category-footer';
      const all = button(root, `查看全部${root.name}`); all.className = 'home-top-category-all'; footer.appendChild(all); panel.appendChild(footer);
      details.append(summary, panel); host.appendChild(details);
    }
    if (!tree.roots.length) {
      const state = document.createElement('span'); state.className = 'home-top-category-state'; state.setAttribute('role', 'status');
      state.textContent = options.loading ? '分类加载中…' : options.error ? '分类暂时加载失败' : '暂无分类'; host.appendChild(state);
    }
    setSelected('');
  }
  function setSelected(id) {
    selectedId = String(id || '');
    const active = new Set([String(id || '')]); let node = nodes.get(String(id));
    while (node && !active.has(node.parent)) { active.add(node.parent); node = nodes.get(node.parent); }
    const host = get('homeTopCategories'); if (!host) return;
    host.querySelectorAll('[data-top-category]').forEach(element => {
      if (element.dataset.topCategory === String(id || '')) element.setAttribute('aria-current', 'true'); else element.removeAttribute('aria-current');
    });
    host.querySelectorAll('details.home-top-category-root').forEach(details => { details.classList.toggle('is-active', active.has(details.dataset.categoryId)); });
  }
  get('homeTopCategories')?.addEventListener('click', event => {
    const chosen = event.target.closest('[data-top-category]'); if (!chosen) return;
    event.preventDefault();
    const next = chosen.dataset.topCategory === selectedId ? '' : chosen.dataset.topCategory;
    close(); setSelected(next); select(next);
  });
  get('homeTopCategories')?.addEventListener('pointerover', event => {
    if (event.pointerType !== 'mouse') return;
    const root = event.target.closest('details.home-top-category-root');
    if (root && !root.open) { close(); root.open = true; }
  });
  get('homeTopCategories')?.addEventListener('pointerleave', event => { if (event.pointerType === 'mouse') close(); });
  get('homeTopCategories')?.addEventListener('toggle', event => {
    if (event.target.matches('details.home-top-category-root') && event.target.open) {
      get('homeTopCategories').querySelectorAll('details.home-top-category-root[open]').forEach(other => { if (other !== event.target) other.open = false; });
    }
  }, true);
  document.addEventListener('click', event => { if (!get('homeTopCategories')?.contains(event.target)) close(); });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const focused = event.target.closest?.('details.home-top-category-root'); close(); if (focused) focused.querySelector('summary').focus();
  });
  window.homeTopNavigation = {
    categoryTree, render, setSelected,
    sync({ visible }) {
      const header = get('homeTopHeader'); if (!header) return;
      header.hidden = !visible;
      get('homeTopCategories').hidden = !visible;
      if (!visible) close();
    },
  };
})();
