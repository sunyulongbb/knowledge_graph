(function () {
  let current = null;
  let node = null;
  const writes = new Map();
  const get = id => document.getElementById(id);
  const key = item => `kb:knowledge-body-draft:${encodeURIComponent(item.db)}:${encodeURIComponent(item.id)}`;
  function clean(html) {
    if (window.DOMPurify) return window.DOMPurify.sanitize(html);
    const template = document.createElement('template'); template.innerHTML = html;
    template.content.querySelectorAll('script,style,iframe,object,embed,form,input,button,meta,link').forEach(element => element.remove());
    template.content.querySelectorAll('*').forEach(element => {
      for (const attribute of Array.from(element.attributes)) {
        if (/^on/i.test(attribute.name) || ['style', 'srcdoc', 'contenteditable'].includes(attribute.name)
          || (['href', 'src'].includes(attribute.name) && !/^(https?:|\/|#|mailto:)/i.test(attribute.value))) element.removeAttribute(attribute.name);
      }
    });
    return template.innerHTML;
  }
  function show(item, message, retry = false) {
    if (current !== item) return;
    get('knowledgeBodySaveStatus').textContent = message;
    get('btnKnowledgeBodyRetry').hidden = !retry;
  }
  function remember(item) {
    if (current && current !== item && key(current) === key(item) && current.dirty) item = current;
    try { localStorage.setItem(key(item), JSON.stringify({ base: item.base, html: item.html })); } catch {}
  }
  function forget(item) { try { const draft = JSON.parse(localStorage.getItem(key(item)) || 'null'); if (!draft || draft.html === item.html) localStorage.removeItem(key(item)); } catch {} }
  async function save(item = current) {
    if (!item || !item.dirty || item.composing) return;
    clearTimeout(item.timer);
    if (item.pending) return item.pending;
    const html = item.html;
    const previous = writes.get(key(item));
    show(item, '正在保存…');
    item.pending = (async () => {
      try {
        if (previous) await previous;
        const url = new URL('/api/wiki/page/save', location.origin); url.searchParams.set('db', item.db);
        const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000), body: JSON.stringify({ entityId: item.id, md: html }) });
        if (!response.ok) throw new Error();
        item.base = html;
        item.dirty = item.html !== html;
        if (item.dirty) remember(item); else forget(item);
        show(item, item.dirty ? '未保存' : '已保存');
        item.failed = false;
      } catch {
        item.failed = true; remember(item);
        show(item, '保存失败，草稿已保留在本机', true);
      } finally {
        if (writes.get(key(item)) === item.pending) writes.delete(key(item));
        item.pending = null;
        if (item.dirty && !item.failed) void save(item);
      }
    })();
    writes.set(key(item), item.pending);
    return item.pending;
  }
  function changed() {
    const item = current;
    if (!item) return;
    const view = get('wikiView');
    item.html = view.textContent.trim() || view.querySelector('img,video,audio,table,hr') ? clean(view.innerHTML) : '';
    item.dirty = true; remember(item);
    show(item, '未保存');
    clearTimeout(item.timer);
    if (!item.composing) item.timer = setTimeout(() => void save(item), 1000);
  }
  function reset() {
    const previous = current;
    if (previous) { clearTimeout(previous.timer); void save(previous); }
    current = null; node = null;
    const view = get('wikiView');
    if (view) { view.contentEditable = 'false'; view.removeAttribute('role'); view.removeAttribute('aria-multiline'); view.removeAttribute('data-placeholder'); }
    const tools = get('knowledgeBodySaveTools'); if (tools) tools.hidden = true;
  }
  function mount(id, md) {
    if (!node?.can_edit || String(node.id || node._id).replace(/^entity\//, '') !== String(id).replace(/^entity\//, '')) return;
    const view = get('wikiView');
    const db = window.getCurrentDbParam() || 'default';
    // Avoid replacing a live draft when another detail refresh finishes.
    if (current?.id === id && current.db === db && (current.dirty || current.pending)) { view.innerHTML = current.html; return; }
    current = { id, db, base: md, html: view.innerHTML, dirty: false, pending: null, timer: null, failed: false };
    view.contentEditable = 'true'; view.setAttribute('role', 'textbox'); view.setAttribute('aria-multiline', 'true'); view.setAttribute('aria-label', '知识信息正文'); view.dataset.placeholder = '在这里直接填写知识信息…';
    if (!md.trim()) view.replaceChildren();
    get('knowledgeBodySaveTools').hidden = false;
    get('btnKnowledgeBodyRestore').hidden = true;
    show(current, '');
    try {
      const draft = JSON.parse(localStorage.getItem(key(current)) || 'null');
      if (draft && typeof draft.html === 'string' && draft.html !== md) {
        current.draft = draft;
        if (draft.base === md) {
          view.innerHTML = clean(draft.html); current.html = view.innerHTML; current.dirty = true;
          show(current, '已恢复未保存的草稿，请检查后保存', true);
        } else { get('btnKnowledgeBodyRestore').hidden = false; show(current, '有一份本地草稿，可恢复查看'); }
      }
    } catch {}
  }
  function bind() {
    const view = get('wikiView');
    view?.addEventListener('input', changed);
    view?.addEventListener('compositionstart', () => { if (current) { current.composing = true; clearTimeout(current.timer); } });
    view?.addEventListener('compositionend', () => { if (current) { current.composing = false; changed(); } });
    view?.addEventListener('blur', () => void save());
    view?.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && current) { event.preventDefault(); void save(); }
    });
    view?.addEventListener('paste', async event => {
      if (!current) return;
      const files = Array.from(event.clipboardData?.files || []).filter(file => file.type.startsWith('image/'));
      if (files.length) {
        event.preventDefault(); const item = current;
        const selection = window.getSelection(); const range = selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
        show(item, '正在上传图片…');
        try {
          for (const file of files) {
            if (file.size > 20 * 1024 * 1024) throw new Error();
            const form = new FormData(); form.append('file', file);
            const url = new URL('/api/kb/upload-image', location.origin); url.searchParams.set('db', item.db);
            const response = await fetch(url, { method: 'POST', body: form }); const result = await response.json();
            if (!response.ok || !result.url?.startsWith('/static/uploads/')) throw new Error();
            if (current !== item) return;
            const img = document.createElement('img'); img.src = result.url; img.alt = '';
            if (range && view.contains(range.commonAncestorContainer)) { range.deleteContents(); range.insertNode(img); range.setStartAfter(img); range.collapse(true); }
            else view.appendChild(img);
          }
          changed();
        } catch { show(item, '图片上传失败，请重试'); }
        return;
      }
      const html = event.clipboardData?.getData('text/html');
      if (html) { event.preventDefault(); document.execCommand('insertHTML', false, clean(html)); changed(); }
    });
    get('btnKnowledgeBodyRetry')?.addEventListener('click', () => void save());
    get('btnKnowledgeBodyRestore')?.addEventListener('click', () => {
      if (!current?.draft) return;
      view.innerHTML = clean(current.draft.html); changed(); get('btnKnowledgeBodyRestore').hidden = true;
    });
    window.addEventListener('beforeunload', event => {
      if (current?.dirty || writes.size) { if (current?.dirty) remember(current); event.preventDefault(); event.returnValue = ''; }
    });
  }
  window.kbKnowledgeInlineEditor = { reset, prepare(value) { node = value; }, mount, save };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
})();
