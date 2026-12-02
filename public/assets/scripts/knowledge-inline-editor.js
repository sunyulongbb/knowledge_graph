(function () {
  let current = null;
  let node = null;
  let session = null;
  let revision = 0;
  let preferredMode = "zh";
  try { const saved = localStorage.getItem("kb:knowledge-body-mode"); if (["zh", "en", "bilingual"].includes(saved)) preferredMode = saved; } catch {}
  const writes = new Map();
  const get = id => document.getElementById(id);
  const key = item => `kb:knowledge-body-draft:${encodeURIComponent(item.db)}:${encodeURIComponent(item.id)}:${item.lang}`;
  function trimBodyEdges(html) {
    let value = String(html || '').trim();
    const blank = '(?:\\s|&nbsp;|&#160;|&#x0*a0;|\\u00a0|\\u200b|<br\\s*\\/?>)*';
    const block = `(?:<br\\s*\\/?>|<(p|div)(?:\\s[^>]*)?>${blank}<\\/\\1>)`;
    const leading = new RegExp(`^${block}`, 'i');
    const trailing = new RegExp(`${block}$`, 'i');
    let previous;
    do { previous = value; value = value.replace(leading, '').replace(trailing, '').trim(); } while (value !== previous);
    return value;
  }
  function clean(html) {
    if (window.DOMPurify) return trimBodyEdges(window.DOMPurify.sanitize(html));
    const template = document.createElement('template'); template.innerHTML = html;
    template.content.querySelectorAll('script,style,iframe,object,embed,form,input,button,meta,link').forEach(element => element.remove());
    template.content.querySelectorAll('*').forEach(element => {
      for (const attribute of Array.from(element.attributes)) {
        if (/^on/i.test(attribute.name) || ['style', 'srcdoc', 'contenteditable'].includes(attribute.name)
          || (['href', 'src'].includes(attribute.name) && !/^(https?:|\/|#|mailto:)/i.test(attribute.value))) element.removeAttribute(attribute.name);
      }
    });
    return trimBodyEdges(template.innerHTML);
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
        const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000), body: JSON.stringify({ entityId: item.id, lang: item.lang, md: html, baseMd: item.base }) });
        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          throw new Error(data.error || '保存失败，草稿已保留在本机');
        }
        if (current === item) revision++;
        item.base = html;
        item.dirty = item.html !== html;
        if (item.dirty) remember(item); else forget(item);
        show(item, item.dirty ? '未保存' : '已保存');
        item.failed = false;
      } catch (error) {
        item.failed = true; remember(item);
        show(item, error.message || '保存失败，草稿已保留在本机', true);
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
    if (!item || !session?.editing) return;
    const view = get('wikiView');
    item.html = view.textContent.trim() || view.querySelector('img,video,audio,table,hr') ? clean(view.innerHTML) : '';
    item.dirty = true; remember(item);
    show(item, '未保存');
    clearTimeout(item.timer);
    if (!item.composing) item.timer = setTimeout(() => void save(item), 1000);
  }
  function reset() {
    revision++;
    const previous = current;
    if (previous) { clearTimeout(previous.timer); void save(previous); }
    current = null; node = null; session = null;
    const view = get('wikiView');
    if (view) { view.contentEditable = 'false'; view.removeAttribute('role'); view.removeAttribute('aria-multiline'); view.removeAttribute('data-placeholder'); }
    const tools = get('knowledgeBodySaveTools'); if (tools) tools.hidden = true;
    get('btnKnowledgeBodyEdit').hidden = true;
    get('knowledgeBodyEditLanguage').hidden = true;
  }
  function pairParagraphs(english, chinese) {
    const kind = node => {
      const tag = node?.tagName?.toLowerCase();
      if (!tag) return 'text';
      if (/^h[1-6]$/.test(tag)) return tag;
      if (['ul','ol','table','figure','img','video','hr','pre','blockquote'].includes(tag)) return tag;
      if (node.querySelector?.('img,video,audio')) return 'figure';
      return 'text';
    };
    const pairs = []; let en = 0, zh = 0;
    while (en < english.length || zh < chinese.length) {
      if (en >= english.length) { pairs.push({en:null,zh:chinese[zh++]}); continue; }
      if (zh >= chinese.length) { pairs.push({en:english[en++],zh:null}); continue; }
      const enKind = kind(english[en]), zhKind = kind(chinese[zh]);
      if (enKind !== zhKind) {
        const nextEn = english.slice(en + 1).findIndex(node => kind(node) === zhKind);
        const nextZh = chinese.slice(zh + 1).findIndex(node => kind(node) === enKind);
        if (nextEn >= 0 && (nextZh < 0 || nextEn <= nextZh)) { pairs.push({en:english[en++],zh:null}); continue; }
        if (nextZh >= 0) { pairs.push({en:null,zh:chinese[zh++]}); continue; }
      }
      pairs.push({en:english[en++],zh:chinese[zh++]});
    }
    return pairs;
  }
  function paragraphs(html) {
    const template = document.createElement('template'); template.innerHTML = clean(html);
    const blocks = [];
    const collect = node => {
      // A list is a container: pair each instruction rather than pairing two
      // entire lists whose individual steps may have different lengths.
      if (node.nodeType === 1 && ['UL','OL'].includes(node.tagName)) {
        Array.from(node.children).forEach((item,index) => {
          if (item.tagName !== 'LI') return;
          const list = node.cloneNode(false);
          if (node.tagName === 'OL') list.setAttribute('start',String(Number(item.getAttribute('value')) || (Number(node.getAttribute('start')) || 1) + index));
          list.appendChild(item.cloneNode(true));
          if (item.textContent.trim() || item.querySelector('img,video,audio')) blocks.push(list);
        });
        return;
      }
      // Rich-text pastes sometimes encode paragraph breaks as two BRs inside
      // one P. Normalize those only for comparison; leave stored HTML intact.
      if (node.nodeType === 1 && node.tagName === 'P' && /<br\s*\/?>(?:\s|&nbsp;)*<br\s*\/?>/i.test(node.innerHTML)) {
        node.innerHTML.split(/<br\s*\/?>(?:\s|&nbsp;)*<br\s*\/?>/i).forEach(html => {
          const paragraph = document.createElement('p'); paragraph.innerHTML = html;
          if (paragraph.textContent.trim() || paragraph.querySelector('img,video,audio')) blocks.push(paragraph);
        });
        return;
      }
      if (node.nodeType === 1 && ['DIV','SECTION','ARTICLE','MAIN'].includes(node.tagName) && Array.from(node.children).some(child => /^(P|DIV|SECTION|H[1-6]|UL|OL|TABLE|FIGURE|BLOCKQUOTE|PRE)$/.test(child.tagName))) {
        Array.from(node.childNodes).forEach(collect); return;
      }
      if (node.textContent.replace(/\u00a0/g,' ').trim() || node.nodeType === 1 && (node.matches('img,video,audio,table,hr') || node.querySelector('img,video,audio,table,hr'))) blocks.push(node);
    };
    Array.from(template.content.childNodes).forEach(collect);
    return blocks;
  }
  function renderMode(mode) {
    if (!session) return;
    session.mode = mode; session.editing = false;
    window.kbDetailLanguage?.setMode(mode);
    current = session.docs[mode === 'en' ? 'en' : 'zh'];
    const view = get('wikiView'); view.contentEditable = 'false'; view.removeAttribute('role'); view.removeAttribute('aria-multiline');
    view.setAttribute('aria-label', '知识信息正文');
    view.removeAttribute('tabindex');
    if (mode === 'bilingual') {
      view.replaceChildren();
      const pairs = pairParagraphs(paragraphs(session.docs.en.html), paragraphs(session.docs.zh.html));
      for (const pair of pairs) {
        const row = document.createElement('section'); row.className = 'knowledge-body-paragraph-pair';
        for (const lang of ['en', 'zh']) {
          if (!pair[lang]) continue;
          const text = document.createElement('div'); text.lang = lang; text.dataset.bodyLanguage = lang; text.className = 'knowledge-body-paragraph-' + lang;
          if (pair[lang]) text.appendChild(pair[lang].cloneNode(true));
          row.appendChild(text);
        }
        view.appendChild(row);
      }
      if (!pairs.length) view.textContent = '暂无中英文正文。';
    } else if (current.html) view.innerHTML = clean(current.html);
    else view.textContent = mode === 'en' ? 'No English content yet.' : '暂无中文正文。';
    get('btnKnowledgeBodyEdit').hidden = !session.canEdit;
    get('knowledgeBodyEditLanguage').hidden = !session.canEdit || mode !== 'bilingual';
    get('knowledgeBodySaveTools').hidden = !session.canEdit;
    get('btnKnowledgeBodyDone').hidden = true;
    get('btnKnowledgeBodyRestore').hidden = true;
    show(current, '');
    document.querySelectorAll('[data-knowledge-body-mode]').forEach(button => { button.setAttribute('aria-pressed', String(button.dataset.knowledgeBodyMode === mode)); });
  }
  function activate(language) {
    if (!session?.canEdit || session.editing) return;
    if (session.mode === 'bilingual') { session.returnMode = 'bilingual'; renderMode(language || 'en'); }
    session.editing = true;
    revision++;
    get('btnKnowledgeBodyEdit').hidden = true;
    get('knowledgeBodyEditLanguage').hidden = true;
    const view = get('wikiView'); view.innerHTML = clean(current.html);
    view.contentEditable = 'true'; view.setAttribute('role', 'textbox'); view.setAttribute('aria-multiline', 'true'); view.dataset.placeholder = '在这里填写正文…';
    get('btnKnowledgeBodyDone').hidden = false;
    show(current, '编辑中，修改后自动保存');
    try {
      const raw = localStorage.getItem(key(current));
      const draft = JSON.parse(raw || 'null');
      if (draft && typeof draft.html === 'string' && draft.html !== current.base) {
        current.draft = draft;
        get('btnKnowledgeBodyRestore').hidden = false;
        show(current, '有一份本地草稿，点击“恢复本地草稿”后才会替换编辑内容');
      }
    } catch {}
    view.focus();
  }
  async function changeMode(mode) {
    if (!session || !['zh', 'en', 'bilingual'].includes(mode)) return;
    const active = session;
    await save();
    if (session !== active) return;
    if (current?.dirty) { show(current, '请等待保存成功后再切换', true); return; }
    session.returnMode = null;
    preferredMode = mode; try { localStorage.setItem('kb:knowledge-body-mode', mode); } catch {}
    revision++;
    renderMode(mode);
  }
  function mount(id, md, page = {}) {
    if (!node || String(node.id || node._id).replace(/^entity\//, '') !== String(id).replace(/^entity\//, '')) return;
    const db = window.getCurrentDbParam() || 'default';
    if (shouldPreserve(id)) {
      get('wikiView').innerHTML = clean(current.html);
      get('wikiView').contentEditable = session.editing ? 'true' : 'false';
      return;
    }
    const texts = page.texts || { zh: md, en: '' };
    const html = page.html_by_language || { zh: md ? get('wikiView').innerHTML : '', en: '' };
    const docs = Object.fromEntries(['zh', 'en'].map(lang => [lang, { id, db, lang, base: texts[lang] || '', html: html[lang] || '', dirty: false, pending: null, timer: null, failed: false }]));
    session = { id, db, canEdit: Boolean(node.can_edit), docs, editing: false, mode: preferredMode };
    renderMode(preferredMode);
  }
  function shouldPreserve(id) {
    return Boolean(session && session.db === (window.getCurrentDbParam() || 'default')
      && String(session.id).replace(/^entity\//, '') === String(id).replace(/^entity\//, '')
      && (session.editing || current?.dirty || current?.pending));
  }
  function bind() {
    const view = get('wikiView');
    get('btnKnowledgeBodyEdit')?.addEventListener('click', () => activate(get('knowledgeBodyEditLanguage').value));
    view?.addEventListener('input', changed);
    document.querySelectorAll('[data-knowledge-body-mode]').forEach(button => button.addEventListener('click', () => void changeMode(button.dataset.knowledgeBodyMode)));
    get('btnKnowledgeBodyDone')?.addEventListener('click', async () => {
      const active = session; await save();
      if (session !== active || !session) return;
      if (current?.dirty) { show(current, '正文尚未保存，请重试', true); return; }
      const mode = session.returnMode || session.mode; session.returnMode = null; renderMode(mode);
    });
    view?.addEventListener('compositionstart', () => { if (current) { current.composing = true; clearTimeout(current.timer); } });
    view?.addEventListener('compositionend', () => { if (current) { current.composing = false; changed(); } });
    view?.addEventListener('blur', () => void save());
    view?.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && current) { event.preventDefault(); void save(); }
    });
    view?.addEventListener('paste', async event => {
      if (!current || !session?.editing) return;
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
  window.kbKnowledgeInlineEditor = { reset, prepare(value) { node = value; }, mount, save, activate, changeMode, pairParagraphs, trimBodyEdges, shouldPreserve, revision: () => revision };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
})();
