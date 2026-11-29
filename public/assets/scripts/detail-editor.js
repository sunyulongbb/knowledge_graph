(function () {
  let context = null;
  let editing = null;
  let saving = false;
  const byId = id => document.getElementById(id);
  const list = value => {
    if (Array.isArray(value)) return value;
    try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
  };
  const lines = value => [...new Set(String(value || '').split(/\r?\n/).map(value => value.trim()).filter(Boolean))];
  function payload(form, snapshot) {
    const data = new FormData(form);
    const result = { id: snapshot.doc.id || snapshot.doc._id, tags: lines(data.get('tags')), link: String(data.get('link') || '').trim() };
    if (snapshot.multilingual) {
      result.labels = {}; result.descriptions = {}; result.aliases_by_language = {};
      for (const language of ['zh', 'en']) {
        result.labels[language] = String(data.get(`name_${language}`) || '').trim();
        result.descriptions[language] = String(data.get(`description_${language}`) || '').trim();
        result.aliases_by_language[language] = lines(data.get(`aliases_${language}`));
      }
      if (!result.labels.zh && !result.labels.en) throw new Error('请至少填写一个中文或英文名称');
    } else {
      result.name = String(data.get('name_zh') || '').trim();
      result.description = String(data.get('description_zh') || '').trim();
      result.aliases = lines(data.get('aliases_zh'));
      if (!result.name) throw new Error('请填写知识名称');
    }
    if (result.link && !/^https?:\/\//i.test(result.link)) throw new Error('链接须以 http:// 或 https:// 开头');
    return result;
  }
  function open() {
    if (!context?.doc.can_edit || saving) return;
    editing = { ...context, multilingual: Boolean(context.doc.labels && typeof context.doc.labels === 'object') };
    const form = byId('detailKnowledgeEditForm');
    form.reset();
    for (const language of ['zh', 'en']) {
      for (const [field, key] of [['name', 'labels'], ['description', 'descriptions']]) {
        form.elements.namedItem(`${field}_${language}`).value = window.kbDetailLanguage.localized(editing.doc, key, language);
      }
      const aliases = editing.doc.aliases_by_language?.[language];
      form.elements.namedItem(`aliases_${language}`).value = aliases
        ? aliases.map(value => typeof value === 'string' ? value : value.value).join('\n')
        : !editing.multilingual && language === 'zh' ? list(editing.doc.aliases).join('\n') : '';
    }
    form.elements.namedItem('tags').value = list(editing.doc.tags).join('\n');
    form.elements.namedItem('link').value = editing.doc.link || '';
    byId('detailEditEnglish').hidden = !editing.multilingual;
    byId('detailKnowledgeEditStatus').textContent = '';
    byId('detailKnowledgeEditDialog').showModal();
    form.elements.namedItem('name_zh').focus();
  }
  function bind() {
    const dialog = byId('detailKnowledgeEditDialog');
    byId('btnDetailEditKnowledge')?.addEventListener('click', open);
    byId('btnDetailEditCancel')?.addEventListener('click', () => { if (!saving) dialog.close(); });
    dialog?.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
    byId('detailKnowledgeEditForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      if (saving || !editing) return;
      const status = byId('detailKnowledgeEditStatus');
      const snapshot = editing;
      let body;
      try { body = payload(event.target, snapshot); } catch (error) { status.textContent = error.message; return; }
      saving = true;
      event.target.querySelectorAll('button,input,textarea').forEach(element => { element.disabled = true; });
      status.textContent = '正在保存…';
      try {
        const url = new URL('/api/kb/nodes/update', location.origin);
        url.searchParams.set('db', snapshot.database);
        const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.ok) throw new Error(result.error || result.message || '保存失败，请重试');
        dialog.close();
        if (context === snapshot.source) await snapshot.refresh();
        window.dispatchEvent(new CustomEvent('kb:knowledge-updated', { detail: { id: body.id, node: result.node, db: snapshot.database } }));
      } catch (error) { status.textContent = error.message || '保存失败，请重试'; }
      finally {
        saving = false;
        event.target.querySelectorAll('button,input,textarea').forEach(element => { element.disabled = false; });
      }
    });
  }
  window.kbDetailEditor = {
    reset() { context = null; const button = byId('btnDetailEditKnowledge'); if (button) button.hidden = true; },
    show(doc, refresh) {
      context = { doc, refresh, database: window.getCurrentDbParam() || 'default' };
      context.source = context;
      const button = byId('btnDetailEditKnowledge'); if (button) button.hidden = !doc.can_edit;
    },
    payload,
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
})();
